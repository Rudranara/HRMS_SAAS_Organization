import type { Metadata } from "next";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { OnboardingSteps } from "./onboarding-steps";

export const metadata: Metadata = {
  title: "Organization details | HRMS Cloud",
  description: "Enter your organization details to set up your HRMS Cloud workspace.",
};

// Organization setup waits for the current account session to be checked.
export const instant = false;

export default function OnboardingPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <OnboardingSteps />
    </AccountLayout>
  );
}
