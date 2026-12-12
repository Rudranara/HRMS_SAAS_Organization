import { createHash, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { argon2id, hash } from "argon2";
import { logger } from "../../config/logger.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { prisma } from "../../database/prisma.js";
import { Prisma, type EmailVerificationPurpose, type EmailVerificationRecipient } from "../../generated/prisma/client.js";
import { EmailDeliveryError, sendEmail } from "../../services/email.service.js";
import { ApiError } from "../../utils/api-error.js";
import { createPasswordResetEmail } from "../password-reset/password-reset-email.template.js";
import { activePasswordResetCredential, issuePasswordResetCredential, passwordResetRequired } from "../password-reset/reset-credential.js";
import { normalizeSignupEmail, requireAvailableSignupEmail } from "../signup/signup-email.js";
import { issueRegistrationCredential } from "./registration-credential.js";
import { verificationDigest } from "./verification-crypto.js";
import { createVerificationEmail } from "./verification-email.template.js";

const minute = 60_000;
const codeLifetime = 10 * minute;
const challengeLifetime = 30 * minute;
const deliveryWindow = 15 * minute;
const deliveryLimit = 3;
const failureLimit = 6;
const failureCooldown = 10_000;
const reservationLifetime = 2 * minute;
export const passwordResetResendSeconds = 30;

type Delivery = { id: string; challengeId: string; key: string; email: string; code: string; hash: string; resend: boolean; purpose: EmailVerificationPurpose };

function failure(message: string, status: number, code: string, retryAfterSeconds?: number) {
  return new ApiError(message, status, undefined, { code, retryAfterSeconds });
}

function challengeEnded() {
  return failure("This verification session has ended. Start again to get a new code.", HTTP_STATUS.GONE, "EMAIL_CHALLENGE_ENDED");
}

async function requireEmailForPurpose(db: Prisma.TransactionClient, email: string, purpose: EmailVerificationPurpose) {
  if (purpose === "SIGNUP") return requireAvailableSignupEmail(db, email);

  const completed = await db.signupPassword.findUnique({
    where: { email, detailsCompletedAt: { not: null }, passwordHash: { not: null } },
    select: { email: true },
  });
  if (!completed) throw failure("This email address does not exist.", HTTP_STATUS.NOT_FOUND, "RESET_EMAIL_NOT_FOUND");
}

function codeDigest(purpose: EmailVerificationPurpose, id: string, code: string) {
  return verificationDigest(purpose === "PASSWORD_RESET" ? "password-reset-otp" : "otp", `${id}:${code}`);
}

function retryAt(until: Date, now: Date): number {
  return Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 1000));
}

function isPrismaError(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

async function withRecipient<T>(key: string, operation: (tx: Prisma.TransactionClient, recipient: EmailVerificationRecipient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        // The update acquires the same recipient row lock for starts, resends, and verification.
        const recipient = await tx.emailVerificationRecipient.update({ where: { key }, data: { updatedAt: new Date() } });
        return operation(tx, recipient);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    } catch (error) {
      if (attempt === 2 || !isPrismaError(error, "P2034")) throw error;
    }
  }
}

const clearReservation = { pendingDeliveryId: null, pendingChallengeId: null, pendingUntil: null };

async function recoverReservation(tx: Prisma.TransactionClient, recipient: EmailVerificationRecipient, now: Date) {
  if (!recipient.pendingUntil || recipient.pendingUntil > now) return recipient;

  if (recipient.pendingChallengeId) {
    await tx.emailVerificationChallenge.updateMany({
      where: { id: recipient.pendingChallengeId, deliveryStatus: "SENDING" },
      data: { deliveryStatus: "UNCONFIRMED" },
    });
  }
  return tx.emailVerificationRecipient.update({ where: { key: recipient.key }, data: clearReservation });
}

async function requireChallengeKey(id: string, purpose: EmailVerificationPurpose): Promise<string> {
  const challenge = await prisma.emailVerificationChallenge.findUnique({ where: { id, purpose }, select: { recipientKey: true } });
  if (!challenge) throw challengeEnded();
  return challenge.recipientKey;
}

