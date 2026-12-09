import type { Metadata } from "next";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { VerifyAuthenticatorForm } from "./verify-authenticator-form";

export const metadata: Metadata = {
  title: "Two-factor authentication | HRMS Cloud",
  description: "Verify sign-in with your authenticator app.",
};

export default function VerifyAuthenticatorPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <VerifyAuthenticatorForm />
    </AccountLayout>
  );
}
