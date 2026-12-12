import type { Metadata } from "next";
import { BackToSignIn } from "../back-to-sign-in";
import { VerifyResetEmailForm } from "./verify-reset-email-form";

export const metadata: Metadata = {
  title: "Verify your sign-in | HRMS Cloud",
  description: "Verify the code sent to your email address to reset your password.",
};

export const instant = false;

export default function VerifyResetEmailPage() {
  return (
    <>
      <BackToSignIn />
      <VerifyResetEmailForm />
    </>
  );
}
