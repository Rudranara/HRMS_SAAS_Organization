import { randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { verificationDigest } from "../email-verification/verification-crypto.js";

const onboardingSessionLifetimeMs = 2 * 60 * 60_000;

export const onboardingCookie = "hrms_workspace_onboarding";
export const onboardingCookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: "lax",
  path: `${env.API_PREFIX.replace(/\/+$/, "")}/onboarding`,
} as const;

export function onboardingDigest(token: string) {
  return verificationDigest("workspace-onboarding", token);
}

export function issueOnboardingCredential(onboardingSetupOnly = false) {
  const token = randomBytes(32).toString("base64url");
  return { token, data: {
    onboardingTokenHash: onboardingDigest(token),
    onboardingExpiresAt: new Date(Date.now() + onboardingSessionLifetimeMs),
    onboardingSetupOnly,
  } };
}
