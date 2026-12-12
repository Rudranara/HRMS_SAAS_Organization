import { randomBytes, randomUUID } from "node:crypto";
import { verify } from "argon2";
import { logger } from "../../config/logger.js";
import { prisma } from "../../database/prisma.js";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../utils/api-error.js";
import { onboardingDigest } from "./onboarding-credential.js";
import { hashRecoveryCode, recoveryCodeAlphabet } from "./recovery-code.js";
import { changeChallenge, readChallenge, totpBinding, totpUnavailable, type StoredChallenge, type TotpChallenge } from "./totp-challenge.js";
import { authenticatorQr, decryptTotpSecret, encryptTotpSecret, matchedTotpStep, newTotpSecret, totpConfigured } from "./totp-secret.js";

const bearerPattern = /^[A-Za-z0-9_-]{43}$/;
const enrollmentLifetime = 10 * 60_000;
const maximumAttempts = 5;
const claimLifetime = 15_000;

function failure(message: string, status: number, code: string) {
  return new ApiError(message, status, undefined, { code });
}

const sessionRequired = () => failure("Sign in again to set up your authenticator.", 401, "ONBOARDING_SESSION_REQUIRED");
const workspaceRequired = () => failure("Create your workspace before setting up an authenticator.", 403, "WORKSPACE_REQUIRED");
const alreadyEnrolled = () => failure("An authenticator app is already added.", 409, "TOTP_ALREADY_ENROLLED");
const inProgress = () => failure("Authenticator setup is in progress. Check its status and try again.", 409, "TOTP_ENROLLMENT_IN_PROGRESS");
const expired = () => failure("This setup has expired. Start again to get a new code.", 410, "TOTP_ENROLLMENT_EXPIRED");
const exhausted = () => failure("Too many incorrect codes. Restart setup to get a new code.", 429, "TOTP_ATTEMPTS_EXHAUSTED");
const reauthenticate = () => failure("Confirm your password to set up an authenticator.", 401, "TOTP_REAUTH_REQUIRED");

type EnrollmentAccount = { email: string; passwordHash: string | null; onboardingExpiresAt: Date };
export type TotpContext = EnrollmentAccount & { onboardingBinding: string; accountBinding: string };

export async function resolveTotpContext(cookie: unknown): Promise<TotpContext> {
  if (typeof cookie !== "string" || !bearerPattern.test(cookie)) throw sessionRequired();
  if (!totpConfigured()) throw totpUnavailable();

  const onboardingBinding = onboardingDigest(cookie);
  const account = await prisma.signupPassword.findUnique({
    where: { onboardingTokenHash: onboardingBinding, onboardingExpiresAt: { gt: new Date() }, detailsCompletedAt: { not: null } },
    select: { email: true, passwordHash: true, onboardingExpiresAt: true, organization: { select: { id: true } } },
  });
  if (!account?.onboardingExpiresAt) throw sessionRequired();
  if (!account.organization) throw workspaceRequired();
  return {
    email: account.email,
    passwordHash: account.passwordHash,
    onboardingExpiresAt: account.onboardingExpiresAt,
    onboardingBinding,
    accountBinding: totpBinding("account", account.email),
  };
}

