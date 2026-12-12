import type { Metadata } from "next";
import Link from "next/link";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { focusClass, textActionClass } from "@/components/account-ui";
import { CreatePasskeyButton } from "./create-passkey-button";

export const metadata: Metadata = {
  title: "Create a passkey | HRMS Cloud",
  description: "Set up a passkey for your HRMS Cloud account.",
};

const benefits = [
  {
    title: "Stronger security",
    description: "Protect your account against phishing attacks.",
    icon: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="m9 12 2 2 4-4" /></>,
  },
  {
    title: "Verify your sign-in",
    description: "Verify your sign-in using your device’s built-in security.",
    icon: <path d="M2.5 10a9.7 9.7 0 0 1 18.2-2.7m.8 3.2c.4 2 .3 4.1 0 6.3M3.2 13.7c0 1.3-.2 2.4-.5 3.7m3.9-6.3a5.6 5.6 0 0 1 11.1 1c0 3-.2 5.9-1.1 8.6M6.4 14c-.1 2.1-.6 4.1-1.4 6m4.2-8a2.9 2.9 0 0 1 5.8 0c0 4-.6 7.5-1.5 10M12 12v2.7m-.4 3.1c-.2 1.5-.5 2.9-1 4.2" />,
  },
  {
    title: "Private by design",
    description: "Your biometric data is never shared with us.",
    icon: <><rect x="3" y="10" width="18" height="12" rx="2" /><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 5v2" /></>,
  },
];

export const instant = false;

export default function PasskeySetupPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <Link
        href="/onboarding/select-method"
        className={`row-start-2 mb-8 inline-flex min-h-9 items-center gap-1.5 self-start justify-self-start rounded-full border border-[#ededed] bg-[#f8f8f8] px-3 text-xs font-bold text-[#565656] hover:bg-[#eee] md:row-start-1 md:mb-6 md:min-h-7 ${focusClass}`}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-4">
          <path d="m12 5-7 7 7 7M5 12h14" />
        </svg>
        Back to setup
      </Link>

      <div className="row-start-3 w-full min-w-0 max-w-[22rem] self-center justify-self-center md:row-start-2">
        <h1 id="account-heading" className="text-[1.5625rem] leading-8 font-semibold tracking-normal">
          Create a passkey
        </h1>
        <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
          Use your fingerprint, face or device PIN to securely sign in to your account.
        </p>

        <ul className="mt-6 space-y-5 rounded-lg border border-[#ededed] p-3.5">
          {benefits.map(({ title, description, icon }) => (
            <li key={title} className="flex gap-2">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 size-4 shrink-0">
                {icon}
              </svg>
              <div>
                <p className="text-sm leading-5 font-medium">{title}</p>
                <p className="mt-1 text-xs leading-4 text-[#5f5f5f]">{description}</p>
              </div>
            </li>
          ))}
        </ul>

        <CreatePasskeyButton />
        <p className="mt-6 text-center text-xs leading-4 text-[#5f5f5f]">
          Prefer another method?{" "}
          <Link href="/onboarding/authenticator" className={`font-medium ${textActionClass}`}>Use an authenticator app</Link>
        </p>
      </div>
    </AccountLayout>
  );
}
