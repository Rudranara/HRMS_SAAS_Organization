import Link from "next/link";
import { focusClass } from "@/components/account-ui";

export function BackToSignIn() {
  return (
    <Link
      href="/sign-in"
      className={`row-start-2 mb-8 inline-flex min-h-9 items-center gap-1.5 self-start justify-self-start rounded-full border border-[#ededed] bg-[#f8f8f8] px-3 text-xs font-bold text-[#565656] hover:bg-[#eee] md:row-start-1 md:mb-6 md:min-h-7 ${focusClass}`}
    >
      <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="m12 5-7 7 7 7M5 12h14" />
      </svg>
      Back to sign in
    </Link>
  );
}
