import type { Metadata } from "next";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = {
  title: "Sign in | HRMS Cloud",
  description: "Sign in to your My Attendance workspace.",
};

export default function SignInPage() {
  return <SignInForm />;
}