async function getActiveChallenge(tx: Prisma.TransactionClient, recipient: EmailVerificationRecipient, id: string, now: Date) {
  if (recipient.activeChallengeId !== id) return null;
  const challenge = await tx.emailVerificationChallenge.findUnique({ where: { id } });
  if (!challenge || (challenge.verificationStatus !== "PENDING" && challenge.verificationStatus !== "EXPIRED")) return null;
  if (challenge.expiresAt > now) return challenge;

  await tx.emailVerificationChallenge.update({ where: { id }, data: { verificationStatus: "EXPIRED", codeHash: null } });
  await tx.emailVerificationRecipient.update({ where: { key: recipient.key }, data: { activeChallengeId: null } });
  return null;
}

function pendingDelivery() {
  return failure("A verification email is being sent. Wait a moment and retry.", HTTP_STATUS.CONFLICT, "EMAIL_SEND_IN_PROGRESS", 2);
}

async function reserveDelivery(key: string, input: { email: string } | { challengeId: string }, purpose: EmailVerificationPurpose): Promise<Delivery> {
  const result = await withRecipient(key, async (tx, current) => {
    const now = new Date();
    const recipient = await recoverReservation(tx, current, now);
    const resend = "challengeId" in input;
    const existing = resend ? await getActiveChallenge(tx, recipient, input.challengeId, now) : null;
    const address = "email" in input ? input.email : existing?.email;
    if (!address) return challengeEnded();
    const email = normalizeSignupEmail(address);
    await requireEmailForPurpose(tx, email, purpose);
    if (recipient.pendingDeliveryId) return pendingDelivery();

    const windowEndsAt = recipient.windowEndsAt && recipient.windowEndsAt > now ? recipient.windowEndsAt : new Date(now.getTime() + deliveryWindow);
    const sameWindow = recipient.windowEndsAt === windowEndsAt;
    const sendCount = sameWindow ? recipient.sendCount : 0;
    const failureCount = sameWindow ? recipient.failureCount : 0;
    if (sendCount >= deliveryLimit || failureCount >= failureLimit) {
      return failure("Too many requests for a code.", HTTP_STATUS.TOO_MANY_REQUESTS, "EMAIL_SEND_LIMIT", retryAt(windowEndsAt, now));
    }
    if (recipient.nextSendAt && recipient.nextSendAt > now) {
      return failure("Please wait before requesting another code.", HTTP_STATUS.TOO_MANY_REQUESTS, "EMAIL_SEND_COOLDOWN", retryAt(recipient.nextSendAt, now));
    }

    const challengeId = existing?.id ?? randomUUID();
    let code: string;
    let hash: string;
    do {
      code = randomInt(1_000_000).toString().padStart(6, "0");
      hash = codeDigest(purpose, challengeId, code);
    } while (hash === existing?.codeHash);

    if (existing) {
      await tx.emailVerificationChallenge.update({ where: { id: challengeId }, data: { deliveryStatus: "SENDING" } });
    } else {
      await tx.emailVerificationChallenge.create({
        data: { id: challengeId, recipientKey: key, email, purpose, expiresAt: new Date(now.getTime() + challengeLifetime), deliveryStatus: "SENDING" },
      });
    }

    const id = randomUUID();
    await tx.emailVerificationRecipient.update({
      where: { key },
      data: {
        windowEndsAt, sendCount: sendCount + 1, failureCount,
        pendingDeliveryId: id, pendingChallengeId: challengeId, pendingUntil: new Date(now.getTime() + reservationLifetime),
      },
    });
    return { id, key, challengeId, email, code, hash, resend, purpose };
  });
  if (result instanceof ApiError) throw result;
  return result;
}

