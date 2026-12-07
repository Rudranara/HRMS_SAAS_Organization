import { Router, type ErrorRequestHandler } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { signInAccountLimiter, signInLimiter, totpConfirmAccountLimiter, totpConfirmLimiter, totpSetupLimiters, totpStatusLimiter } from "../../middleware/rate-limit.middleware.js";
import { ApiError } from "../../utils/api-error.js";
import { sendSuccess } from "../../utils/api-response.js";
import { onboardingCookie, onboardingCookieOptions } from "./onboarding-credential.js";
import { totpUnavailable } from "./totp-challenge.js";
import { confirmTotp, resolveTotpContext, resumeTotp, startTotp, totpStatus } from "./totp-enrollment.service.js";

const router = Router();
const enrollmentCookie = "hrms_totp_enrollment";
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
  const result = await confirmTotp(res.locals.totpContext, req.cookies[enrollmentCookie], enrollmentId, code);
  res.clearCookie(enrollmentCookie, totpCookieOptions);
  sendSuccess(res, "Authenticator app added.", result);
});

const handleEnrollmentError: ErrorRequestHandler = (error, _req, _res, next) => {
  if (error instanceof ApiError || error instanceof z.ZodError) return next(error);
  next(totpUnavailable());
};
router.use(handleEnrollmentError);

export default router;
