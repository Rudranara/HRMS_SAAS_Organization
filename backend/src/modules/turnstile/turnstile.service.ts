import { createHash } from "node:crypto";
import { z } from "zod";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { prisma } from "../../database/prisma.js";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../utils/api-error.js";

const siteverifyUrl = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const verificationTimeout = 10_000;
const tokenLifetime = 300_000;
let nextCleanupAt = 0;
const expectedHostname = new URL(env.FRONTEND_URL).hostname;
const providerErrorCodes = new Set([
  "missing-input-secret", "invalid-input-secret", "missing-input-response",
  "invalid-input-response", "bad-request", "timeout-or-duplicate", "internal-error",
]);

const turnstileTokenSchema = z.string().trim().min(1).max(2048);

const siteverifyResult = z.object({
  success: z.boolean(),
  hostname: z.string().optional(),
  action: z.string().optional(),
  "error-codes": z.array(z.string()).optional(),
});

function verificationUnavailable() {
  return new ApiError("Human verification is temporarily unavailable.", HTTP_STATUS.SERVICE_UNAVAILABLE, undefined, { code: "TURNSTILE_UNAVAILABLE" });
}

async function reserveToken(token: string): Promise<void> {
  const now = Date.now();
  if (now >= nextCleanupAt) {
    nextCleanupAt = now + 60_000;
    await prisma.signupTurnstileRedemption.deleteMany({ where: { expiresAt: { lte: new Date(now) } } });
  }

  const digest = createHash("sha256").update(token).digest("hex");
  try {
    await prisma.signupTurnstileRedemption.create({ data: { digest, expiresAt: new Date(now + tokenLifetime + verificationTimeout) } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ApiError("Human verification has already been submitted. Complete the challenge again.", HTTP_STATUS.CONFLICT,
        undefined, { code: "TURNSTILE_DUPLICATE" });
    }
    throw error;
  }
}

export async function verifySignUpTurnstile(input: unknown, log = logger): Promise<void> {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) throw verificationUnavailable();

  const token = turnstileTokenSchema.parse(input);
  // Reserve before the upstream request, including for ambiguous failures.
  await reserveToken(token);

  let payload: unknown;
  try {
    const response = await fetch(siteverifyUrl, {
      method: "POST",
      body: new URLSearchParams({ secret, response: token }),
      redirect: "error",
      signal: AbortSignal.timeout(verificationTimeout),
    });

    if (!response.ok) {
      log.warn({ event: "turnstile_unavailable", reason: "siteverify_http", providerStatus: response.status }, "Turnstile Siteverify unavailable");
      throw verificationUnavailable();
    }
    payload = await response.json();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    log.warn({ event: "turnstile_unavailable", reason: "siteverify_request" }, "Turnstile Siteverify unavailable");
    throw verificationUnavailable();
  }

  const result = siteverifyResult.safeParse(payload);
  if (!result.success) throw verificationUnavailable();

  const verification = result.data;
  const providerErrors = (verification["error-codes"] ?? []).filter((code) => providerErrorCodes.has(code));
  if (providerErrors.some((code) =>
    ["internal-error", "invalid-input-secret", "missing-input-secret", "bad-request"].includes(code)
  )) {
    log.warn({ event: "turnstile_unavailable", reason: "provider_or_configuration", providerErrors }, "Turnstile Siteverify unavailable");
    throw verificationUnavailable();
  }

  if (!verification.success || verification.action !== "sign_up" || verification.hostname !== expectedHostname) {
    const expiredOrReused = !verification.success && providerErrors.includes("timeout-or-duplicate");
    const reason = !verification.success
      ? (expiredOrReused ? "expired_or_reused" : "invalid_token")
      : (verification.action !== "sign_up" ? "action_mismatch" : "hostname_mismatch");
    log.warn({ event: "turnstile_rejected", reason, providerErrors }, "Turnstile verification rejected");
    if (expiredOrReused) {
      throw new ApiError("Human verification expired or was already used. Complete a new challenge.", HTTP_STATUS.BAD_REQUEST,
        undefined, { code: "TURNSTILE_EXPIRED_OR_USED" });
    }
    throw new ApiError("Human verification failed. Please complete the challenge again.", HTTP_STATUS.BAD_REQUEST,
      undefined, { code: "TURNSTILE_REJECTED" });
  }
  log.info({ event: "turnstile_verified" }, "Turnstile verification succeeded");
}
