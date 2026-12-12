import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import type { Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { RedisStore, type RedisReply } from "rate-limit-redis";

import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { HTTP_STATUS } from "../constants/http-status.js";
import { redisKey, sendBoundedRedisCommand } from "../database/redis.js";
import { normalizeSignupEmail } from "../modules/signup/signup-email.js";
import { ApiError } from "../utils/api-error.js";

const WINDOW_MS = 15 * 60_000;
const COMMAND_TIMEOUT_MS = 1000;
const hashKey = Buffer.from(env.EMAIL_OTP_HASH_KEY, "hex");

function rateLimitUnavailable() {
  return new ApiError("Request limits are temporarily unavailable. Please try again.",
    HTTP_STATUS.SERVICE_UNAVAILABLE, undefined, { code: "RATE_LIMIT_UNAVAILABLE", retryAfterSeconds: 5 });
}

class RateLimitStore extends RedisStore {
  private configuration!: Parameters<RedisStore["init"]>[0];
  private initialization?: Promise<void>;

  override async init(configuration: Parameters<RedisStore["init"]>[0]): Promise<void> {
    // Express constructs limiters before the shared Redis connection opens.
    this.configuration = configuration;
  }

  private initialize(): Promise<void> {
    this.initialization ??= super.init(this.configuration).catch((error: unknown) => {
      this.initialization = undefined;
      throw error;
    });
    return this.initialization;
  }

  override async increment(key: string) {
    try {
      await this.initialize();
      return await super.increment(key);
    } catch {
      throw rateLimitUnavailable();
    }
  }

  override async get(key: string) {
    await this.initialize();
    return super.get(key);
  }

  override async decrement(key: string): Promise<void> {
    // A late refund must not recreate an expired counter or make it negative.
    await sendBoundedRedisCommand([
      "EVAL",
      `if redis.call('PTTL', KEYS[1]) > 0 and tonumber(redis.call('GET', KEYS[1])) > 0 then
         return redis.call('DECR', KEYS[1])
       end
       return 0`,
      "1",
      this.prefixKey(key),
    ], COMMAND_TIMEOUT_MS);
  }
}

function ipIdentifier(req: Request): string {
  const ip = req.ip ?? req.socket.remoteAddress;
  return ip && isIP(ip) ? ipKeyGenerator(ip) : "unknown";
}

function accountIdentifier(req: Request): string | undefined {
  const email: unknown = req.res?.locals.rateLimitAccount ?? req.body?.email;
  if (typeof email !== "string") return;

  const normalized = normalizeSignupEmail(email);
  if (normalized.length > 0 && normalized.length <= 254) return normalized;
}

const apiFeedback = { message: "Too many requests. Please try again later.", code: "API_RATE_LIMIT" };
const signInFeedback = { message: "Too many sign-in attempts. Please try again later.", code: "SIGN_IN_RATE_LIMIT" };
const resetFeedback = { message: "Too many reset requests. Please try again later.", code: "RESET_RATE_LIMIT" };

function createLimiter(
  policy: string,
  limit: number,
  feedback = apiFeedback,
  { account = false, skipSuccess = false } = {}
) {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit,
    identifier: policy,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    passOnStoreError: false,
    skipSuccessfulRequests: skipSuccess,
    skip: (req) => account && accountIdentifier(req) === undefined,
    keyGenerator: (req) => {
      const identity = account ? accountIdentifier(req) ?? "" : ipIdentifier(req);
      return createHmac("sha256", hashKey)
        .update(`hrms:rate-limit:v1:${policy}\0`)
        .update(identity)
        .digest("hex");
    },
    store: new RateLimitStore({
      prefix: redisKey("rate-limit", `${policy}:`),
      sendCommand: (...args) => sendBoundedRedisCommand<RedisReply>(args, COMMAND_TIMEOUT_MS),
    }),
    logger: {
      error: () => logger.error({ policy }, "Rate limiter reported an internal error"),
      warn: () => logger.warn({ policy }, "Rate limiter reported a configuration warning"),
    },
    handler: (_req, res) => {
      const retryAfterSeconds = Number(res.getHeader("Retry-After"));
      throw new ApiError(feedback.message, HTTP_STATUS.TOO_MANY_REQUESTS, undefined, {
        code: feedback.code,
        retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? Math.max(1, retryAfterSeconds) : WINDOW_MS / 1000,
      });
    },
  });
}

