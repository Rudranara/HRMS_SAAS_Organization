import { argon2id, hash } from "argon2";
import { Router } from "express";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { prisma } from "../../database/prisma.js";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../utils/api-error.js";
import { passwordRequest } from "../../utils/password-request.js";
import {
  consumeRegistrationCredential,
  registrationCookie,
  registrationCookieOptions,
  requireRegistrationCredential,
} from "../email-verification/registration-credential.js";
import { issueSignupDetailsCredential, signupDetailsCookie } from "./signup-details-credential.js";
import { normalizeSignupEmail, requireAvailableSignupEmail } from "./signup-email.js";

const router = Router();

router.post("/", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.is("application/json")) {
    throw new ApiError("Submit the password as JSON.", HTTP_STATUS.BAD_REQUEST);
  }

  const { password } = passwordRequest.parse(req.body);
  const credential: unknown = req.cookies[registrationCookie];
  const verifiedEmail = await requireRegistrationCredential(prisma, credential);
  await requireAvailableSignupEmail(prisma, verifiedEmail);
  const passwordHash = await hash(password, { type: argon2id });
  const details = issueSignupDetailsCredential(new Date());
  const passwordData = { passwordHash, detailsTokenHash: details.hash, detailsTokenExpiresAt: details.expiresAt };

  try {
    await prisma.$transaction(async (tx) => {
      const email = normalizeSignupEmail(await consumeRegistrationCredential(tx, credential));
      await requireAvailableSignupEmail(tx, email);
      const existing = await tx.signupPassword.updateMany({
        where: { email, detailsCompletedAt: null },
        data: passwordData,
      });
      if (existing.count === 0) await tx.signupPassword.create({ data: { email, ...passwordData } });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      await requireAvailableSignupEmail(prisma, verifiedEmail);
      throw new ApiError("Signup is already in progress for this email address. Please try again.", HTTP_STATUS.CONFLICT,
        undefined, { code: "SIGNUP_IN_PROGRESS" });
    }
    throw error;
  }

  res.clearCookie(registrationCookie, registrationCookieOptions);
  res.cookie(signupDetailsCookie, details.token, { ...registrationCookieOptions, expires: details.expiresAt });
  res.status(HTTP_STATUS.NO_CONTENT).end();
});

export default router;
