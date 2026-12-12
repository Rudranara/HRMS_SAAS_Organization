export const signInVerificationPath = "/verify-authenticator";
export const twoFactorRequiredPath = "/two-factor-required";
export const overviewPath = "/overview";

export function getSignInNext(result: unknown) {
  if (!result || typeof result !== "object" || !("data" in result)) return;
  const data = result.data;
  if (!data || typeof data !== "object" || !("next" in data)) return;
  return data.next;
}

export function resumeSignIn(next: unknown) {
  if (next === "passkey") return "/onboarding/passkey";
  if (next === "authenticator") return "/onboarding/authenticator";
  if (next === "onboarding") return "/onboarding";
  if (next === "two-factor-required") return twoFactorRequiredPath;
}
