import { createHash, randomBytes } from "node:crypto";
import type { Response } from "express";
import { z } from "zod";
import { logger } from "../../config/logger.js";
import { redisKey, sendBoundedRedisCommand } from "../../database/redis.js";
import { ApiError } from "../../utils/api-error.js";
import { onboardingCookieOptions, type issueOnboardingCredential } from "./onboarding-credential.js";

export const enrollmentGrantCookie = "hrms_passkey_enrollment";
export const enrollmentGrantCookieOptions = {
  ...onboardingCookieOptions,
  path: `${onboardingCookieOptions.path}/passkey`,
};

const reauthenticationLifetime = 10 * 60_000;
const grantSchema = z.object({
  digest: z.string(),
  proof: z.enum(["signup", "primary", "factor"]),
  expiresAt: z.number(),
});

function grantKey(token: string) {
  return redisKey("session", `passkey-enrollment:${createHash("sha256").update(token).digest("hex")}`);
}

export function enrollmentProofRequired() {
  return new ApiError("Sign in again to authorize passkey setup.", 403, undefined, {
    code: "PASSKEY_REAUTH_REQUIRED",
  });
}

export async function setPasskeyEnrollmentGrant(
  res: Response,
  onboarding: ReturnType<typeof issueOnboardingCredential>,
  proof: z.infer<typeof grantSchema>["proof"],
) {
  const now = Date.now();
  const sessionExpiresAt = onboarding.data.onboardingExpiresAt.getTime();
  // Signup proof follows the session that completed Personal Details. The
  // short-lived WebAuthn ceremony is issued later, once a workspace exists.
  const expiresAt = proof === "signup" ? sessionExpiresAt : Math.min(now + reauthenticationLifetime, sessionExpiresAt);
  if (expiresAt <= now) return;
  const token = randomBytes(32).toString("base64url");
  try {
    await sendBoundedRedisCommand([
      "SET", grantKey(token), JSON.stringify({ digest: onboarding.data.onboardingTokenHash, proof, expiresAt }),
      "PX", String(expiresAt - now),
    ], 1000);
    res.cookie(enrollmentGrantCookie, token, { ...enrollmentGrantCookieOptions, expires: new Date(expiresAt) });
  } catch {
    logger.warn("Could not issue passkey enrollment authorization");
  }
}

export async function readPasskeyEnrollmentGrant(cookie: unknown, digest: string, consume = false) {
  if (typeof cookie !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(cookie)) throw enrollmentProofRequired();
  let raw: string | null;
  try {
    raw = await sendBoundedRedisCommand<string | null>([consume ? "GETDEL" : "GET", grantKey(cookie)], 1000);
  } catch {
    throw new ApiError("Passkey enrollment is temporarily unavailable.", 503);
  }
  if (!raw) throw enrollmentProofRequired();
  const parsed = grantSchema.safeParse(JSON.parse(raw));
  if (!parsed.success || parsed.data.digest !== digest || parsed.data.expiresAt <= Date.now()) {
    throw enrollmentProofRequired();
  }
  return { ...parsed.data, key: grantKey(cookie) };
}
