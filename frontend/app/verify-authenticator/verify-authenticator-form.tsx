"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { primaryActionClass, textActionClass } from "@/components/account-ui";
import { VerificationCodeInput, verificationCodeLength } from "@/components/verification-code-input";
import { getSignInNext, resumeSignIn } from "../sign-in-flow";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
const unavailable = "Authenticator verification is temporarily unavailable. Please try again.";

export function VerifyAuthenticatorForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [state, setState] = useState<"checking" | "ready" | "expired" | "redirecting">("checking");
  const [pending, setPending] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [message, setMessage] = useState("");
  const [retrySeconds, setRetrySeconds] = useState(0);
  const [statusAttempt, setStatusAttempt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function checkChallenge() {
      try {
        if (!apiUrl) throw new Error(unavailable);
        const response = await fetch(`${apiUrl}/sign-in/totp`, {
          credentials: "include",
          cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          setState("expired");
          return;
        }
        if (!response.ok) throw new Error(unavailable);
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (result?.data?.passkeyOnly) {
          setState("redirecting");
          router.replace("/verify-authenticator/passkey");
          return;
        }
        setState("ready");
      } catch {
        if (!controller.signal.aborted) setMessage(unavailable);
      }
    }
    void checkChallenge();
    return () => {
      controller.abort();
      request.current?.abort();
    };
  }, [router, statusAttempt]);

  useEffect(() => {
    if (retrySeconds === 0) return;
    const timer = window.setTimeout(() => setRetrySeconds((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [retrySeconds]);

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!apiUrl || state !== "ready" || code.length !== verificationCodeLength || request.current || retrySeconds) return;

    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setInvalid(false);
    setMessage("");
    try {
      const response = await fetch(`${apiUrl}/sign-in/totp`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
      });
      const result = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (response.ok && result?.success === true) {
        let destination = "/dashboard";
        try {
          destination = resumeSignIn(getSignInNext(result)) ?? destination;
        } catch {
          // Continue to the dashboard if the browser cannot restore the onboarding draft.
        }
        router.replace(destination);
        setState("redirecting");
      } else if (response.status === 401) {
        setCode("");
        setState("expired");
      } else if (response.status === 422) {
        setCode("");
        setInvalid(true);
        setMessage("Enter the current, unused code from your authenticator app.");
        input.current?.focus();
      } else if (response.status === 429) {
        const seconds = Number(response.headers.get("Retry-After"));
        setRetrySeconds(Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 60);
        setMessage("Too many verification attempts. Please wait and try again.");
      } else {
        setMessage(unavailable);
      }
    } catch {
      if (!controller.signal.aborted) setMessage(unavailable);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <div className="row-start-3 w-full min-w-0 max-w-[22rem] self-center justify-self-center md:row-start-2">
      <h1 id="account-heading" className="text-[1.5625rem] leading-8 font-semibold tracking-normal">
        Two-factor authentication
      </h1>
      {state === "expired" ? (
        <>
          <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">This verification session has expired. Sign in again to continue.</p>
          <Link href="/sign-in" className={`mt-6 ${primaryActionClass}`}>Back to sign-in</Link>
        </>
      ) : (
        <>
          <p id="sign-in-code-help" className="mt-2 text-sm leading-5 text-[#5f5f5f]">
            Use the 6-digit code from your authenticator app to continue.
          </p>
          <form onSubmit={verify} className="mt-6">
            <VerificationCodeInput
              id="sign-in-authenticator-code"
              code={code}
              onChange={(value) => {
                setCode(value);
                if (invalid) {
                  setInvalid(false);
                  setMessage("");
                }
              }}
              inputRef={input}
              describedBy="sign-in-code-help sign-in-code-feedback"
              disabled={state !== "ready"}
              readOnly={pending}
              invalid={invalid}
            />
            <button
              type="submit"
              disabled={state !== "ready" || pending || Boolean(retrySeconds) || code.length !== verificationCodeLength}
              className={`mt-4 ${primaryActionClass} disabled:cursor-not-allowed disabled:bg-[#e1e1e1] disabled:text-[#696969]`}
            >
              {pending || state === "redirecting" ? "Verifying…" : "Verify and sign in"}
            </button>
          </form>
          <p id="sign-in-code-feedback" role="status" className="text-center text-xs leading-4 text-[#565656] not-empty:mt-3">
            {state === "checking" && !message ? "Checking your sign-in session…" : message}
          </p>
          {retrySeconds > 0 && <p className="mt-1 text-center text-xs text-[#565656]">Try again in {retrySeconds}s.</p>}
          {state === "checking" && message && (
            <button
              type="button"
              className={`mx-auto mt-3 block text-xs font-medium ${textActionClass}`}
              onClick={() => { setMessage(""); setStatusAttempt((attempt) => attempt + 1); }}
            >
              Try again
            </button>
          )}
          <p className="mt-6 text-center text-xs leading-4 text-[#5f5f5f]">
            Having trouble signing in?{" "}
            <Link href="/verify-authenticator/methods" className={`font-medium ${textActionClass}`}>Use another method</Link>
          </p>
        </>
      )}
    </div>
  );
}
