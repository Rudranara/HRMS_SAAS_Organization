import type { Metadata } from "next";
import { AccountPasswordForm } from "@/components/account-password-form";
import { BackToSignIn } from "../back-to-sign-in";

export const metadata: Metadata = {
  title: "Create a new password | HRMS Cloud",
  description: "Create a new password for your verified HRMS Cloud account.",
};

export const instant = false;

export default function NewPasswordPage() {
  return (
    <>
      <BackToSignIn />
      <AccountPasswordForm mode="reset" />
    </>
  );
}
