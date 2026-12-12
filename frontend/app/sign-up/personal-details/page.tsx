import type { Metadata } from "next";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { PersonalDetailsForm } from "./personal-details-form";

export const metadata: Metadata = {
  title: "Personal details | HRMS Cloud",
  description: "Enter your name and contact details to complete signup.",
};

export const instant = false;

export default function PersonalDetailsPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <PersonalDetailsForm />
    </AccountLayout>
  );
}
