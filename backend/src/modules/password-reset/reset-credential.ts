import { randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { ApiError } from "../../utils/api-error.js";
import { verificationDigest } from "../email-verification/verification-crypto.js";

export const resetCredentialCookie = "hrms_password_reset_verification";
export const resetCookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: "lax",
  path: `${env.API_PREFIX.replace(/\/+$/, "")}/password-reset`,
} as const;

export function issuePasswordResetCredential(now: Date) {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    hash: verificationDigest("password-reset-credential", token),
    expiresAt: new Date(now.getTime() + 10 * 60_000),
  };
}

export function passwordResetRequired() {
  return new ApiError("Verify your email again to reset your password.", HTTP_STATUS.UNAUTHORIZED,
    undefined, { code: "PASSWORD_RESET_VERIFICATION_REQUIRED" });
}

export function activePasswordResetCredential(input: unknown, now: Date) {
  if (typeof input !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input)) throw passwordResetRequired();

  return {
    registrationHash: verificationDigest("password-reset-credential", input),
    purpose: "PASSWORD_RESET",
    verificationStatus: "VERIFIED",
    registrationExpiresAt: { gt: now },
    registrationConsumedAt: null,
  } as const;
}
