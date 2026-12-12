import type { Metadata } from "next";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { VerifyEmailForm } from "./verify-email-form";

export const metadata: Metadata = {
  title: "Verify your email | HRMS Cloud",
  description: "Enter the verification code sent to your business email.",
};

export const instant = false;

export default function VerifyEmailPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <VerifyEmailForm />
    </AccountLayout>
  );
}
