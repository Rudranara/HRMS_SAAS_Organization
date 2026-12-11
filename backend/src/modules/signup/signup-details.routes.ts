import { Router } from "express";
import { z } from "zod";
import { logger } from "../../config/logger.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { prisma } from "../../database/prisma.js";
import { sendEmail } from "../../services/email.service.js";
import { ApiError } from "../../utils/api-error.js";
import { registrationCookieOptions } from "../email-verification/registration-credential.js";
import { issueOnboardingCredential, onboardingCookie, onboardingCookieOptions } from "../onboarding/onboarding-credential.js";
import { setPasskeyEnrollmentGrant } from "../onboarding/passkey-enrollment-grant.js";
import { signupDetailsCookie, signupDetailsDigest } from "./signup-details-credential.js";
import { createWelcomeEmail } from "./welcome-email.template.js";

const router = Router();
const name = z.string().trim().min(1).max(100).regex(/^[^\p{Cc}]+$/u);
const detailsRequest = z.object({
  firstName: name,
  lastName: name,
  phoneNumber: z.string().regex(/^\+[1-9][0-9]{6,14}$/),
}).strict();

function signupRequired() {
  return new ApiError("Your signup session has ended. Verify your email and set your password again to continue.",
    HTTP_STATUS.UNAUTHORIZED, undefined, { code: "SIGNUP_DETAILS_SESSION_REQUIRED" });
}

router.post("/", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.is("application/json")) throw new ApiError("Submit the personal details as JSON.", HTTP_STATUS.BAD_REQUEST);

  const token: unknown = req.cookies[signupDetailsCookie];
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw signupRequired();

  const details = detailsRequest.parse(req.body);
  const now = new Date();
  const onboarding = issueOnboardingCredential();
  const detailsTokenHash = signupDetailsDigest(token);
  const email = await prisma.$transaction(async (tx) => {
    const account = await tx.signupPassword.findUnique({ where: { detailsTokenHash }, select: { email: true } });
    if (!account) throw signupRequired();

    const saved = await tx.signupPassword.updateMany({
      where: { email: account.email, detailsTokenHash, detailsTokenExpiresAt: { gt: now }, detailsCompletedAt: null },
      data: { ...details, ...onboarding.data, detailsCompletedAt: now, detailsTokenHash: null, detailsTokenExpiresAt: null },
    });
    if (saved.count !== 1) throw signupRequired();
    return account.email;
  });

  const log = logger.child({ requestId: res.getHeader("X-Request-ID") });
  try {
    await sendEmail(createWelcomeEmail(email, details.firstName), log);
    log.info({ event: "signup_welcome_email_accepted" }, "SMTP accepted the signup welcome email");
  } catch {
    log.warn({ event: "signup_welcome_email_failed" }, "Signup completed but SMTP did not confirm the welcome email");
  }

  res.clearCookie(signupDetailsCookie, registrationCookieOptions);
  res.cookie(onboardingCookie, onboarding.token, { ...onboardingCookieOptions, expires: onboarding.data.onboardingExpiresAt });
  await setPasskeyEnrollmentGrant(res, onboarding, "signup");
  res.status(HTTP_STATUS.NO_CONTENT).end();
});

export default router;
