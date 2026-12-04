import { useSyncExternalStore } from "react";

export const onboardingDraftKeys = {
  organization: "hrms.onboarding.organization-details",
  business: "hrms.onboarding.business-profile",
  regional: "hrms.onboarding.regional-settings",
};
export const onboardingResumeKey = "hrms.onboarding.resume-workspace";
export const onboardingSignInPath = "/sign-in?continue=onboarding";
export const onboardingResumePath = "/onboarding?resume=workspace";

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