async function settleDelivery(delivery: Delivery, outcome: "accepted" | "failed" | "unconfirmed"): Promise<void> {
  const settled = await withRecipient(delivery.key, async (tx, recipient) => {
    if (recipient.pendingDeliveryId !== delivery.id) return false;
    const now = new Date();
    const retryDelay = outcome === "failed" ? failureCooldown
      : outcome === "accepted" && delivery.purpose === "PASSWORD_RESET" ? passwordResetResendSeconds * 1000 : minute;
    if (outcome === "accepted") {
      const challenge = await tx.emailVerificationChallenge.findUniqueOrThrow({ where: { id: delivery.challengeId } });
      if (recipient.activeChallengeId && recipient.activeChallengeId !== delivery.challengeId) {
        await tx.emailVerificationChallenge.updateMany({
          where: { id: recipient.activeChallengeId, verificationStatus: { in: ["PENDING", "EXPIRED"] } },
          data: { verificationStatus: "SUPERSEDED", codeHash: null },
        });
      }
      await tx.emailVerificationChallenge.update({
        where: { id: delivery.challengeId },
        data: {
          codeHash: delivery.hash,
          codeExpiresAt: new Date(now.getTime() + codeLifetime),
          expiresAt: delivery.resend ? new Date(Math.max(challenge.expiresAt.getTime(), now.getTime() + codeLifetime)) : new Date(now.getTime() + challengeLifetime),
          deliveredAt: now,
          deliveryStatus: "ACCEPTED",
          verificationStatus: "PENDING",
          ...(delivery.resend && { resendCount: { increment: 1 } }),
        },
      });
    } else {
      await tx.emailVerificationChallenge.update({
        where: { id: delivery.challengeId },
        data: { deliveryStatus: outcome === "failed" ? "FAILED" : "UNCONFIRMED" },
      });
    }

    await tx.emailVerificationRecipient.update({
      where: { key: delivery.key },
      data: {
        ...clearReservation,
        nextSendAt: new Date(now.getTime() + retryDelay),
        ...(outcome === "accepted" && { activeChallengeId: delivery.challengeId }),
        ...(outcome === "failed" && { sendCount: { decrement: 1 }, failureCount: { increment: 1 } }),
      },
    });
    return true;
  });
  if (!settled) throw failure("We couldn't confirm email delivery. Request a new code.", HTTP_STATUS.SERVICE_UNAVAILABLE, "EMAIL_DELIVERY_UNCONFIRMED");
}

async function deliverCode(delivery: Delivery, log: typeof logger): Promise<void> {
  log.info({ event: "otp_generated", resend: delivery.resend }, "Verification code generated");
  let outcome: "accepted" | "failed" | "unconfirmed" = "accepted";
  try {
    const template = delivery.purpose === "PASSWORD_RESET" ? createPasswordResetEmail : createVerificationEmail;
    await sendEmail(template(delivery.email, delivery.code, codeLifetime / minute), log);
  } catch (error) {
    outcome = error instanceof EmailDeliveryError ? error.outcome : "unconfirmed";
  }

  if (outcome === "accepted") {
    log.info({ event: "otp_smtp_accepted", resend: delivery.resend }, "SMTP accepted the verification email");
  } else {
    log.warn({ event: "otp_smtp_failed", outcome, resend: delivery.resend }, "SMTP verification email delivery unsuccessful");
  }
  await settleDelivery(delivery, outcome);

  if (outcome === "failed") {
    throw failure("The mail server couldn't send the code.", HTTP_STATUS.SERVICE_UNAVAILABLE, "EMAIL_DELIVERY_FAILED", failureCooldown / 1000);
  }
  if (outcome === "unconfirmed") {
    throw failure("The mail server didn't confirm delivery. Request a new code if the previous code doesn't work.", HTTP_STATUS.SERVICE_UNAVAILABLE, "EMAIL_DELIVERY_UNCONFIRMED", minute / 1000);
  }
}

export async function startEmailVerification(address: string, log = logger, purpose: EmailVerificationPurpose = "SIGNUP") {
  const email = normalizeSignupEmail(address);
  await requireEmailForPurpose(prisma, email, purpose);
  const key = createHash("sha256").update(purpose === "PASSWORD_RESET" ? `password-reset:${email}` : email).digest("hex");
  try {
    await prisma.emailVerificationRecipient.create({ data: { key } });
  } catch (error) {
    if (!isPrismaError(error, "P2002")) throw error;
  }
  const delivery = await reserveDelivery(key, { email }, purpose);
  await deliverCode(delivery, log);
  return { id: delivery.challengeId, email };
}

export async function resendEmailVerification(id: string, log = logger, purpose: EmailVerificationPurpose = "SIGNUP"): Promise<void> {
  const delivery = await reserveDelivery(await requireChallengeKey(id, purpose), { challengeId: id }, purpose);
  await deliverCode(delivery, log);
}

