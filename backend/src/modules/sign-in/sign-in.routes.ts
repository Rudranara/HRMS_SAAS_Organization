import { verify } from "argon2";
import { Router } from "express";
import { z } from "zod";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { prisma } from "../../database/prisma.js";
import { signInAccountLimiter, signInLimiter } from "../../middleware/rate-limit.middleware.js";
import { ApiError } from "../../utils/api-error.js";
import { sendSuccess } from "../../utils/api-response.js";
import { normalizeSignupEmail } from "../signup/signup-email.js";
import { issueOnboardingCredential, onboardingCookie, onboardingCookieOptions } from "../onboarding/onboarding-credential.js";

const router = Router();
const credentials = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
  password: z.string().min(1).max(128),
});
// A hash of random data makes missing and incomplete accounts run the same verification step.
const dummyHash = "$argon2id$v=19$m=65536,t=3,p=4$C1hPhdSJOmfj2I2rqsG3OA$ZD6vLsTqgsDn1IutxoQod6DX55uIUPfjb9H6Yz1TBlo";

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.post("/", signInLimiter, signInAccountLimiter, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const account = await prisma.signupPassword.findUnique({
    where: { email: normalizeSignupEmail(email), detailsCompletedAt: { not: null } },
    select: { email: true, passwordHash: true },
  });

  const matches = await verify(account?.passwordHash ?? dummyHash, password);
  if (!account || !matches) {
    throw new ApiError("Email or password is incorrect.", HTTP_STATUS.UNAUTHORIZED,
      undefined, { code: "SIGN_IN_INVALID_CREDENTIALS" });
  }

  const onboarding = issueOnboardingCredential();
  const updated = await prisma.signupPassword.updateMany({ where: { email: account.email, passwordHash: account.passwordHash }, data: onboarding.data });
  if (updated.count !== 1) throw new ApiError("Please sign in again.", HTTP_STATUS.UNAUTHORIZED);
  res.cookie(onboardingCookie, onboarding.token, { ...onboardingCookieOptions, expires: onboarding.data.onboardingExpiresAt });
  sendSuccess(res, "Sign-in successful.", undefined);
});

export default router;
