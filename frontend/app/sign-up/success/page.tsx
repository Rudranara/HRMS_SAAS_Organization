import type { Metadata } from "next";
import Link from "next/link";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { primaryActionClass } from "@/components/account-ui";

export const metadata: Metadata = {
  title: "Welcome to HRMS Cloud",
  description: "Your HRMS Cloud account is ready.",
};

// The welcome screen waits for the browser’s verified signup session.
export const instant = false;

export default function SignupSuccessPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <div className="row-start-3 w-full max-w-[22rem] self-center justify-self-center text-center md:row-start-2">
        <h1 id="account-heading" className="text-[1.5625rem] leading-[1.875rem] font-semibold tracking-normal">
          Welcome to HRMS Cloud
        </h1>
        <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
          Your account is ready. Let&apos;s set up your organization and personalize your workspace.
        </p>
        <Link href="/onboarding" className={`mt-6 ${primaryActionClass}`}>Get started</Link>
      </div>
    </AccountLayout>
  );
}
