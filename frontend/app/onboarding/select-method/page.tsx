import type { Metadata } from "next";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { AuthenticationMethods } from "./authentication-methods";

export const metadata: Metadata = {
  title: "Set up two-factor authentication | HRMS Cloud",
  description: "Choose a security method to set up for your HRMS Cloud account.",
};

export const instant = false;

export default function SelectMethodPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <div className="row-start-3 w-full min-w-0 max-w-[22rem] self-center justify-self-center md:row-start-2">
        <h1 id="account-heading" className="max-w-[15rem] text-[1.5625rem] leading-8 font-semibold tracking-normal">
          Set up two-factor authentication
        </h1>
        <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
          Add an extra layer of security to your account by setting up an authentication method.
        </p>

        <AuthenticationMethods />

        <div className="mt-6 flex items-start gap-2 rounded-lg bg-[#f7f7f7] p-3 text-xs leading-4 text-[#5f5f5f]">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-4 shrink-0">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 11v5m0-8v.1" />
          </svg>
          <p>An authenticator app is required for workspace access. A passkey is an optional sign-in method.</p>
        </div>
      </div>
    </AccountLayout>
  );
}
