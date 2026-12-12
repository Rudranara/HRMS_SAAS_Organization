import { Router } from "express";
import { z } from "zod";
import { logger } from "../../config/logger.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { prisma } from "../../database/prisma.js";
import { forgotPasswordLimiter, resetOtpVerifyLimiter, resetPasswordLimiter } from "../../middleware/rate-limit.middleware.js";
import { sendEmail } from "../../services/email.service.js";
import { ApiError } from "../../utils/api-error.js";
import { sendSuccess } from "../../utils/api-response.js";
import { passwordRequest } from "../../utils/password-request.js";
import { completePasswordReset, confirmEmailVerification, passwordResetResendSeconds, resendEmailVerification, startEmailVerification } from "../email-verification/email-verification.service.js";
import { createPasswordResetSuccessEmail } from "./password-reset-success.template.js";
import { activePasswordResetCredential, passwordResetRequired, resetCookieOptions, resetCredentialCookie } from "./reset-credential.js";

const router = Router();
const emailRequest = z.object({ email: z.string().trim().max(254).pipe(z.email()) });
const challengeId = z.uuid();
const codeRequest = z.object({ code: z.string().regex(/^\d{6}$/) });
router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.post("/email", forgotPasswordLimiter, async (req, res) => {
  const { email } = emailRequest.parse(req.body);
  const log = logger.child({ requestId: res.getHeader("X-Request-ID"), purpose: "PASSWORD_RESET" });
  const challenge = await startEmailVerification(email, log, "PASSWORD_RESET");
  const maskedEmail = `${challenge.email.slice(0, 1)}••••${challenge.email.slice(challenge.email.lastIndexOf("@"))}`;
  res.setHeader("Retry-After", passwordResetResendSeconds);
  sendSuccess(res, "Password reset code submitted for email delivery.",
    { id: challenge.id, maskedEmail, resendAfterSeconds: passwordResetResendSeconds }, HTTP_STATUS.CREATED);
});

router.post("/email/:id/resend", forgotPasswordLimiter, async (req, res) => {
  const log = logger.child({ requestId: res.getHeader("X-Request-ID"), purpose: "PASSWORD_RESET" });
  await resendEmailVerification(challengeId.parse(req.params.id), log, "PASSWORD_RESET");
  res.setHeader("Retry-After", passwordResetResendSeconds);
  res.status(HTTP_STATUS.NO_CONTENT).end();
});

router.post("/email/:id/verify", resetOtpVerifyLimiter, async (req, res) => {
  const { code } = codeRequest.parse(req.body);
  const log = logger.child({ requestId: res.getHeader("X-Request-ID"), purpose: "PASSWORD_RESET" });
  const credential = await confirmEmailVerification(challengeId.parse(req.params.id), code, log, "PASSWORD_RESET");
  res.cookie(resetCredentialCookie, credential.token, { ...resetCookieOptions, expires: credential.expiresAt });
  res.status(HTTP_STATUS.NO_CONTENT).end();
});

router.get("/password/status", async (req, res) => {
  const challenge = await prisma.emailVerificationChallenge.findUnique({
    where: activePasswordResetCredential(req.cookies[resetCredentialCookie], new Date()),
    select: { id: true },
  });
  if (!challenge) throw passwordResetRequired();
  res.status(HTTP_STATUS.NO_CONTENT).end();
});

router.post("/password", resetPasswordLimiter, async (req, res) => {
  if (!req.is("application/json")) {
    throw new ApiError("Submit the password as JSON.", HTTP_STATUS.BAD_REQUEST);
  }

  const { password } = passwordRequest.parse(req.body);
  const reset = await completePasswordReset(req.cookies[resetCredentialCookie], password);

  const log = logger.child({ requestId: res.getHeader("X-Request-ID"), purpose: "PASSWORD_RESET" });
  try {
    await sendEmail(createPasswordResetSuccessEmail({ ...reset, userAgent: req.get("User-Agent"), ip: req.ip }), log);
    log.info({ event: "password_reset_confirmation_accepted" }, "SMTP accepted the password reset confirmation");
  } catch {
    log.warn({ event: "password_reset_confirmation_failed" }, "Password updated but SMTP did not confirm the notification");
  }

  res.clearCookie(resetCredentialCookie, resetCookieOptions);
  res.status(HTTP_STATUS.NO_CONTENT).end();
});

export default router;
