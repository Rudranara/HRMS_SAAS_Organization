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
  verifiedEnrollmentId: z.uuid().optional(),
  setupBinding: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  primary: z.literal("google").optional(),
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

type PrimaryCredentials = { passwordHash?: string | null; googleSubject?: Uint8Array | null };

export function signInBinding(account: PrimaryCredentials, primary?: "google") {
  const credential = primary === "google" ? account.googleSubject : account.passwordHash;
  if (!credential) return null;
  return createHmac("sha256", Buffer.from(env.EMAIL_OTP_HASH_KEY, "hex"))
    .update(`hrms:sign-in-totp:${primary ?? "password"}:v1\0`).update(credential).digest("hex");
}

async function redisCommand<T>(args: string[]) {
  try {
    return await sendBoundedRedisCommand<T>(args, 1000);
  } catch {
    throw unavailable();
  }
}

export async function lockAccount(tx: Prisma.TransactionClient, email: string) {
  const [account] = await tx.$queryRaw<{
    passwordHash: string | null;
    googleSubject: Uint8Array | null;
    onboardingSetupOnly: boolean;
    onboardingTokenHash: string | null;
    onboardingExpiresAt: Date | null;
  }[]>`
    SELECT passwordHash, googleSubject, onboardingSetupOnly, onboardingTokenHash, onboardingExpiresAt FROM signup_passwords
    WHERE email = ${email} AND detailsCompletedAt IS NOT NULL FOR UPDATE`;
  return account;
}

async function issueCredential(tx: Prisma.TransactionClient, email: string, setupOnly = false) {
  const onboarding = issueOnboardingCredential(setupOnly);
  await tx.signupPassword.update({ where: { email }, data: onboarding.data });
  return onboarding;
}

export function beginSignIn(email: string, passwordHash: string, next: SignInDestination) {
  return beginPrimarySignIn(email, { passwordHash }, next);
}

export function beginGoogleSignIn(email: string, googleSubject: Uint8Array) {
  return beginPrimarySignIn(email, { googleSubject }, undefined, "google");
}

async function beginPrimarySignIn(email: string, credential: PrimaryCredentials, next: SignInDestination, primary?: "google") {
  const binding = signInBinding(credential, primary);
  const result = await prisma.$transaction(async (tx) => {
    const account = await lockAccount(tx, email);
    if (!account || !binding || signInBinding(account, primary) !== binding) throw challengeRequired();
    const factor = await tx.signupTotpEnrollment.findUnique({
      where: { accountEmail: email }, select: { id: true },
    });
    const passkey = await tx.passkeyCredential.findFirst({ where: { accountEmail: email }, select: { credentialId: true } });
    if (!factor) {
      const workspace = await tx.organization.findUnique({ where: { ownerEmail: email }, select: { id: true } });
      const setupNext = !workspace ? "onboarding"
        : !passkey && (next === "passkey" || next === "authenticator") ? next : "two-factor-required";
      return { onboarding: await issueCredential(tx, email, Boolean(passkey)), next: setupNext } as const;
    }
    if (!totpConfigured()) throw unavailable();
    return { challenge: {
      email, enrollmentId: factor.id, primary, passwordBinding: binding, next,
    } };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

  if (!result.challenge) return { onboarding: result.onboarding, next: result.next };
  return { pending: await issueSignInChallenge(result.challenge) };
}

export async function finishTotpSetup(email: string, setupBinding: string) {
  const account = await prisma.signupPassword.findUnique({
    where: { email, onboardingTokenHash: setupBinding, onboardingExpiresAt: { gt: new Date() } },
    select: { onboardingSetupOnly: true, passwordHash: true, googleSubject: true },
  });
  if (!account) throw challengeRequired();
  if (!account.onboardingSetupOnly) return null;

  // A setup-only session cannot unlock workspace access with a newly added factor.
  // Omitting enrollmentId limits this challenge to credentials already registered as passkeys.
  const primary = account.passwordHash ? undefined : "google";
  const binding = signInBinding(account, primary);
  if (!binding) throw challengeRequired();
  return issueSignInChallenge({ email, primary, passwordBinding: binding, setupBinding });
}

async function issueSignInChallenge(challenge: Challenge) {
  const token = randomBytes(32).toString("base64url");
  await redisCommand(["SET", challengeKey(token), JSON.stringify(challenge), "PX", String(challengeLifetime)]);
  return { token, maxAge: challengeLifetime };
}

export async function readSignInTotp(cookie: unknown) {
  if (typeof cookie !== "string" || !tokenPattern.test(cookie)) throw challengeRequired();
  const key = challengeKey(cookie);
  const raw = await redisCommand<string | null>(["GET", key]);
  if (!raw) throw challengeRequired();
  let challenge: Challenge;
  try {
    challenge = challengeSchema.parse(JSON.parse(raw));
  } catch {
    throw unavailable();
  }
  // Retire challenges issued for the previous automatic passkey step.
  if (challenge.verifiedEnrollmentId) throw challengeRequired();
  return { key, challenge };
}

export type PendingSignIn = Awaited<ReturnType<typeof readSignInTotp>>;

export async function getSignInMaskedPhone({ challenge }: PendingSignIn) {
  const account = await prisma.signupPassword.findUnique({
    where: { email: challenge.email, detailsCompletedAt: { not: null } },
    select: { passwordHash: true, googleSubject: true, phoneNumber: true, totpEnrollment: { select: { id: true } } },
  });
  if (!account || signInBinding(account, challenge.primary) !== challenge.passwordBinding ||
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
    if (!account || signInBinding(account, challenge.primary) !== challenge.passwordBinding) throw challengeRequired();
    if (challenge.setupBinding && (!account.onboardingSetupOnly ||
        account.onboardingTokenHash !== challenge.setupBinding ||
        !account.onboardingExpiresAt || account.onboardingExpiresAt.getTime() <= Date.now())) {
      throw challengeRequired();
    }
    return operation(tx);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 8000 });
}

export function requireAuthenticator(pending: PendingSignIn) {
  if (!pending.challenge.enrollmentId) {
    throw new ApiError("Use a registered passkey to continue signing in.", 403, undefined, {
      code: "SIGN_IN_PASSKEY_REQUIRED",
    });
  }
}


function withCurrentSignInFactor<T>(
  pending: PendingSignIn,
  operation: (tx: Prisma.TransactionClient, factor: SignInFactor) => Promise<T>,
) {
  requireAuthenticator(pending);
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
  return finishAuthenticatedSignIn(tx, pending.challenge.email, pending.challenge.next);
}

export async function finishAuthenticatedSignIn(tx: Prisma.TransactionClient, email: string, next?: SignInDestination) {
  const state = await tx.signupPassword.findUniqueOrThrow({
    where: { email },
    select: { organization: { select: { id: true } }, totpEnrollment: { select: { id: true } } },
  });
  let destination: SignInDestination | "two-factor-required";
  if (!state.organization) destination = "onboarding";
  else if (!state.totpEnrollment) destination = "two-factor-required";
  else if (next !== "onboarding") destination = next;
  const renewable = Boolean(state.organization && state.totpEnrollment);
  const onboarding = await issueCredential(tx, email);
  return { onboarding, next: destination, renewable };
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
  return withCurrentSignInFactor(pending, async (tx, factor) => {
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
    return finishVerifiedSignIn(tx, pending);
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