export const apiRateLimiter = createLimiter("global", 300);
export const signInLimiter = createLimiter("sign-in", 10, signInFeedback, { skipSuccess: true });
export const signInAccountLimiter = createLimiter("sign-in-account", 20, signInFeedback, { account: true, skipSuccess: true });
export const passkeySignInLimiters = {
  optionsIp: createLimiter("sign-in-passkey-options", 30, signInFeedback),
  optionsAccount: createLimiter("sign-in-passkey-options-account", 10, signInFeedback, { account: true }),
  verifyIp: createLimiter("sign-in-passkey-verify", 30, signInFeedback),
  verifyAccount: createLimiter("sign-in-passkey-verify-account", 10, signInFeedback, { account: true }),
};
export const passkeyEnrollmentLimiters = {
  ip: createLimiter("passkey-enrollment", 30, signInFeedback),
  account: createLimiter("passkey-enrollment-account", 10, signInFeedback, { account: true }),
};
export const passwordlessPasskeyLimiters = {
  optionsIp: createLimiter("passwordless-passkey-options", 30, signInFeedback),
  verifyIp: createLimiter("passwordless-passkey-verify", 30, signInFeedback),
};
export const signInTotpLimiter = createLimiter("sign-in-totp", 30, signInFeedback, { skipSuccess: true });
export const signInTotpAccountLimiter = createLimiter("sign-in-totp-account", 5, signInFeedback, { account: true, skipSuccess: true });
export const signInEmailSendAccountLimiter = createLimiter("sign-in-email-send-account", 6, signInFeedback, { account: true });
export const signInSmsSendLimiter = createLimiter("sign-in-sms-send", 20, signInFeedback);
export const signInSmsRecipientLimiter = createLimiter("sign-in-sms-recipient", 8, signInFeedback, { account: true });
export const signInSmsVerifyLimiter = createLimiter("sign-in-sms-verify", 30, signInFeedback);
export const signInSmsVerifyAccountLimiter = createLimiter("sign-in-sms-verify-account", 10, signInFeedback, { account: true, skipSuccess: true });
export const signupEmailLimiter = createLimiter("signup", 10);
export const googleSignupLimiter = createLimiter("google-signup", 30);
export const googleSignInLimiter = createLimiter("google-sign-in", 30, signInFeedback);
export const signupOtpResendLimiter = createLimiter("otp-resend", 10);
export const signupOtpVerifyLimiter = createLimiter("otp-verify", 30);
export const forgotPasswordLimiter = createLimiter("forgot-password", 10, resetFeedback);
export const resetOtpVerifyLimiter = createLimiter("reset-otp-verify", 30, resetFeedback);
export const resetPasswordLimiter = createLimiter("reset-password", 10, resetFeedback);

const totpFeedback = { message: "Too many authenticator setup requests. Please try again later.", code: "TOTP_RATE_LIMIT" };
export const totpStatusLimiter = createLimiter("totp-status", 30, totpFeedback);
export const totpConfirmLimiter = createLimiter("totp-confirm", 20, totpFeedback);
export const totpConfirmAccountLimiter = createLimiter("totp-confirm-account", 10, totpFeedback, { account: true });
export const totpSetupLimiters = {
  start: [createLimiter("totp-start", 10, totpFeedback), createLimiter("totp-start-account", 5, totpFeedback, { account: true })],
  restart: [createLimiter("totp-restart", 10, totpFeedback), createLimiter("totp-restart-account", 5, totpFeedback, { account: true })],
  resume: [createLimiter("totp-resume", 20, totpFeedback), createLimiter("totp-resume-account", 10, totpFeedback, { account: true })],
};