export async function confirmEmailVerification(id: string, code: string, log = logger, purpose: EmailVerificationPurpose = "SIGNUP") {
  const key = await requireChallengeKey(id, purpose);
  const result = await withRecipient(key, async (tx, current) => {
    const now = new Date();
    const recipient = await recoverReservation(tx, current, now);
    const challenge = await getActiveChallenge(tx, recipient, id, now);
    if (!challenge) return challengeEnded();
    if (recipient.pendingDeliveryId) return pendingDelivery();
    if (!challenge.codeExpiresAt || challenge.codeExpiresAt <= now || !challenge.codeHash) {
      await tx.emailVerificationChallenge.update({ where: { id }, data: { verificationStatus: "EXPIRED" } });
      return failure("This code expired. Request a new code.", HTTP_STATUS.BAD_REQUEST, "EMAIL_CODE_EXPIRED");
    }

    const candidate = codeDigest(purpose, id, code);
    if (!timingSafeEqual(Buffer.from(challenge.codeHash, "hex"), Buffer.from(candidate, "hex"))) {
      const attemptsLeft = challenge.attemptsLeft - 1;
      await tx.emailVerificationChallenge.update({
        where: { id }, data: { attemptsLeft, ...(attemptsLeft === 0 && { verificationStatus: "LOCKED", codeHash: null }) },
      });
      return attemptsLeft === 0
        ? failure("Too many incorrect attempts. Start again to get a new code.", HTTP_STATUS.GONE, "EMAIL_ATTEMPTS_EXHAUSTED")
        : failure("That code is incorrect. Check the email and try again.", HTTP_STATUS.BAD_REQUEST, "EMAIL_CODE_INVALID");
    }

    await requireEmailForPurpose(tx, normalizeSignupEmail(challenge.email), purpose);
    const credential = purpose === "PASSWORD_RESET" ? issuePasswordResetCredential(now) : issueRegistrationCredential(now);
    await tx.emailVerificationChallenge.update({
      where: { id },
      data: {
        verificationStatus: "VERIFIED", verifiedAt: now, codeHash: null,
        registrationHash: credential.hash, registrationExpiresAt: credential.expiresAt,
      },
    });
    await tx.emailVerificationRecipient.update({ where: { key }, data: { activeChallengeId: null } });
    return { token: credential.token, expiresAt: credential.expiresAt };
  });

  if (result instanceof ApiError) {
    if (result.feedback?.code === "EMAIL_CODE_EXPIRED" || result.feedback?.code === "EMAIL_CHALLENGE_ENDED") {
      log.info({ event: "otp_expired_or_closed", code: result.feedback.code }, "Email verification challenge no longer usable");
    }
    throw result;
  }
  log.info({ event: "otp_verified", purpose }, "Email verified and verification credential issued");
  return result;
}

export async function completePasswordReset(input: unknown, password: string) {
  const challenge = await prisma.emailVerificationChallenge.findUnique({
    where: activePasswordResetCredential(input, new Date()), select: { recipientKey: true, email: true },
  });
  if (!challenge) throw passwordResetRequired();

  const passwordHash = await hash(password, { type: argon2id });
  const { recipientKey, email } = challenge;
  return withRecipient(recipientKey, async (tx) => {
    const now = new Date();
    const consumed = await tx.emailVerificationChallenge.updateMany({
      where: { ...activePasswordResetCredential(input, now), recipientKey },
      data: { registrationConsumedAt: now },
    });
    if (consumed.count !== 1) throw passwordResetRequired();

    const updated = await tx.signupPassword.updateMany({
      where: { email, detailsCompletedAt: { not: null }, passwordHash: { not: null } }, data: { passwordHash, onboardingTokenHash: null, onboardingExpiresAt: null },
    });
    if (updated.count !== 1) throw passwordResetRequired();

    const passwordReset = { recipientKey, purpose: "PASSWORD_RESET" } as const;
    await tx.emailVerificationChallenge.updateMany({
      where: { ...passwordReset, registrationHash: { not: null }, registrationConsumedAt: null },
      data: { registrationConsumedAt: now },
    });
    await tx.emailVerificationChallenge.updateMany({
      where: { ...passwordReset, verificationStatus: { in: ["PENDING", "EXPIRED"] } },
      data: { verificationStatus: "SUPERSEDED", codeHash: null },
    });
    await tx.emailVerificationRecipient.update({
      where: { key: recipientKey }, data: { ...clearReservation, activeChallengeId: null },
    });
    return { email, resetAt: now };
  });
}
