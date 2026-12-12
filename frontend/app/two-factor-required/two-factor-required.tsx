"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { primaryActionClass, textActionClass } from "@/components/account-ui";
import { loadAccountSession, signOutAccount } from "../account-session";
import { overviewPath, twoFactorRequiredPath } from "../sign-in-flow";

export function TwoFactorRequired() {
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "required" | "unavailable">("loading");
  const [attempt, setAttempt] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function checkSession() {
      try {
        const session = await loadAccountSession(controller.signal);
        if (controller.signal.aborted) return;
        if (session.redirect === twoFactorRequiredPath) {
          setStatus("required");
        } else {
          router.replace(session.redirect ?? overviewPath);
        }
      } catch {
        if (!controller.signal.aborted) setStatus("unavailable");
      }
    }
    void checkSession();
    return () => controller.abort();
  }, [attempt, router]);

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      await signOutAccount();
      router.replace("/sign-in");
    } catch {
      setSignOutError("Couldn’t sign out. Please try again.");
      setSigningOut(false);
    }
  }

  return (
    <div className="row-start-3 w-full min-w-0 max-w-[22rem] self-center justify-self-center text-center md:row-start-2">
      <span aria-hidden="true" className="mx-auto grid size-16 place-items-center rounded-full bg-[#d7fae5] text-[#00b548]">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-6">
          <circle cx="12" cy="12" r="10" />
          <path d="m8.5 12 2.25 2.25 4.75-4.75" />
        </svg>
      </span>
      <h1 id="account-heading" className="mt-6 text-[1.5625rem] leading-8 font-semibold tracking-normal">Secure your account</h1>
      {status === "required" ? (
        <>
          <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
            Set up an authenticator app to protect your account and keep your workspace secure.
          </p>

          <div className="mt-6 flex gap-2 rounded-lg bg-[#f7f7f7] p-3 text-left">
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="mt-0.5 size-4 shrink-0 text-[#656565]">
              <circle cx="8" cy="8" r="6.5" />
              <path d="M8 4.5v4m0 2.75v.1" />
            </svg>
            <div>
              <p className="text-[0.8125rem] leading-5 font-medium">Two-factor authentication is required</p>
              <p className="mt-1 text-xs leading-4 text-[#656565]">You must complete the setup before you can access your workspace.</p>
            </div>
          </div>

          <Link href="/onboarding/select-method" className={`mt-6 ${primaryActionClass}`}>
            Set up two-factor authentication
          </Link>
          <p className="mt-6 text-xs leading-4 text-[#656565]">
            Not ready to set up 2FA?{" "}
            <button type="button" onClick={() => void signOut()} disabled={signingOut} className={`${textActionClass} font-medium disabled:opacity-60`}>
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </p>
          {signOutError && <p role="alert" className="mt-2 text-xs text-[#9e2a29]">{signOutError}</p>}
        </>
      ) : (
        <>
          <p role="status" className="mt-2 text-sm leading-5 text-[#5f5f5f]">
            {status === "loading" ? "Checking your setup…" : "We couldn’t check your security setup."}
          </p>
          {status === "unavailable" && (
            <button type="button" className={`mt-6 ${primaryActionClass}`} onClick={() => { setStatus("loading"); setAttempt(attempt + 1); }}>
              Try again
            </button>
          )}
        </>
      )}
    </div>
  );
}
