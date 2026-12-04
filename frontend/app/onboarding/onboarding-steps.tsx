"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { focusClass } from "@/components/account-ui";
import { postAccountRequest } from "../sign-up/email-verification";
import { BusinessProfileForm } from "./business-profile-form";
import { OrganizationDetailsForm } from "./organization-details-form";
import { RegionalSettingsForm } from "./regional-settings-form";
import { onboardingDraftKeys, onboardingResumeKey } from "./onboarding-draft";
import { ProvisioningResult, type ProvisioningState } from "./provisioning-result";

const steps = {
  1: { title: "Tell us about your organization", description: "A few details will help us set up your workspace around the way you operate.", width: "max-w-64" },
  2: { title: "Help us understand your business", description: "We'll personalize your workspace with settings and tools relevant to your industry and team size.", width: "max-w-xs" },
  3: { title: "Set your regional preferences", description: "We'll use these settings to tailor dates, working hours and currency across your workspace.", width: "" },
};

export function OnboardingSteps() {
  const [step, setStep] = useState<keyof typeof steps>(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const submitting = useRef(false);
  const [provisioning, setProvisioning] = useState<ProvisioningState | null>(null);

  useEffect(() => {
    if (previousStep.current !== step) heading.current?.focus();
    previousStep.current = step;
  }, [step]);

  const { title, description, width } = steps[step];

  const createWorkspace = useCallback(async () => {
    if (submitting.current) return;
    submitting.current = true;
    setProvisioning({ status: "loading" });
    try {
      const organization = JSON.parse(sessionStorage.getItem(onboardingDraftKeys.organization) ?? "null");
      const business = JSON.parse(sessionStorage.getItem(onboardingDraftKeys.business) ?? "null");
      const regional = JSON.parse(sessionStorage.getItem(onboardingDraftKeys.regional) ?? "null");
      if (!organization?.name || !business?.industry || !regional?.country) {
        setProvisioning({ status: "failed", action: "review" });
        return;
      }

      const response = await postAccountRequest("/onboarding/workspace", {
        name: organization.name,
        website: organization.website ? `https://${organization.website}` : undefined,
        industry: business.industry, teamSize: business.teamSize,
        country: regional.country, timeZone: regional.timeZone, currency: regional.currency,
      });
      if (response.status === 401) {
        setProvisioning({ status: "sign-in-required" });
        return;
      }
      if (!response.ok) {
        setProvisioning({ status: "failed", action: response.status === 422 ? "review" : "retry" });
        return;
      }
      const { success, data } = await response.json();
      if (success !== true || typeof data?.id !== "string" || typeof data?.name !== "string") throw new Error("Missing workspace");
      setProvisioning({ status: "success" });
    } catch {
      setProvisioning({ status: "failed", action: "retry" });
    } finally {
      submitting.current = false;
    }
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("resume") !== "workspace") return;

    const timer = window.setTimeout(() => {
      try {
        if (sessionStorage.getItem(onboardingResumeKey) !== "ready") return;
        sessionStorage.removeItem(onboardingResumeKey);
      } catch {
        return;
      }
      void createWorkspace();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [createWorkspace]);

  if (provisioning) {
    return <ProvisioningResult state={provisioning} onRetry={() => void createWorkspace()} onReview={() => setProvisioning(null)} />;
  }

  return (
    <>
      {step > 1 && (
        <button type="button" onClick={() => setStep(step === 3 ? 2 : 1)}
          className={`row-start-2 mb-8 inline-flex min-h-9 cursor-pointer items-center gap-1.5 self-start justify-self-start rounded-full border border-[#ededed] bg-[#f8f8f8] px-3 text-xs font-bold text-[#565656] hover:bg-[#eee] md:row-start-1 md:mb-6 md:min-h-7 ${focusClass}`}>
          <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m12 5-7 7 7 7M5 12h14" />
          </svg>
          Back
        </button>
      )}

      <div className="row-start-3 w-full max-w-[22rem] self-center justify-self-center md:row-start-2">
        <div aria-hidden="true" className="grid w-40 grid-cols-3 gap-1">
          {[1, 2, 3].map((segment) => <span key={segment} className={`h-1 rounded-full ${segment <= step ? "bg-[#007f66]" : "bg-[#eee]"}`} />)}
        </div>
        <p className="mt-4 text-[0.8125rem] leading-5 text-[#565656]">Step {step} of 3</p>

        <h1 id="account-heading" ref={heading} tabIndex={-1}
          className={`mt-6 text-[1.5625rem] leading-8 font-semibold tracking-normal outline-none ${width}`}>
          {title}
        </h1>
        <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
          {description}
        </p>
        <div hidden={step !== 1}>
          <OrganizationDetailsForm onContinue={() => setStep(2)} />
        </div>
        <div hidden={step !== 2}>
          <BusinessProfileForm onContinue={() => setStep(3)} />
        </div>
        <div hidden={step !== 3}>
          <RegionalSettingsForm onContinue={() => void createWorkspace()} />
        </div>
      </div>
    </>
  );
}