async function withEnrollmentAccount<T>(
  context: TotpContext,
  operation: (tx: Prisma.TransactionClient, account: EnrollmentAccount) => Promise<T>,
) {
  return prisma.$transaction(async (tx) => {
    // Signup details, sign-in, reset, and workspace provisioning also serialize on this account row.
    const [account] = await tx.$queryRaw<(EnrollmentAccount & { onboardingTokenHash: string | null; detailsCompletedAt: Date | null })[]>`
      SELECT email, passwordHash, onboardingExpiresAt, onboardingTokenHash, detailsCompletedAt
      FROM signup_passwords WHERE email = ${context.email} FOR UPDATE`;
    if (!account?.detailsCompletedAt || account.onboardingTokenHash !== context.onboardingBinding ||
        !account.onboardingExpiresAt || account.onboardingExpiresAt.getTime() <= Date.now()) throw sessionRequired();
    const [workspace] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM organizations WHERE ownerEmail = ${account.email} FOR UPDATE`;
    if (!workspace) throw workspaceRequired();
    return operation(tx, account);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 8000 });
}

function sameGrant(challenge: TotpChallenge, context: TotpContext, cookie: unknown) {
  return typeof cookie === "string" && bearerPattern.test(cookie) &&
    challenge.accountBinding === context.accountBinding && challenge.onboardingBinding === context.onboardingBinding &&
    challenge.grantBinding === totpBinding("grant", cookie);
}

async function confirmedRecord(tx: Prisma.TransactionClient, email: string) {
  return tx.signupTotpEnrollment.findUnique({ where: { accountEmail: email }, select: { id: true } });
}

export async function totpStatus(context: TotpContext, cookie: unknown) {
  return withEnrollmentAccount(context, async (tx) => {
    if (await confirmedRecord(tx, context.email)) return { state: "enrolled" as const };
    const pending = (await readChallenge(context.accountBinding))?.value;
    if (!pending || pending.expiresAt <= Date.now() || pending.onboardingBinding !== context.onboardingBinding) {
      return { state: "not_started" as const };
    }
    return sameGrant(pending, context, cookie)
      ? { state: "pending" as const, expiresAt: new Date(pending.expiresAt).toISOString() }
      : { state: "pending" as const };
  });
}

function openSecret(challenge: TotpChallenge, context: TotpContext) {
  try {
    return decryptTotpSecret(Buffer.from(challenge.envelope, "base64"), challenge.keyId, {
      accountEmail: context.email, enrollmentId: challenge.id, purpose: "pending",
    });
  } catch {
    throw totpUnavailable();
  }
}

async function setupPayload(challenge: TotpChallenge, secret: string, email: string) {
  return {
    state: "pending" as const,
    enrollmentId: challenge.id,
    expiresAt: new Date(challenge.expiresAt).toISOString(),
    qrDataUrl: await authenticatorQr(secret, email),
    manualKey: secret,
  };
}

export async function startTotp(context: TotpContext, password: string | undefined, restart: boolean) {
  if (password !== undefined && (!context.passwordHash || !await verify(context.passwordHash, password))) {
    throw reauthenticate();
  }

  return withEnrollmentAccount(context, async (tx, account) => {
    if (account.passwordHash !== context.passwordHash) throw sessionRequired();
    if (await confirmedRecord(tx, account.email)) throw alreadyEnrolled();
    const previous = await readChallenge(context.accountBinding);
    if (previous && previous.value.onboardingBinding === context.onboardingBinding && previous.value.expiresAt > Date.now()) {
      if (!restart || previous.value.claimedUntil > Date.now()) throw inProgress();
    }

    const enrollmentCookie = randomBytes(32).toString("base64url");
    const id = randomUUID();
    const secret = newTotpSecret();
    const encrypted = encryptTotpSecret(secret, { accountEmail: account.email, enrollmentId: id, purpose: "pending" });
    const challenge: TotpChallenge = {
      id, accountBinding: context.accountBinding, onboardingBinding: context.onboardingBinding,
      grantBinding: totpBinding("grant", enrollmentCookie),
      envelope: encrypted.envelope.toString("base64"), keyId: encrypted.keyId,
      expiresAt: Math.min(Date.now() + enrollmentLifetime, account.onboardingExpiresAt.getTime()),
      attempts: 0, claimedUntil: 0,
    };
    const payload = await setupPayload(challenge, secret, account.email);
    if (challenge.expiresAt <= Date.now()) throw sessionRequired();
    await changeChallenge(context.accountBinding, previous, challenge);
    return { enrollmentCookie, expiresAt: new Date(challenge.expiresAt), payload };
  });
}

async function authorizedChallenge(context: TotpContext, cookie: unknown) {
  const pending = await readChallenge(context.accountBinding);
  if (!pending || pending.value.expiresAt <= Date.now()) throw expired();
  if (!sameGrant(pending.value, context, cookie)) throw reauthenticate();
  if (pending.value.claimedUntil > Date.now()) throw inProgress();
  if (pending.value.attempts >= maximumAttempts) throw exhausted();
  return pending;
}

export async function resumeTotp(context: TotpContext, cookie: unknown) {
  return withEnrollmentAccount(context, async (tx) => {
    if (await confirmedRecord(tx, context.email)) throw alreadyEnrolled();
    const { value } = await authorizedChallenge(context, cookie);
    const payload = await setupPayload(value, openSecret(value, context), context.email);
    if (value.expiresAt <= Date.now()) throw expired();
    return payload;
  });
}

export async function confirmTotp(context: TotpContext, cookie: unknown, enrollmentId: string, code: string) {
  let claimed: StoredChallenge | null = null;
  const recoveryCodes = await withEnrollmentAccount(context, async (tx) => {
    if (await confirmedRecord(tx, context.email)) throw alreadyEnrolled();
    const pending = await authorizedChallenge(context, cookie);
    if (pending.value.id !== enrollmentId) throw expired();

    const current = { ...pending.value, attempts: pending.value.attempts + 1, claimedUntil: Date.now() + claimLifetime };
    claimed = await changeChallenge(context.accountBinding, pending, current);
    const secret = openSecret(current, context);
    const step = await matchedTotpStep(secret, code);
    if (step === null) {
      await changeChallenge(context.accountBinding, claimed, { ...current, claimedUntil: 0 });
      throw current.attempts >= maximumAttempts ? exhausted() : failure("That code is incorrect. Enter the current code from your app.", 422, "TOTP_CODE_INVALID");
    }
    if (current.expiresAt <= Date.now()) throw expired();

    const encrypted = encryptTotpSecret(secret, { accountEmail: context.email, enrollmentId, purpose: "confirmed" });
    const codes = new Set<string>();
    while (codes.size < 8) {
      const characters = Array.from(randomBytes(12), (byte) => recoveryCodeAlphabet[byte & 31]).join("");
      codes.add(`${characters.slice(0, 4)}-${characters.slice(4, 8)}-${characters.slice(8)}`);
    }
    const recoveryCodeHashes = Array.from(codes, (recoveryCode) => hashRecoveryCode(enrollmentId, recoveryCode));
    await tx.signupTotpEnrollment.create({
      data: {
        id: enrollmentId, accountEmail: context.email, secretEnvelope: encrypted.envelope,
        encryptionKeyId: encrypted.keyId, lastAcceptedStep: step, recoveryCodeHashes,
      },
    });
    return Array.from(codes);
  });

  // The database uniqueness constraint remains authoritative even if deletion or delivery fails.
  try { await changeChallenge(context.accountBinding, claimed, null); }
  catch { logger.warn({ event: "totp_pending_cleanup_failed" }, "Confirmed authenticator pending cleanup did not finish"); }
  return { state: "enrolled" as const, recoveryCodes };
}
