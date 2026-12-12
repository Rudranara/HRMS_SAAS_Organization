import { Router, type ErrorRequestHandler } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { signInAccountLimiter, signInLimiter, totpConfirmAccountLimiter, totpConfirmLimiter, totpSetupLimiters, totpStatusLimiter } from "../../middleware/rate-limit.middleware.js";
import { ApiError } from "../../utils/api-error.js";
import { sendSuccess } from "../../utils/api-response.js";
import { finishTotpSetup, signInTotpCookie, signInTotpCookieOptions } from "../sign-in/sign-in-totp.js";
import { onboardingCookie, onboardingCookieOptions } from "./onboarding-credential.js";
import { totpUnavailable } from "./totp-challenge.js";
import { confirmTotp, resolveTotpContext, resumeTotp, startTotp, totpStatus } from "./totp-enrollment.service.js";
import { completeRecoveryCodes, recoveryNoticeReceipt } from "./totp-recovery-notice.js";

const router = Router();
const enrollmentCookie = "hrms_totp_enrollment";
const recoveryNoticeCookie = "hrms_totp_recovery_notice";
const totpCookieOptions = { ...onboardingCookieOptions, path: `${onboardingCookieOptions.path}/totp` };
const frontendOrigin = new URL(env.FRONTEND_URL).origin;
const password = z.string().min(1).max(128);
const setupRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), password: password.optional() }),
  z.strictObject({ action: z.literal("restart"), password: password.optional() }),
  z.strictObject({ action: z.literal("resume") }),
]);
const confirmation = z.strictObject({ enrollmentId: z.uuid(), code: z.string().regex(/^[0-9]{6}$/) });

router.use((req, _res, next) => {
  if (req.method === "POST") {
    if (req.get("Origin") !== frontendOrigin) {
      throw new ApiError("This request origin is not allowed.", 403, undefined, { code: "TOTP_ORIGIN_REQUIRED" });
    }
    if (!req.is("application/json")) {
      throw new ApiError("Submit authenticator details as JSON.", 415, undefined, { code: "TOTP_JSON_REQUIRED" });
    }
  }
  next();
});

router.use(async (req, res, next) => {
  const context = await resolveTotpContext(req.cookies[onboardingCookie]);
  res.locals.totpContext = context;
  res.locals.rateLimitAccount = context.email;
  next();
});

router.get("/status", totpStatusLimiter, async (req, res) => {
  sendSuccess(res, "Authenticator setup status.", await totpStatus(res.locals.totpContext, req.cookies[enrollmentCookie]));
});

// Route each validated action through its own limits without accepting a client-supplied account key.
router.post("/enrollment", (req, res, next) => {
  const setup = setupRequest.parse(req.body);
  res.locals.totpSetup = setup;
  next();
});

for (const action of ["start", "restart", "resume"] as const) {
  const passwordLimits = action === "resume" ? [] : [signInLimiter, signInAccountLimiter];
  router.post("/enrollment",
    (_req, res, next) => next(res.locals.totpSetup.action === action ? undefined : "route"),
    ...totpSetupLimiters[action], ...passwordLimits,
    async (req, res) => {
      const setup: z.infer<typeof setupRequest> = res.locals.totpSetup;
      const context = res.locals.totpContext;
      if (setup.action === "resume") {
        sendSuccess(res, "Authenticator setup ready.", await resumeTotp(context, req.cookies[enrollmentCookie]));
        return;
      }
      const pending = await startTotp(context, setup.password, setup.action === "restart");
      res.cookie(enrollmentCookie, pending.enrollmentCookie, { ...totpCookieOptions, expires: pending.expiresAt });
      sendSuccess(res, "Authenticator setup ready.", pending.payload);
    },
  );
}

router.post("/enrollment/confirm", totpConfirmLimiter, totpConfirmAccountLimiter, async (req, res) => {
  const { code, enrollmentId } = confirmation.parse(req.body);
  const context = res.locals.totpContext;
  const result = await confirmTotp(context, req.cookies[enrollmentCookie], enrollmentId, code);
  res.clearCookie(enrollmentCookie, totpCookieOptions);
  res.cookie(recoveryNoticeCookie, recoveryNoticeReceipt(context, enrollmentId), {
    ...totpCookieOptions, expires: context.onboardingExpiresAt,
  });
  sendSuccess(res, "Authenticator app added.", result);
});

router.post("/recovery-codes/complete", totpStatusLimiter, async (req, res) => {
  z.strictObject({}).parse(req.body);
  const context = res.locals.totpContext;
  await completeRecoveryCodes(context, req.cookies[recoveryNoticeCookie], req.get("User-Agent"));
  const pending = await finishTotpSetup(context.email, context.onboardingBinding);
  if (pending) res.cookie(signInTotpCookie, pending.token, { ...signInTotpCookieOptions, maxAge: pending.maxAge });
  sendSuccess(res, "Recovery code setup complete.", pending ? { next: "verify-passkey" } : null);
});

const handleEnrollmentError: ErrorRequestHandler = (error, _req, _res, next) => {
  if (error instanceof ApiError || error instanceof z.ZodError) return next(error);
  next(totpUnavailable());
};
router.use(handleEnrollmentError);

export default router;
