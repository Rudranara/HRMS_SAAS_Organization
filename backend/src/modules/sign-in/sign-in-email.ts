import { createHmac, randomInt } from "node:crypto";
import { env } from "../../config/env.js";
import { sendBoundedRedisCommand } from "../../database/redis.js";
import { EmailDeliveryError, sendEmail } from "../../services/email.service.js";
import { ApiError } from "../../utils/api-error.js";
import { createSignInCodeEmail } from "./sign-in-email.template.js";
import { withSignInFactor, type PendingSignIn } from "./sign-in-totp.js";

const resendDelay = 30_000;
const deliveryWindow = 65_000;

type Delivery = "sending" | "sent" | "uncertain" | "failed";
type EmailReservation = [number, number, Delivery, number];

function digest(key: string, code: string) {
  return createHmac("sha256", Buffer.from(env.EMAIL_OTP_HASH_KEY, "hex"))
    .update("hrms:sign-in-email:v1\0").update(key).update("\0").update(code).digest("hex");
}

function expired() {
  return new ApiError("This verification session expired. Sign in again to continue.", 401, undefined, {
    code: "SIGN_IN_TOTP_SESSION_REQUIRED",
  });
}

async function redisCommand<T>(script: string, key: string, ...arguments_: string[]) {
  try {
    return await sendBoundedRedisCommand<T>(["EVAL", script, "1", key, ...arguments_], 1000);
  } catch {
    throw new ApiError("Email verification is temporarily unavailable. Please try again.", 503, undefined, {
      code: "SIGN_IN_EMAIL_UNAVAILABLE",
    });
  }
}

const reserveCode = `
local raw = redis.call('GET', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if not raw or ttl <= 0 then return {-1, 0, 'failed', 0} end
local challenge = cjson.decode(raw)
local now = tonumber(ARGV[1])
local previous = challenge.emailCode
if previous and (ARGV[4] ~= 'true' or now < previous.resendAt) then
  return {0, previous.resendAt, previous.delivery, now + ttl}
end
if ttl < 30000 then return {-1, 0, 'failed', 0} end
local resendAt = now + tonumber(ARGV[2])
challenge.emailCode = {digest = ARGV[3], delivery = 'sending', resendAt = resendAt}
redis.call('SET', KEYS[1], cjson.encode(challenge), 'KEEPTTL')
return {1, resendAt, 'sending', now + ttl}
`;

const finishDelivery = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local challenge = cjson.decode(raw)
local email = challenge.emailCode
if not email or email.digest ~= ARGV[1] then return 0 end
email.delivery = ARGV[2]
email.resendAt = tonumber(ARGV[3])
redis.call('SET', KEYS[1], cjson.encode(challenge), 'KEEPTTL')
return 1
`;

const verifyCode = `
local raw = redis.call('GET', KEYS[1])
if not raw then return -1 end
local email = cjson.decode(raw).emailCode
if not email or email.delivery == 'failed' or email.digest ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
return 1
`;

function maskEmail(email: string) {
  const domainStart = email.lastIndexOf("@");
  return `${Array.from(email)[0]}••••${email.slice(domainStart)}`;
}

export async function sendSignInEmailCode({ key, challenge }: PendingSignIn, resend: boolean, userAgent?: string) {
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const codeDigest = digest(key, code);
  const requestedAt = new Date();
  const [reserved, resendAt, delivery, expiresAt] = await redisCommand<EmailReservation>(
    reserveCode, key, String(requestedAt.getTime()), String(deliveryWindow), codeDigest, String(resend),
  );

  if (reserved === -1) throw expired();
  const maskedEmail = maskEmail(challenge.email);
  if (reserved === 0) return { maskedEmail, delivery, resendAt };

  let outcome: Delivery = "sent";
  try {
    await sendEmail(createSignInCodeEmail({
      email: challenge.email,
      code,
      requestedAt,
      expiresAt: new Date(expiresAt),
      userAgent,
    }));
  } catch (error) {
    outcome = error instanceof EmailDeliveryError && error.outcome === "failed" ? "failed" : "uncertain";
  }

  const nextResendAt = Date.now() + resendDelay;
  if (!await redisCommand<number>(finishDelivery, key, codeDigest, outcome, String(nextResendAt))) throw expired();
  return { maskedEmail, delivery: outcome, resendAt: nextResendAt };
}

export function confirmSignInEmail(pending: PendingSignIn, code: string) {
  return withSignInFactor(pending, async () => {
    const confirmed = await redisCommand<number>(verifyCode, pending.key, digest(pending.key, code));
    if (confirmed === -1) throw expired();
    if (confirmed === 0) {
      throw new ApiError("Enter the most recent code sent to your email address.", 422, undefined, {
        code: "SIGN_IN_EMAIL_INVALID",
      });
    }
  });
}
