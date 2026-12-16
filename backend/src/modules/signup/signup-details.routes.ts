import { Router } from "express";
import { z } from "zod";
import { logger } from "../../config/logger.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { prisma } from "../../database/prisma.js";
import { sendEmail } from "../../services/email.service.js";
import { ApiError } from "../../utils/api-error.js";
import { registrationCookieOptions } from "../email-verification/registration-credential.js";
import { issueOnboardingCredential, onboardingCookie, onboardingCookieOptions } from "../onboarding/onboarding-credential.js";
import { clearProfileTokenCookies, profileRefreshCookie } from "../onboarding/profile-token-cookies.js";
import { setPasskeyEnrollmentGrant } from "../onboarding/passkey-enrollment-grant.js";
import { signupDetailsCookie, signupDetailsDigest } from "./signup-details-credential.js";
import { createWelcomeEmail } from "./welcome-email.template.js";

const router = Router();
const name = z.string().trim().min(1).max(100).regex(/^[^\p{Cc}]+$/u);
const detailsRequest = z.object({
  firstName: name,
  lastName: name,
  phoneNumber: z.string().regex(/^\+[1-9][0-9]{6,14}$/),
  termsAccepted: z.boolean().optional(),
  marketingConsent: z.boolean().optional(),
}).strict();

function signupRequired() {
  return new ApiError("Your signup session has ended. Return to signup to continue.",
    HTTP_STATUS.UNAUTHORIZED, undefined, { code: "SIGNUP_DETAILS_SESSION_REQUIRED" });
}

router.get("/", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const token: unknown = req.cookies[signupDetailsCookie];
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw signupRequired();

  const account = await prisma.signupPassword.findUnique({
    where: { detailsTokenHash: signupDetailsDigest(token), detailsTokenExpiresAt: { gt: new Date() }, detailsCompletedAt: null },
    select: { email: true, firstName: true, lastName: true, googleSubject: true, termsPrivacyAcceptedAt: true },
  });
  if (!account) throw signupRequired();
  if (!account.googleSubject) {
    res.status(HTTP_STATUS.NO_CONTENT).end();
    return;
  }
  const { email, firstName, lastName } = account;
  res.json({ email, firstName, lastName, requiresLegalConsent: account.termsPrivacyAcceptedAt === null });
});

router.post("/", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.is("application/json")) throw new ApiError("Submit the personal details as JSON.", HTTP_STATUS.BAD_REQUEST);

  const token: unknown = req.cookies[signupDetailsCookie];
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw signupRequired();

  const { termsAccepted, marketingConsent, ...details } = detailsRequest.parse(req.body);
  const now = new Date();
  const onboarding = issueOnboardingCredential();
  const detailsTokenHash = signupDetailsDigest(token);
  const email = await prisma.$transaction(async (tx) => {
    const activeDetails = { detailsTokenHash, detailsTokenExpiresAt: { gt: now }, detailsCompletedAt: null };
    const account = await tx.signupPassword.findUnique({
      where: activeDetails,
      select: { email: true, googleSubject: true, termsPrivacyAcceptedAt: true },
    });
    if (!account) throw signupRequired();

    const requiresLegalConsent = Boolean(account.googleSubject) && account.termsPrivacyAcceptedAt === null;
    if (requiresLegalConsent && termsAccepted !== true) {
      throw new ApiError("Accept the Terms of Service and acknowledge the Privacy Policy to create your account.",
        HTTP_STATUS.BAD_REQUEST, undefined, { code: "SIGNUP_LEGAL_CONSENT_REQUIRED" });
    }
    const consent = requiresLegalConsent
      ? { termsPrivacyAcceptedAt: now, marketingOptInAt: marketingConsent === true ? now : null }
      : {};

    const saved = await tx.signupPassword.updateMany({
      where: { email: account.email, ...activeDetails },
      data: { ...details, ...consent, ...onboarding.data, detailsCompletedAt: now, detailsTokenHash: null, detailsTokenExpiresAt: null },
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
  if (req.cookies[profileRefreshCookie] !== undefined) clearProfileTokenCookies(res);
  await setPasskeyEnrollmentGrant(res, onboarding, "signup");
  res.status(HTTP_STATUS.NO_CONTENT).end();
});

export default router;
