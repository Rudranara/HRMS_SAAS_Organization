import { createHmac } from "node:crypto";
import { env } from "../../config/env.js";

const key = Buffer.from(env.EMAIL_OTP_HASH_KEY, "hex");

export function verificationDigest(purpose: "otp" | "signup-credential" | "signup-personal-details" | "password-reset-otp" | "password-reset-credential" | "workspace-onboarding", value: string): string {
  return createHmac("sha256", key).update(`hrms:email-verification:v1:${purpose}\0`).update(value).digest("hex");
}
