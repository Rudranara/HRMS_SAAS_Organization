"use client";

import Link from "next/link";
import { useState } from "react";
import { moreSignInProviders } from "@/components/account-providers";
import { focusClass, primaryActionClass, SignInDivider, textActionClass } from "@/components/account-ui";
import { useGoogleAuth } from "../../use-google-auth";

export function ProviderOptions() {
  const [status, setStatus] = useState("");
  const { startGoogleAuth, googlePending, callbackFeedback } = useGoogleAuth(setStatus, "sign-in-more-options");

  return (
    <>
      <div role="group" aria-label="Sign-in providers" className="mt-6 grid gap-2 @min-[26rem]:grid-cols-2">
        {moreSignInProviders.map(({ name, className, icon }) => (
          <button
            key={name}
            type="button"
            disabled={name === "Google" && googlePending}
            aria-busy={name === "Google" && googlePending ? true : undefined}
            onClick={name === "Google" ? startGoogleAuth : () => setStatus(`${name} sign-in is not available yet.`)}
            className={`flex min-h-11 cursor-pointer items-center justify-center gap-2.5 rounded-md px-2 py-2 text-sm hover:opacity-85 [&>svg]:shrink-0 ${className} ${focusClass}`}
          >
            {icon}
            <span>Continue with {name}</span>
          </button>
        ))}
      </div>

      <SignInDivider className="mt-6" />

      <Link href="/sign-in" className={`mt-6 ${primaryActionClass}`}>
        Sign in with email
      </Link>

      <p className="mt-5 text-center text-xs leading-5">
        <button type="button" onClick={() => setStatus("Sign-in help is not available yet.")} className={`font-bold ${textActionClass}`}>
          Trouble signing in?
        </button>
      </p>
      <p role="status" className="text-center text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">{status || callbackFeedback}</p>
    </>
  );
}
