import type { Metadata } from "next";
import Link from "next/link";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { focusClass } from "@/components/account-ui";
import { EmailSignInForm } from "./email-sign-in-form";

export const metadata: Metadata = {
  title: "Verify your sign-in | HRMS Cloud",
  description: "Verify sign-in with a code sent to your email address.",
};

export const instant = false;

export default function EmailVerificationPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <Link
        href="/sign-in"
        className={`row-start-2 mb-8 inline-flex min-h-9 items-center gap-1.5 self-start justify-self-start rounded-full border border-[#ededed] bg-[#f8f8f8] px-3 text-xs font-bold text-[#565656] hover:bg-[#eee] md:row-start-1 md:mb-6 md:min-h-7 ${focusClass}`}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-4">
          <path d="m12 5-7 7 7 7M5 12h14" />
        </svg>
        Back to sign in
      </Link>
      <EmailSignInForm />
    </AccountLayout>
  );
}
