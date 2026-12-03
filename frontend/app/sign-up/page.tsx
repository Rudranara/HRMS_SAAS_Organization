import type { Metadata } from "next";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { SignUpForm } from "./sign-up-form";

export const metadata: Metadata = {
  title: "Create your account | HRMS Cloud",
  description: "Get started with your business email.",
};

export default function SignUpPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <SignUpForm />
    </AccountLayout>
  );
}
