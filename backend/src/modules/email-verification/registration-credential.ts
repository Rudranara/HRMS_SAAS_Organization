import { randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../utils/api-error.js";
import { verificationDigest } from "./verification-crypto.js";

export const registrationCookie = "hrms_signup_verification";
export const registrationCookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: "lax",
  path: `${env.API_PREFIX.replace(/\/+$/, "")}/signup`,
} as const;

export function issueRegistrationCredential(now: Date) {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    hash: verificationDigest("signup-credential", token),
    expiresAt: new Date(now.getTime() + 10 * 60_000),
  };
}

function verificationRequired() {
  return new ApiError("Verify your email again to set your password.", HTTP_STATUS.UNAUTHORIZED,
    undefined, { code: "EMAIL_VERIFICATION_REQUIRED" });
}

function activeCredential(input: unknown, now: Date) {
  if (typeof input !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input)) throw verificationRequired();

  return {
    registrationHash: verificationDigest("signup-credential", input),
    purpose: "SIGNUP",
    verificationStatus: "VERIFIED",
    registrationExpiresAt: { gt: now },
    registrationConsumedAt: null,
  } as const;
}

export async function requireRegistrationCredential(db: Prisma.TransactionClient, input: unknown): Promise<string> {
  const active = await db.emailVerificationChallenge.findUnique({ where: activeCredential(input, new Date()), select: { email: true } });
  if (!active) throw verificationRequired();
  return active.email;
}

// Consume within the same transaction that saves the password for the verified email.
export async function consumeRegistrationCredential(tx: Prisma.TransactionClient, input: unknown) {
  const now = new Date();
  const where = activeCredential(input, now);
  const consumed = await tx.emailVerificationChallenge.updateMany({
    where,
    data: { registrationConsumedAt: now },
  });
  if (consumed.count !== 1) throw verificationRequired();

  // Email signup creates the challenge only after validating legal acceptance.
  // Resending updates that challenge in place and preserves its original timestamp.
  const { email, createdAt } = await tx.emailVerificationChallenge.findUniqueOrThrow({
    where: { registrationHash: where.registrationHash },
    select: { email: true, createdAt: true },
  });
  return { email, termsPrivacyAcceptedAt: createdAt };
}
