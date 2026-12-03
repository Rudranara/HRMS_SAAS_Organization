import type { Metadata } from "next";
import Link from "next/link";
import { focusClass } from "@/components/account-ui";
import { ProviderOptions } from "./provider-options";

export const metadata: Metadata = {
  title: "More sign-in options | HRMS Cloud",
  description: "Choose your preferred way to sign in to My Attendance.",
};

export default function MoreOptionsPage() {
  return (
    <>
      <Link
        href="/sign-in"
        className={`row-start-2 mb-8 inline-flex min-h-9 items-center gap-1.5 self-start justify-self-start rounded-full border border-[#ededed] bg-[#f8f8f8] px-3 text-xs font-bold text-[#565656] hover:bg-[#eee] md:row-start-1 md:mb-6 md:min-h-7 ${focusClass}`}
      >
        <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="m12 5-7 7 7 7M5 12h14" />
        </svg>
        Back to sign in
      </Link>

      <div className="@container row-start-3 w-full max-w-[27.8125rem] self-center justify-self-center md:row-start-2">
        <h1 id="account-heading" className="text-[1.5625rem] leading-[1.875rem] font-semibold tracking-normal">
          More sign-in options
        </h1>
        <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
          Choose your preferred way to sign in.
        </p>
        <ProviderOptions />
      </div>
    </>
  );
}
