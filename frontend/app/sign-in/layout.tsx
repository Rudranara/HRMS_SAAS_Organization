import { AccountLayout } from "@/components/account-layout";
import { AccountFooter } from "@/components/account-footer";

export default function SignInLayout({ children }: LayoutProps<"/sign-in">) {
  return <AccountLayout footer={<AccountFooter />}>{children}</AccountLayout>;
}
