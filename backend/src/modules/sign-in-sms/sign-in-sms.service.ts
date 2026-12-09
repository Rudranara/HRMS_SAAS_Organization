import { createHmac, randomInt, randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { ApiError } from "../../utils/api-error.js";
import { withSignInFactor, type PendingSignIn } from "../sign-in/sign-in-totp.js";
import { digitalSmsConfiguration, submitDigitalSms } from "./digital-sms.js";
import { finishSmsSubmission, readSmsChallenge, reserveSmsCode, verifySmsCode } from "./sms-challenge.js";

function indianMobile(phone: string | null) {
  // Personal Details stores the phone in E.164. Digital SMS requires digits without the plus.
  return phone && /^\+91[6-9]\d{9}$/.test(phone) ? phone.slice(1) : null;
}

export async function getSmsAccountPhone({ challenge }: PendingSignIn) {
  const account = await prisma.signupPassword.findUnique({
    where: { email: challenge.email, detailsCompletedAt: { not: null } },
    select: { passwordHash: true, phoneNumber: true, totpEnrollment: { select: { id: true } } },
  });
  // Match the existing pending sign-in binding without modifying authenticator verification.
  const binding = account && createHmac("sha256", Buffer.from(env.EMAIL_OTP_HASH_KEY, "hex"))
    .update("hrms:sign-in-totp:password:v1\0").update(account.passwordHash).digest("hex");
  if (!account || binding !== challenge.passwordBinding || account.totpEnrollment?.id !== challenge.enrollmentId) {
    throw new ApiError("This verification session expired. Sign in again to continue.", 401, undefined, {
      code: "SIGN_IN_TOTP_SESSION_REQUIRED",
    });
  }
  return indianMobile(account.phoneNumber);
}

function phoneRequired(): never {
  throw new ApiError("Use another method. SMS requires a registered Indian mobile number.", 422, undefined, {
    code: "SIGN_IN_SMS_PHONE_REQUIRED",
  });
}

function activeConfiguration() {
  const config = digitalSmsConfiguration();
  if (!config) {
    throw new ApiError("SMS delivery is disabled. Use another method to sign in.", 503, undefined, {
      code: "SIGN_IN_SMS_DISABLED",
    });
  }
  return config;
}

function hashCode(pending: PendingSignIn, phone: string, code: string, key: string) {
  return createHmac("sha256", Buffer.from(key, "hex")).update("hrms:sign-in-sms:otp:v1\0")
    .update(JSON.stringify([pending.key, pending.challenge.email, pending.challenge.passwordBinding, phone, code]))
    .digest("hex");
}

function mask(phone: string) {
  return `•••••• ${phone.slice(-4)}`;
}

export async function getSmsSignInStatus(pending: PendingSignIn) {
  const phone = await getSmsAccountPhone(pending);
  const maskedPhone = phone ? mask(phone) : null;
  const enabled = Boolean(phone && digitalSmsConfiguration());
  const status = enabled ? (await readSmsChallenge(pending.key)).status
    : { delivery: "idle" as const, resendAfterSeconds: 0, canVerify: false, canResend: false };
  return { maskedPhone, enabled, ...status };
}

export async function sendSmsSignInCode(pending: PendingSignIn, phone: string | null, resend: boolean) {
  const config = activeConfiguration();
  if (!phone) return phoneRequired();
  const id = randomUUID();

  // A resend must rotate the numeric code, even in the event of a random collision.
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    const reserved = await reserveSmsCode(pending.key, hashCode(pending, phone, code, config.hashKey), resend, id);
    if (reserved.state === "collision") continue;
    const status = reserved.state === "reserved"
      ? (await finishSmsSubmission(pending.key, id, await submitDigitalSms(config, phone, code))).status
      : reserved.status;
    return { maskedPhone: mask(phone), enabled: true, ...status };
  }
  throw new ApiError("Couldn’t generate a replacement code. Please try again.", 503, undefined, {
    code: "SIGN_IN_SMS_UNAVAILABLE",
  });
}

export function confirmSmsSignIn(pending: PendingSignIn, code: string) {
  const config = activeConfiguration();
  return withSignInFactor(pending, async (tx) => {
    const account = await tx.signupPassword.findUnique({
      where: { email: pending.challenge.email },
      select: { phoneNumber: true },
    });
    const phone = indianMobile(account?.phoneNumber ?? null);
    if (!phone) return phoneRequired();
    const { state } = await verifySmsCode(pending.key, hashCode(pending, phone, code, config.hashKey));
    if (state !== "verified") {
      throw new ApiError(state === "empty" ? "Request a new SMS code." : "Enter the current SMS code from your phone.",
        422, undefined, { code: state === "empty" ? "SIGN_IN_SMS_CODE_REQUIRED" : "SIGN_IN_SMS_INVALID" });
    }
  });
}
