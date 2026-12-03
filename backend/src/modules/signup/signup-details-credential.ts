import { randomBytes } from "node:crypto";
import { verificationDigest } from "../email-verification/verification-crypto.js";

export const signupDetailsCookie = "hrms_signup_details";

export function signupDetailsDigest(token: string): string {
  return verificationDigest("signup-personal-details", token);
}

export function issueSignupDetailsCredential(now: Date) {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: signupDetailsDigest(token), expiresAt: new Date(now.getTime() + 10 * 60_000) };
}
