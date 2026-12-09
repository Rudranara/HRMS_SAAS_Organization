import type { Metadata } from "next";
import Link from "next/link";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { primaryActionClass } from "@/components/account-ui";

export const metadata: Metadata = {
  title: "Two-factor authentication enabled | HRMS Cloud",
  description: "Finish your two-factor authentication setup.",
};

export default function OnboardingSuccessPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <div className="row-start-3 w-full min-w-0 max-w-[22rem] self-center justify-self-center md:row-start-2">
        <h1 id="account-heading" className="text-[1.5625rem] leading-8 font-semibold tracking-normal">
          Two-factor authentication enabled
        </h1>
        <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
          Your account is now protected with an additional layer of security.
        </p>
        <p className="mt-6 flex gap-2 text-xs leading-4 text-[#5f5f5f]">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-[#a43500]">
            <path d="M10.3 4.9a2 2 0 0 1 3.4 0l7.9 13.2a2 2 0 0 1-1.7 3H4.1a2 2 0 0 1-1.7-3zM12 9v4m0 3h.01" />
          </svg>
          These codes are shown only once. Keep them private and store them securely.
        </p>
        <p className="mt-6 flex items-center gap-2.5 text-sm leading-5">
          <span className="grid size-4 shrink-0 place-items-center rounded-sm bg-[#008269] text-white">
            <svg aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-3">
              <path d="m2.5 6.3 2.1 2.1 4.9-5" />
            </svg>
          </span>
          I&apos;ve saved my recovery codes
        </p>
        <Link href="/sign-in" className={`mt-6 ${primaryActionClass}`}>
          Continue
        </Link>
      </div>
    </AccountLayout>
  );
}
