import { timingSafeEqual } from "node:crypto";
import { prisma } from "../../database/prisma.js";
import { redisKey, sendBoundedRedisCommand } from "../../database/redis.js";
import { EmailDeliveryError, sendEmail } from "../../services/email.service.js";
import { ApiError } from "../../utils/api-error.js";
import { totpBinding } from "./totp-challenge.js";
import type { TotpContext } from "./totp-enrollment.service.js";
import { createTotpEnabledEmail } from "./totp-enabled-email.template.js";

export function recoveryNoticeReceipt(context: TotpContext, enrollmentId: string) {
  return totpBinding("recovery-notice", `${context.onboardingBinding}:${enrollmentId}`);
}

export async function completeRecoveryCodes(context: TotpContext, receipt: unknown, userAgent?: string) {
  const invalidReceipt = () => new ApiError("This recovery code confirmation has expired.", 410, undefined, {
    code: "TOTP_RECOVERY_NOTICE_EXPIRED",
  });
  if (typeof receipt !== "string" || !/^[a-f0-9]{64}$/.test(receipt)) throw invalidReceipt();

  const enrollment = await prisma.signupTotpEnrollment.findUnique({
    where: { accountEmail: context.email }, select: { id: true, confirmedAt: true },
  });
  if (!enrollment || !timingSafeEqual(Buffer.from(receipt, "hex"), Buffer.from(recoveryNoticeReceipt(context, enrollment.id), "hex"))) {
    throw invalidReceipt();
  }

  const key = redisKey("session", `totp-recovery-notice:${enrollment.id}`);
  const expiresAt = context.onboardingExpiresAt.getTime();
  if (expiresAt <= Date.now()) throw invalidReceipt();

  const message = createTotpEnabledEmail({ email: context.email, enabledAt: enrollment.confirmedAt, userAgent });
  const claimed = await sendBoundedRedisCommand<string | null>(["SET", key, "sending", "NX", "PXAT", String(expiresAt)], 1000);
  if (claimed === null) {
    const state = await sendBoundedRedisCommand<string | null>(["GET", key], 1000);
    if (state === "complete") return;
    throw new ApiError("The security email is being processed. Please try again shortly.", 409, undefined, {
      code: "TOTP_RECOVERY_NOTICE_IN_PROGRESS",
    });
  }

  try {
    await sendEmail(message);
  } catch (error) {
    if (error instanceof EmailDeliveryError && error.outcome === "failed") {
      await sendBoundedRedisCommand(["DEL", key], 1000);
      throw new ApiError("The security email could not be sent. Please try again.", 503, undefined, {
        code: "TOTP_RECOVERY_NOTICE_FAILED",
      });
    }
    // SMTP may already have accepted the message. Preserve the claim to prevent a duplicate.
  }
  await sendBoundedRedisCommand(["SET", key, "complete", "XX", "KEEPTTL"], 1000);
}
