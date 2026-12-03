import type { Metadata } from "next";
import { BackToSignIn } from "./back-to-sign-in";
import { ResetEmailForm } from "./reset-email-form";

export const metadata: Metadata = {
  title: "Reset your password | HRMS Cloud",
  description: "Enter the email address for your HRMS Cloud account.",
};

export default function ForgotPasswordPage() {
  return (
    <>
      <BackToSignIn />
      <div className="row-start-3 w-full max-w-[22rem] self-center justify-self-center md:row-start-2">
        <h1 id="account-heading" className="text-[1.5625rem] leading-[1.875rem] font-semibold tracking-normal">
          Reset your password
        </h1>
        <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
          Enter your email address and we&apos;ll help you set a new one.
        </p>
        <ResetEmailForm />
      </div>
    </>
  );
}
