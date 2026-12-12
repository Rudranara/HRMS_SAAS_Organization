import type { Metadata } from "next";
import Link from "next/link";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { focusClass } from "@/components/account-ui";
import { SignupProviderOptions } from "./signup-provider-options";

export const metadata: Metadata = {
  title: "More sign-up options | HRMS Cloud",
  description: "Choose how to create your My Attendance account.",
};

export default function MoreSignupOptionsPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <Link
        href="/sign-up"
        className={`row-start-2 mb-8 inline-flex min-h-9 items-center gap-1.5 self-start justify-self-start rounded-full border border-[#ededed] bg-[#f8f8f8] px-3 text-xs font-bold text-[#565656] hover:bg-[#eee] md:row-start-1 md:mb-6 md:min-h-7 ${focusClass}`}
      >
        <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="m12 5-7 7 7 7M5 12h14" />
        </svg>
        Back to sign up
      </Link>

      <div className="@container row-start-3 w-full max-w-[27.8125rem] self-center justify-self-center md:row-start-2">
        <h1 id="account-heading" className="text-[1.5625rem] leading-[1.875rem] font-semibold tracking-normal">
          More sign-up options
        </h1>
        <SignupProviderOptions />
      </div>
    </AccountLayout>
  );
}
