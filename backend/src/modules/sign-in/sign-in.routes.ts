import { verify } from "argon2";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { prisma } from "../../database/prisma.js";
import { ApiError } from "../../utils/api-error.js";
import { sendSuccess } from "../../utils/api-response.js";
import { normalizeSignupEmail } from "../signup/signup-email.js";

const router = Router();
const credentials = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
  password: z.string().min(1).max(128),
});
// A hash of random data makes missing and incomplete accounts run the same verification step.
const dummyHash = "$argon2id$v=19$m=65536,t=3,p=4$C1hPhdSJOmfj2I2rqsG3OA$ZD6vLsTqgsDn1IutxoQod6DX55uIUPfjb9H6Yz1TBlo";

const signInLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: () => {
    throw new ApiError("Too many sign-in attempts. Please try again later.", HTTP_STATUS.TOO_MANY_REQUESTS,
      undefined, { code: "SIGN_IN_RATE_LIMIT" });
  },
});

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.post("/", signInLimiter, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const account = await prisma.signupPassword.findUnique({
    where: { email: normalizeSignupEmail(email), detailsCompletedAt: { not: null } },
    select: { passwordHash: true },
  });

  const matches = await verify(account?.passwordHash ?? dummyHash, password);
  if (!account || !matches) {
    throw new ApiError("Email or password is incorrect.", HTTP_STATUS.UNAUTHORIZED,
      undefined, { code: "SIGN_IN_INVALID_CREDENTIALS" });
  }

  sendSuccess(res, "Sign-in successful.", undefined);
});

export default router;
