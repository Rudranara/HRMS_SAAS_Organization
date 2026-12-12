"use client";

import Link from "next/link";
import { useState } from "react";
import { moreSignInProviders } from "@/components/account-providers";
import { focusClass, primaryActionClass, SignInDivider } from "@/components/account-ui";
import { useGoogleAuth } from "../../use-google-auth";

export function SignupProviderOptions() {
  const [status, setStatus] = useState("");
  const { startGoogleAuth, googlePending, callbackFeedback } = useGoogleAuth(setStatus, "more-options");

  return (
    <>
      <div role="group" aria-label="Sign-up providers" className="mt-6 grid gap-2 @min-[26rem]:grid-cols-2">
        {moreSignInProviders.map(({ name, className, icon }) => {
          const isGoogle = name === "Google";
          return (
            <button
              key={name}
              type="button"
              disabled={isGoogle && googlePending}
              aria-busy={isGoogle && googlePending ? true : undefined}
              onClick={isGoogle ? startGoogleAuth : () => setStatus(`${name} signup is not available yet.`)}
              className={`flex min-h-11 cursor-pointer items-center justify-center gap-2.5 rounded-md px-2 py-2 text-sm hover:opacity-85 disabled:cursor-wait [&>svg]:shrink-0 ${className} ${focusClass}`}
            >
              {icon}
              <span>Sign up with {name}</span>
            </button>
          );
        })}
      </div>

      <SignInDivider className="mt-6" />

      <Link href="/sign-up" className={`mt-6 ${primaryActionClass}`}>
        Sign up with email
      </Link>

      <p role="status" className="text-center text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">{status || callbackFeedback}</p>
    </>
  );
}
