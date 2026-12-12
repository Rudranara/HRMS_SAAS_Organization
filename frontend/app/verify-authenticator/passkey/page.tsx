import type { Metadata } from "next";
import Link from "next/link";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { focusClass, textActionClass } from "@/components/account-ui";
import { PasskeyButton } from "./passkey-button";

export const metadata: Metadata = {
  title: "Verify with a passkey | HRMS Cloud",
  description: "Verify your identity with a passkey.",
};

export const instant = false;

export default function PasskeyVerificationPage() {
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

      <div className="row-start-3 w-full min-w-0 max-w-[22rem] self-center justify-self-center md:row-start-2">
        <h1 id="account-heading" className="text-[1.5625rem] leading-8 font-semibold tracking-normal">
          Verify with a passkey
        </h1>
        <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
          Use your fingerprint, face recognition or device PIN to verify your identity.
        </p>
        <PasskeyButton />
        <p className="mt-6 text-center text-xs leading-4 text-[#5f5f5f]">
          Having trouble with your passkey?{" "}
          <Link href="/verify-authenticator/methods" className={`font-medium ${textActionClass}`}>Use another method</Link>
        </p>
      </div>
    </AccountLayout>
  );
}
