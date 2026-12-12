import type { Metadata } from "next";
import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";
import { RecoveryCodes } from "./recovery-codes";

export const metadata: Metadata = {
  title: "Save your recovery codes | HRMS Cloud",
  description: "Save the recovery codes for your authenticator setup.",
};

export const instant = false;

export default function RecoveryCodesPage() {
  return (
    <AccountLayout footer={<AccountFooter compact />}>
      <RecoveryCodes />
    </AccountLayout>
  );
}
