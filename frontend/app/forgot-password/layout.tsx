import { AccountFooter } from "@/components/account-footer";
import { AccountLayout } from "@/components/account-layout";

export default function ForgotPasswordLayout({ children }: LayoutProps<"/forgot-password">) {
  return <AccountLayout footer={<AccountFooter compact />}>{children}</AccountLayout>;
}
