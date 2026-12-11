import { createHash, createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { redisKey, sendBoundedRedisCommand } from "../../database/redis.js";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../utils/api-error.js";
import { issueOnboardingCredential, onboardingCookieOptions } from "../onboarding/onboarding-credential.js";
import { hashRecoveryCode } from "../onboarding/recovery-code.js";
import { decryptTotpSecret, matchedTotpStep, totpConfigured } from "../onboarding/totp-secret.js";

export const signInDestination = z.enum(["authenticator", "onboarding", "passkey"]).optional();
export type SignInDestination = z.infer<typeof signInDestination>;

const challengeLifetime = 5 * 60_000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const challengeSchema = z.object({
  email: z.email(),
  enrollmentId: z.uuid().optional(),
  passwordBinding: z.string().regex(/^[a-f0-9]{64}$/),
  next: signInDestination,
});
type Challenge = z.infer<typeof challengeSchema>;

export const signInTotpCookie = "hrms_sign_in_totp";
export const signInTotpCookieOptions = {
  ...onboardingCookieOptions,
  path: `${env.API_PREFIX.replace(/\/+$/, "")}/sign-in/totp`,
};

function challengeRequired() {
  return new ApiError("This verification session expired. Sign in again to continue.", 401, undefined, {
    code: "SIGN_IN_TOTP_SESSION_REQUIRED",
  });
}

function invalidCode() {
  return new ApiError("Enter the current, unused code from your authenticator app.", 422, undefined, {
    code: "SIGN_IN_TOTP_INVALID",
  });
}

function unavailable() {
  return new ApiError("Authenticator verification is temporarily unavailable. Please try again.", 503, undefined, {
    code: "SIGN_IN_TOTP_UNAVAILABLE",
  });
}

function challengeKey(token: string) {
  return redisKey("session", `sign-in-totp:${createHash("sha256").update(token).digest("hex")}`);
}

function passwordBinding(passwordHash: string) {
  return createHmac("sha256", Buffer.from(env.EMAIL_OTP_HASH_KEY, "hex"))
    .update("hrms:sign-in-totp:password:v1\0").update(passwordHash).digest("hex");
}

async function redisCommand<T>(args: string[]) {
  try {
    return await sendBoundedRedisCommand<T>(args, 1000);
  } catch {
    throw unavailable();
  }
}

async function lockAccount(tx: Prisma.TransactionClient, email: string) {
  const [account] = await tx.$queryRaw<{ passwordHash: string }[]>`
    SELECT passwordHash FROM signup_passwords
    WHERE email = ${email} AND detailsCompletedAt IS NOT NULL FOR UPDATE`;
  return account;
}

async function issueCredential(tx: Prisma.TransactionClient, email: string) {
  const onboarding = issueOnboardingCredential();
  await tx.signupPassword.update({ where: { email }, data: onboarding.data });
  return onboarding;
}

export async function beginSignIn(email: string, passwordHash: string, next: SignInDestination) {
  const result = await prisma.$transaction(async (tx) => {
    const account = await lockAccount(tx, email);
    if (!account || account.passwordHash !== passwordHash) throw challengeRequired();
    const factor = await tx.signupTotpEnrollment.findUnique({ where: { accountEmail: email }, select: { id: true } });
    const passkey = await tx.passkeyCredential.findFirst({ where: { accountEmail: email }, select: { credentialId: true } });
    if (!factor && !passkey) return { onboarding: await issueCredential(tx, email) };
    const enrollmentId = totpConfigured() ? factor?.id : undefined;
    if (!enrollmentId && !passkey) throw unavailable();
    return { challenge: { email, enrollmentId, passwordBinding: passwordBinding(passwordHash), next } };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

  if (!result.challenge) return { onboarding: result.onboarding };
  const token = randomBytes(32).toString("base64url");
  const key = challengeKey(token);
  await redisCommand(["SET", key, JSON.stringify(result.challenge), "PX", String(challengeLifetime)]);
  return { pending: { token, maxAge: challengeLifetime, passkeyOnly: !result.challenge.enrollmentId } };
}

export async function readSignInTotp(cookie: unknown) {
  if (typeof cookie !== "string" || !tokenPattern.test(cookie)) throw challengeRequired();
  const key = challengeKey(cookie);
  const raw = await redisCommand<string | null>(["GET", key]);
  if (!raw) throw challengeRequired();
  try {
    return { key, challenge: challengeSchema.parse(JSON.parse(raw)) };
  } catch {
    throw unavailable();
  }
}

export type PendingSignIn = Awaited<ReturnType<typeof readSignInTotp>>;

export async function getSignInMaskedPhone({ challenge }: PendingSignIn) {
  const account = await prisma.signupPassword.findUnique({
    where: { email: challenge.email, detailsCompletedAt: { not: null } },
    select: { passwordHash: true, phoneNumber: true, totpEnrollment: { select: { id: true } } },
  });
  if (!account || passwordBinding(account.passwordHash) !== challenge.passwordBinding ||
      account.totpEnrollment?.id !== challenge.enrollmentId) throw challengeRequired();

  const phone = account.phoneNumber;
  return phone && /^\+[1-9][0-9]{6,14}$/.test(phone) ? `•••••• ${phone.slice(-4)}` : null;
}

type SignInFactor = {
  id: string;
  secretEnvelope: Uint8Array;
  encryptionKeyId: string;
  lastAcceptedStep: bigint;
};

export function withCurrentSignInAccount<T>(
  { challenge }: PendingSignIn,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return prisma.$transaction(async (tx) => {
    const account = await lockAccount(tx, challenge.email);
    if (!account || passwordBinding(account.passwordHash) !== challenge.passwordBinding) throw challengeRequired();
    return operation(tx);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 8000 });
}

export function requireLegacySignInMethod(pending: PendingSignIn) {
  if (!pending.challenge.enrollmentId) {
    throw new ApiError("Use a registered passkey to continue signing in.", 403, undefined, {
      code: "SIGN_IN_PASSKEY_REQUIRED",
    });
  }
}

export function withCurrentSignInFactor<T>(
  pending: PendingSignIn,
  operation: (tx: Prisma.TransactionClient, factor: SignInFactor) => Promise<T>,
) {
  requireLegacySignInMethod(pending);
  const { challenge } = pending;
  return withCurrentSignInAccount(pending, async (tx) => {
    const factor = await tx.signupTotpEnrollment.findUnique({
      where: { accountEmail: challenge.email },
      select: { id: true, secretEnvelope: true, encryptionKeyId: true, lastAcceptedStep: true },
    });
    if (!factor || factor.id !== challenge.enrollmentId) throw challengeRequired();

    return operation(tx, factor);
  });
}

export async function finishVerifiedSignIn(tx: Prisma.TransactionClient, pending: PendingSignIn) {
  const { email, next } = pending.challenge;
  return { onboarding: await issueCredential(tx, email), next };
}

export function withSignInFactor(
  pending: PendingSignIn,
  verify: (tx: Prisma.TransactionClient, factor: SignInFactor) => Promise<void>,
) {
  return withCurrentSignInFactor(pending, async (tx, factor) => {
    await verify(tx, factor);
    return finishVerifiedSignIn(tx, pending);
  });
}

async function consumeChallenge(pending: PendingSignIn) {
  if (!await redisCommand<string | null>(["GETDEL", pending.key])) throw challengeRequired();
}

export function confirmSignInTotp(pending: PendingSignIn, code: string) {
  return withSignInFactor(pending, async (tx, factor) => {
    let step: bigint | null;
    try {
      const secret = decryptTotpSecret(factor.secretEnvelope, factor.encryptionKeyId, {
        accountEmail: pending.challenge.email, enrollmentId: factor.id, purpose: "confirmed",
      });
      step = await matchedTotpStep(secret, code);
    } catch {
      throw unavailable();
    }
    if (step === null || step <= factor.lastAcceptedStep) throw invalidCode();
    // Only the request that consumes the pending challenge can finish sign-in.
    await consumeChallenge(pending);
    const updated = await tx.signupTotpEnrollment.updateMany({
      where: { id: factor.id, lastAcceptedStep: { lt: step } },
      data: { lastAcceptedStep: step },
    });
    if (updated.count !== 1) throw invalidCode();
  });
}

const storedRecoveryHashes = z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(8);

export function confirmSignInRecoveryCode(pending: PendingSignIn, code: string) {
  return withSignInFactor(pending, async (tx, factor) => {
    const record = await tx.signupTotpEnrollment.findUniqueOrThrow({
      where: { id: factor.id }, select: { recoveryCodeHashes: true },
    });
    const hashes = storedRecoveryHashes.safeParse(record.recoveryCodeHashes);
    const digest = hashRecoveryCode(factor.id, code);
    if (!hashes.success || !hashes.data.includes(digest)) {
      throw new ApiError("Enter a valid, unused recovery code.", 422, undefined, { code: "SIGN_IN_RECOVERY_CODE_INVALID" });
    }

    // The account row lock serializes redemption, including across separate sign-in challenges.
    await consumeChallenge(pending);
    await tx.signupTotpEnrollment.update({
      where: { id: factor.id },
      data: { recoveryCodeHashes: hashes.data.filter((hash) => hash !== digest) },
    });
  });
}
