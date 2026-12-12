import { HTTP_STATUS } from "../../constants/http-status.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../utils/api-error.js";

export function normalizeSignupEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function requireAvailableSignupEmail(db: Prisma.TransactionClient, email: string): Promise<void> {
  const account = await db.signupPassword.findUnique({
    where: { email: normalizeSignupEmail(email) },
    select: { detailsCompletedAt: true, googleSubject: true },
  });
  if (account?.detailsCompletedAt || account?.googleSubject) {
    throw new ApiError("An account with this email address already exists. Please sign in.", HTTP_STATUS.CONFLICT,
      undefined, { code: "EMAIL_ALREADY_EXISTS" });
  }
}
