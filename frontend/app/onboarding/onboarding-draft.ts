import { useSyncExternalStore } from "react";

export const onboardingDraftKeys = {
  organization: "hrms.onboarding.organization-details",
  business: "hrms.onboarding.business-profile",
  regional: "hrms.onboarding.regional-settings",
};
export const onboardingSignInPath = "/sign-in?continue=onboarding";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export function useOnboardingDraft(key: string) {
  return useSyncExternalStore(subscribe, () => {
    try {
      return window.sessionStorage.getItem(key) ?? "";
    } catch {
      return "";
    }
  }, () => "");
}
