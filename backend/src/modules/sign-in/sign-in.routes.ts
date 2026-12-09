import { verify } from "argon2";
import { Router, type Request, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { prisma } from "../../database/prisma.js";
import {
  signInAccountLimiter, signInEmailSendAccountLimiter, signInLimiter,
  signInSmsRecipientLimiter, signInSmsSendLimiter, signInSmsVerifyAccountLimiter, signInSmsVerifyLimiter,
  signInTotpAccountLimiter, signInTotpLimiter,
} from "../../middleware/rate-limit.middleware.js";
import { ApiError } from "../../utils/api-error.js";
import { sendSuccess } from "../../utils/api-response.js";
import { normalizeSignupEmail } from "../signup/signup-email.js";
import { issueOnboardingCredential, onboardingCookie, onboardingCookieOptions } from "../onboarding/onboarding-credential.js";
import { recoveryCodeAlphabet } from "../onboarding/recovery-code.js";
import {
  beginSignIn, confirmSignInRecoveryCode, confirmSignInTotp, readSignInTotp, signInDestination, signInTotpCookie,
  signInTotpCookieOptions, type SignInDestination,
} from "./sign-in-totp.js";

import { confirmSignInEmail, sendSignInEmailCode } from "./sign-in-email.js";

import { confirmSmsSignIn, getSmsAccountPhone, getSmsSignInStatus, sendSmsSignInCode } from "../sign-in-sms/sign-in-sms.service.js";

const router = Router();
const credentials = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
  password: z.string().min(1).max(128),
  continue: signInDestination,
});
const confirmation = z.strictObject({ code: z.string().regex(/^[0-9]{6}$/) });
const recoveryGroup = "[" + recoveryCodeAlphabet + "]{4}";
const recoveryCodePattern = new RegExp("^(" + recoveryGroup + ")-?(" + recoveryGroup + ")-?(" + recoveryGroup + ")$");
const recoveryConfirmation = z.strictObject({
  code: z.string().max(32).trim().toUpperCase().regex(recoveryCodePattern)
    .transform((code) => code.replace(recoveryCodePattern, "$1-$2-$3")),
});
const codeRequest = z.strictObject({ resend: z.boolean() });
const frontendOrigin = new URL(env.FRONTEND_URL).origin;
// A hash of random data makes missing and incomplete accounts run the same verification step.
const dummyHash = "$argon2id$v=19$m=65536,t=3,p=4$C1hPhdSJOmfj2I2rqsG3OA$ZD6vLsTqgsDn1IutxoQod6DX55uIUPfjb9H6Yz1TBlo";

function requireJson(req: Request, requireOrigin: boolean) {
  const origin = req.get("Origin");
  if (!req.is("application/json") || ((origin || requireOrigin) && origin !== frontendOrigin)) {
    throw new ApiError("This request origin or format is not allowed.", HTTP_STATUS.FORBIDDEN);
  }
}

function completeSignIn(res: Response, onboarding: ReturnType<typeof issueOnboardingCredential>, next: SignInDestination) {
  res.cookie(onboardingCookie, onboarding.token, { ...onboardingCookieOptions, expires: onboarding.data.onboardingExpiresAt });
  sendSuccess(res, "Sign-in successful.", next ? { next } : undefined);
}

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.post("/", signInLimiter, signInAccountLimiter, async (req, res) => {
  const { email, password, continue: destination } = credentials.parse(req.body);
  requireJson(req, Boolean(destination));
  const account = await prisma.signupPassword.findUnique({
    where: { email: normalizeSignupEmail(email), detailsCompletedAt: { not: null } },
    select: { email: true, passwordHash: true },
  });
  const matches = await verify(account?.passwordHash ?? dummyHash, password);
  if (!account || !matches) {
    throw new ApiError("Email or password is incorrect.", HTTP_STATUS.UNAUTHORIZED,
      undefined, { code: "SIGN_IN_INVALID_CREDENTIALS" });
  }

  const result = await beginSignIn(account.email, account.passwordHash, destination);
  if (result.pending) {
    res.cookie(signInTotpCookie, result.pending.token, { ...signInTotpCookieOptions, maxAge: result.pending.maxAge });
    sendSuccess(res, "Authenticator verification required.", { next: "verify-authenticator" });
    return;
  }
  completeSignIn(res, result.onboarding, destination);
});

router.get("/totp", async (req, res) => {
  await readSignInTotp(req.cookies[signInTotpCookie]);
  sendSuccess(res, "Authenticator verification required.", null);
});

const loadSignInChallenge: RequestHandler = async (req, res, next) => {
  requireJson(req, true);
  const pending = await readSignInTotp(req.cookies[signInTotpCookie]);
  res.locals.signInTotp = pending;
  res.locals.rateLimitAccount = pending.challenge.email;
  next();
};

router.post("/totp", signInTotpLimiter, loadSignInChallenge, signInTotpAccountLimiter, async (req, res) => {
  const { code } = confirmation.parse(req.body);
  const result = await confirmSignInTotp(res.locals.signInTotp, code);
  res.clearCookie(signInTotpCookie, signInTotpCookieOptions);
  completeSignIn(res, result.onboarding, result.next);
});

router.post("/totp/recovery-code", signInTotpLimiter, loadSignInChallenge, signInTotpAccountLimiter, async (req, res) => {
  const { code } = recoveryConfirmation.parse(req.body);
  const result = await confirmSignInRecoveryCode(res.locals.signInTotp, code);
  res.clearCookie(signInTotpCookie, signInTotpCookieOptions);
  completeSignIn(res, result.onboarding, undefined);
});

router.post("/totp/email/send", signInTotpLimiter, loadSignInChallenge, signInEmailSendAccountLimiter, async (req, res) => {
  const { resend } = codeRequest.parse(req.body);
  const result = await sendSignInEmailCode(res.locals.signInTotp, resend, req.get("user-agent"));
  sendSuccess(res, "Email verification status.", { ...result, serverTime: Date.now() });
});

router.post("/totp/email/verify", signInTotpLimiter, loadSignInChallenge, signInTotpAccountLimiter, async (req, res) => {
  const { code } = confirmation.parse(req.body);
  const result = await confirmSignInEmail(res.locals.signInTotp, code);
  res.clearCookie(signInTotpCookie, signInTotpCookieOptions);
  completeSignIn(res, result.onboarding, result.next);
});

router.get("/totp/sms", async (req, res) => {
  const pending = await readSignInTotp(req.cookies[signInTotpCookie]);
  sendSuccess(res, "SMS verification status.", await getSmsSignInStatus(pending));
});

const loadSmsRecipient: RequestHandler = async (_req, res, next) => {
  const phone = await getSmsAccountPhone(res.locals.signInTotp);
  res.locals.smsPhone = phone;
  res.locals.rateLimitAccount = phone ?? undefined;
  next();
};

router.post("/totp/sms/send", signInSmsSendLimiter, loadSignInChallenge, loadSmsRecipient, signInSmsRecipientLimiter, async (req, res) => {
  const { resend } = codeRequest.parse(req.body);
  const result = await sendSmsSignInCode(res.locals.signInTotp, res.locals.smsPhone, resend);
  sendSuccess(res, "SMS verification status.", result);
});

router.post("/totp/sms/verify", signInSmsVerifyLimiter, loadSignInChallenge, signInSmsVerifyAccountLimiter, async (req, res) => {
  const { code } = confirmation.parse(req.body);
  const result = await confirmSmsSignIn(res.locals.signInTotp, code);
  res.clearCookie(signInTotpCookie, signInTotpCookieOptions);
  completeSignIn(res, result.onboarding, result.next);
});

export default router;
