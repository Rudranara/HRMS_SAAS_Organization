import type { Metadata } from "next";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { TwoFactorRequired } from "./two-factor-required";

export const metadata: Metadata = {
  title: "Two-factor authentication required | HRMS Cloud",
  description: "Set up two-factor authentication to access your HRMS Cloud workspace.",
};

export const instant = false;

export default function TwoFactorRequiredPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <TwoFactorRequired />
    </AccountLayout>
  );
}
