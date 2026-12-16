import type { Response } from "express";
import { env } from "../../config/env.js";
import { onboardingCookieOptions } from "./onboarding-credential.js";

export const profileAccessCookie = "hrms_profile_access";
export const profileRefreshCookie = "hrms_profile_refresh";
const accessOptions = { ...onboardingCookieOptions, path: `${onboardingCookieOptions.path}/profile` };
const refreshOptions = { ...onboardingCookieOptions, path: env.API_PREFIX.replace(/\/+$/, "") || "/" };

export function setProfileTokenCookies(
  res: Response, tokens: { accessToken: string; refreshToken: string; expiresIn: number }, sessionExpiresAt: Date,
) {
  res.cookie(profileAccessCookie, tokens.accessToken, { ...accessOptions, maxAge: tokens.expiresIn * 1000 });
  res.cookie(profileRefreshCookie, tokens.refreshToken, { ...refreshOptions, expires: sessionExpiresAt });
}

export function clearProfileTokenCookies(res: Response) {
  res.clearCookie(profileAccessCookie, accessOptions);
  res.clearCookie(profileRefreshCookie, refreshOptions);
}
