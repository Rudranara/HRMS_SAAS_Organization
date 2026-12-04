import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { signupEmailLimiter, signupOtpResendLimiter, signupOtpVerifyLimiter } from "../../middleware/rate-limit.middleware.js";
import { sendSuccess } from "../../utils/api-response.js";
import { verifySignUpTurnstile } from "../turnstile/turnstile.service.js";
import { confirmEmailVerification, resendEmailVerification, startEmailVerification } from "./email-verification.service.js";
import { registrationCookie, registrationCookieOptions } from "./registration-credential.js";

const router = Router();
const startRequest = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
  termsAccepted: z.literal(true),
  token: z.string().min(1).max(2048),
});
const challengeId = z.uuid();
const verificationRequest = z.object({ code: z.string().regex(/^\d{6}$/) });
const delivery = env.SMTP_HOST.toLowerCase() === "sandbox.smtp.mailtrap.io" ? "sandbox" : "email";

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.post("/", signupEmailLimiter, async (req, res) => {
  const log = logger.child({ requestId: res.getHeader("X-Request-ID") });
  const { email, token } = startRequest.parse(req.body);
  await verifySignUpTurnstile(token, log);
  const challenge = await startEmailVerification(email, log);
  const message = delivery === "sandbox"
    ? "Mailtrap Sandbox accepted the verification email."
    : "Verification email submitted for inbox delivery.";
  sendSuccess(res, message, { ...challenge, delivery }, HTTP_STATUS.CREATED);
});

router.post("/:id/resend", signupOtpResendLimiter, async (req, res) => {
  const log = logger.child({ requestId: res.getHeader("X-Request-ID") });
  await resendEmailVerification(challengeId.parse(req.params.id), log);
  res.setHeader("X-Email-Delivery", delivery);
  res.status(HTTP_STATUS.NO_CONTENT).end();
});

router.post("/:id/verify", signupOtpVerifyLimiter, async (req, res) => {
  const log = logger.child({ requestId: res.getHeader("X-Request-ID") });
  const { code } = verificationRequest.parse(req.body);
  const credential = await confirmEmailVerification(challengeId.parse(req.params.id), code, log);
  res.cookie(registrationCookie, credential.token, {
    ...registrationCookieOptions,
    expires: credential.expiresAt,
  });
  res.status(HTTP_STATUS.NO_CONTENT).end();
});

export default router;
