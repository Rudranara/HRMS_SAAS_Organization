import type { Metadata } from "next";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { AccountPasswordForm } from "@/components/account-password-form";

export const metadata: Metadata = {
  title: "Create your password | HRMS Cloud",
  description: "Set a password for your HRMS Cloud account.",
};

export const instant = false;

export default function CreatePasswordPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <AccountPasswordForm mode="signup" />
    </AccountLayout>
  );
}
