import { Router } from "express";
import { z } from "zod";
import { passkeyEnrollmentLimiters } from "../../middleware/rate-limit.middleware.js";
import { sendSuccess } from "../../utils/api-response.js";
import { registrationAttestation, requirePasskeyOrigin } from "../passkey/webauthn.js";
import { enrollmentGrantCookie, enrollmentGrantCookieOptions } from "./passkey-enrollment-grant.js";
import { onboardingCookie } from "./onboarding-credential.js";
import { confirmPasskeyRegistration, findPasskeyEnrollmentSession, passkeyRegistrationOptions, verifyPasskeyEnrollmentAuthorization } from "./passkey-enrollment.service.js";

const router = Router();
const emptyOptionsRequest = z.strictObject({});

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.use(passkeyEnrollmentLimiters.ip, async (req, res, next) => {
  if (req.method !== "GET") requirePasskeyOrigin(req);
  const session = await findPasskeyEnrollmentSession(req.cookies[onboardingCookie], req.cookies[enrollmentGrantCookie]);
  res.locals.passkeyEnrollment = session;
  res.locals.rateLimitAccount = session.account;
  next();
}, passkeyEnrollmentLimiters.account);

router.get("/status", async (_req, res) => {
  await verifyPasskeyEnrollmentAuthorization(res.locals.passkeyEnrollment);
  sendSuccess(res, "Passkey enrollment authorized.", null);
});

router.post("/options", async (req, res) => {
  emptyOptionsRequest.parse(req.body);
  const result = await passkeyRegistrationOptions(res.locals.passkeyEnrollment);
  sendSuccess(res, "Passkey registration options.", result);
});

router.post("/verify", async (req, res) => {
  const { ceremonyId, response } = registrationAttestation.parse(req.body);
  await confirmPasskeyRegistration(res.locals.passkeyEnrollment, ceremonyId, response);
  res.clearCookie(enrollmentGrantCookie, enrollmentGrantCookieOptions);
  sendSuccess(res, "Passkey created.", null, 201);
});

export default router;
