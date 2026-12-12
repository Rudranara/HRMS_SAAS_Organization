import type { Metadata } from "next";
import Link from "next/link";
import { primaryActionClass } from "@/components/account-ui";

export const metadata: Metadata = {
  title: "Password reset successful | HRMS Cloud",
  description: "Your password has been updated. Sign in with your new password to continue.",
};

export const instant = false;

export default function PasswordResetSuccessPage() {
  return (
    <div className="row-start-3 w-full max-w-[22rem] self-center justify-self-center md:row-start-2">
      <h1 id="account-heading" className="text-[1.5625rem] leading-[1.875rem] font-semibold tracking-normal">
        Password reset successful
      </h1>
      <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
        Your password has been updated. Sign in with your new password to continue.
      </p>
      <Link href="/sign-in" className={`mt-6 ${primaryActionClass}`}>Back to sign in</Link>
    </div>
  );
}
