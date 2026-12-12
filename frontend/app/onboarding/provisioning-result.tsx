"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { primaryActionClass, textActionClass } from "@/components/account-ui";
import { onboardingSignInPath } from "./onboarding-draft";

const resultActionClass = `mx-auto max-w-[22rem] ${primaryActionClass}`;

export type ProvisioningState = { status: "loading" } | { status: "success" }
  | { status: "sign-in-required" } | { status: "failed"; action: "retry" | "review" };

export function ProvisioningResult({ state, onRetry, onReview }: {
  state: ProvisioningState;
  onRetry: () => void;
  onReview: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [supportMessage, setSupportMessage] = useState("");
  const { status } = state;
  useEffect(() => { heading.current?.focus(); }, [status]);

  async function contactSupport() {
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
      if (apiUrl) {
        const response = await fetch(`${apiUrl}/onboarding/support`, { signal: AbortSignal.timeout(5000) });
        const { data } = await response.json();
        if (response.ok && typeof data?.url === "string" && /^https?:\/\//i.test(data.url)) {
          window.location.assign(data.url);
          return;
        }
      }
    } catch {
      // The local support message remains available when the API cannot be reached.
    }
    setSupportMessage("Contact your organization’s HRMS administrator for help.");
  }

  if (status === "success") {
    return (
      <div className="row-start-3 w-full min-w-0 max-w-[46.5rem] self-center justify-self-center rounded-xl bg-white p-5 text-center md:row-start-2">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mx-auto size-7 text-[#007f66]">
          <circle cx="12" cy="12" r="10" />
          <path d="m7.5 12 3 3 6-6" />
        </svg>
        <h1 id="account-heading" ref={heading} tabIndex={-1} className="mt-5 text-xl leading-7 font-semibold tracking-normal outline-none">
          Your workspace is ready
        </h1>
        <p className="mt-4 text-sm leading-5 text-[#656565]">
          Your organization has been successfully created.<br />
          Complete your security setup to get started.
        </p>
        <Link href="/onboarding/select-method" className={`mt-4 ${resultActionClass} font-semibold`}>
          Continue
        </Link>
      </div>
    );
  }

  return (
    <div className="row-start-3 w-full max-w-[22rem] self-center justify-self-center text-center md:row-start-2" aria-busy={status === "loading"}>
      {status === "loading" ? (
        <span aria-hidden="true" className="mx-auto block size-12 rounded-full border-4 border-[#eee] border-t-[#007f66] motion-safe:animate-spin" />
      ) : (
        <span aria-hidden="true" className={`mx-auto grid size-16 place-items-center rounded-full ${status === "failed" ? "bg-[#fce1e1] text-[#ff3434]" : "bg-[#e2f4ec] text-[#007f66]"}`}>
          <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            {status === "sign-in-required" ? <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2" /></> : <>
              <circle cx="12" cy="12" r="10" />
              <path d="M12 8v4.5" />
              <circle cx="12" cy="16" r="0.8" fill="currentColor" stroke="none" />
            </>}
          </svg>
        </span>
      )}

      <h1 id="account-heading" ref={heading} tabIndex={-1} className="mx-auto mt-6 max-w-[18rem] text-[1.5625rem] leading-8 font-semibold tracking-normal outline-none">
        {status === "loading" ? "We're setting up your workspace"
          : status === "sign-in-required" ? "Your setup details are saved" : "We couldn't create your workspace"}
      </h1>
      <p className="mx-auto mt-2 max-w-[20rem] text-sm leading-5 text-[#5f5f5f]">
        {status === "loading" ? "We're getting everything ready for your organization. This may take a moment."
          : status === "sign-in-required" ? "Sign in to review your details and finish creating your workspace."
          : state.action === "review" ? <>Some workspace details need your attention.<br />Review them and try again.</>
          : <>Your setup details are saved in this browser.<br />Please try creating your workspace again.</>}
      </p>

      {status === "loading" && <p className="mt-6 text-xs leading-5 text-[#5f5f5f]">Please keep this page open.</p>}
      {status === "sign-in-required" && <Link href={onboardingSignInPath} className={`mt-6 ${primaryActionClass}`}>Sign in and continue</Link>}
      {status === "failed" && (
        <>
          <button type="button" onClick={state.action === "review" ? onReview : onRetry} className={`mt-6 ${resultActionClass}`}>
            {state.action === "review" ? "Review details" : "Try again"}
          </button>
          <p className="mt-5 text-xs leading-5 text-[#5f5f5f]">Still having trouble?{" "}
            <button type="button" onClick={() => void contactSupport()} className={textActionClass}>Contact support</button>
          </p>
          <p role="status" className="text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">{supportMessage}</p>
        </>
      )}
    </div>
  );
}
