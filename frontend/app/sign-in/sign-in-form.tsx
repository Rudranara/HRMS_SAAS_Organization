"use client";

import { browserSupportsWebAuthn, startAuthentication, WebAuthnAbortService, type PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { QuickAccountOptions } from "@/components/account-providers";
import { AccountCheckbox, EmailIcon, fieldClass, focusClass, inputClass, primaryActionClass, SignInDivider, textActionClass } from "@/components/account-ui";
import { passkeyFeedback, passkeyRequest } from "../passkey-request";
import { getSignInNext, overviewPath, resumeSignIn, signInVerificationPath } from "../sign-in-flow";
import { useGoogleAuth } from "../use-google-auth";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
const signInFieldClass = `${fieldClass} max-md:h-12 max-md:rounded-lg`;

export function SignInForm() {
  const router = useRouter();
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [status, setStatus] = useState("");
  const { startGoogleAuth, googlePending, callbackFeedback } = useGoogleAuth(setStatus, "sign-in");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; success: boolean } | null>(null);
  const requestInProgress = useRef(false);
  const passkeyRequestController = useRef<AbortController | null>(null);
  const passkeyDialogOpen = useRef(false);
  const [passkeyPending, setPasskeyPending] = useState(false);

  useEffect(() => () => {
    passkeyRequestController.current?.abort();
    if (passkeyDialogOpen.current) WebAuthnAbortService.cancelCeremony();
  }, []);

  async function signInWithPasskey(form: HTMLFormElement | null) {
    if (requestInProgress.current) return;
    setStatus("");
    setFeedback(null);
    if (!window.isSecureContext || !browserSupportsWebAuthn()) {
      setStatus("Passkeys are unavailable in this browser. You can sign in with your password.");
      return;
    }

    const controller = new AbortController();
    requestInProgress.current = true;
    passkeyRequestController.current = controller;
    setPasskeyPending(true);
    try {
      const { data } = await passkeyRequest<{ data: { ceremonyId: string; options: PublicKeyCredentialRequestOptionsJSON } }>(
        "/sign-in/passkey/options", controller.signal, {},
      );
      if (controller.signal.aborted) return;
      passkeyDialogOpen.current = true;
      const response = await startAuthentication({ optionsJSON: data.options });
      passkeyDialogOpen.current = false;
      if (controller.signal.aborted) return;
      const result = await passkeyRequest("/sign-in/passkey/verify", controller.signal, { ceremonyId: data.ceremonyId, response });
      if (controller.signal.aborted) return;
      const passwordInput = form?.querySelector<HTMLInputElement>("#sign-in-password");
      if (passwordInput) passwordInput.value = "";
      router.replace(resumeSignIn(getSignInNext(result)) ?? overviewPath);
    } catch (error) {
      if (controller.signal.aborted) return;
      const name = error instanceof Error ? error.name : "";
      const cause = error instanceof Error && error.cause instanceof Error ? error.cause.name : "";
      if (name === "NotAllowedError" || name === "AbortError" || cause === "NotAllowedError" || cause === "AbortError") {
        setStatus("Passkey sign-in was cancelled, timed out, or no passkey was available. Try again or use your password.");
      } else {
        setStatus(passkeyFeedback(error));
      }
    } finally {
      passkeyDialogOpen.current = false;
      passkeyRequestController.current = null;
      if (!controller.signal.aborted) {
        requestInProgress.current = false;
        setPasskeyPending(false);
      }
    }
  }

  async function submitSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestInProgress.current) return;

    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get("email") ?? "").trim();
    const password = String(fields.get("password") ?? "");
    requestInProgress.current = true;
    setPending(true);
    setStatus("");
    setFeedback(null);

    try {
      if (!apiUrl) throw new Error("API URL is missing");
      const destination = new URLSearchParams(window.location.search).get("continue");
      const response = await fetch(`${apiUrl}/sign-in`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, ...((destination === "authenticator" || destination === "onboarding" || destination === "passkey") && { continue: destination }) }),
        signal: AbortSignal.timeout(15_000),
      });

      const result: unknown = response.ok ? await response.json().catch(() => null) : null;
      console.log("Sign-in response:", { status: response.status, result });
      if (result && typeof result === "object" && "success" in result && result.success === true) {
        setPasswordVisible(false);
        const passwordInput = form.querySelector<HTMLInputElement>("#sign-in-password");
        if (passwordInput) passwordInput.value = "";

        const next = getSignInNext(result);
        if (next === "verify-authenticator") {
          router.replace(signInVerificationPath);
        } else {
          router.replace(resumeSignIn(next) ?? overviewPath);
        }
      } else {
        const message = response.status === 401 || response.status === 422
          ? "Email or password is incorrect."
          : response.status === 429
            ? "Too many sign-in attempts. Please try again later."
            : "Sign-in is temporarily unavailable. Please try again.";
        setFeedback({ message, success: false });
      }
    } catch {
      setFeedback({ message: "Couldn’t reach the sign-in service. Please try again.", success: false });
    } finally {
      requestInProgress.current = false;
      setPending(false);
    }
  }

  return (
    <div className="row-start-3 w-full max-w-[22rem] self-center justify-self-center max-md:min-w-0 max-md:max-w-[26rem] max-md:self-start md:row-start-2">
      <h1 id="account-heading" className="text-[1.5625rem] leading-[1.875rem] font-semibold tracking-normal max-md:text-[1.75rem] max-md:leading-tight max-md:tracking-tight">
        Sign in to your account
      </h1>
      <p className="mt-2 text-sm leading-5 text-[#5f5f5f] max-md:leading-6">
        Continue to your My Attendance workspace.
      </p>

      <form
        className="mt-6"
        method="post"
        onSubmit={submitSignIn}
      >
        <div className="space-y-2 max-md:space-y-3">
          <div className={signInFieldClass}>
            <label htmlFor="sign-in-email" className="sr-only">Work email</label>
            <EmailIcon />
            <input id="sign-in-email" name="email" type="email" autoComplete="username" placeholder="Enter your work email" maxLength={254} required readOnly={pending} onChange={() => setFeedback(null)} className={inputClass} />
          </div>

          <div className={`${signInFieldClass} pr-0`}>
            <label htmlFor="sign-in-password" className="sr-only">Password</label>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0">
              <rect x="4" y="10" width="16" height="11" rx="2" />
              <path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2" />
            </svg>
            <input id="sign-in-password" name="password" type={passwordVisible ? "text" : "password"} autoComplete="current-password" placeholder="Enter your password" maxLength={128} required readOnly={pending} onChange={() => setFeedback(null)} className={`${inputClass} [&::-ms-reveal]:hidden`} />
            <button
              type="button"
              aria-label={passwordVisible ? "Hide password" : "Show password"}
              aria-controls="sign-in-password"
              onClick={() => setPasswordVisible((visible) => !visible)}
              className="grid h-full w-11 shrink-0 cursor-pointer touch-manipulation place-items-center rounded-r-md text-[#575757] hover:text-black focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#007861] max-md:w-12"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none size-4">
                <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
                {passwordVisible && <path d="m3 3 18 18" />}
              </svg>
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[0.8125rem] leading-5 max-md:mt-1">
          <label className="flex cursor-pointer items-center gap-2.5 max-md:min-h-11">
            <AccountCheckbox defaultChecked />
            Keep me signed in
          </label>
          <Link href="/forgot-password" className={`${textActionClass} font-bold underline underline-offset-2 max-md:inline-flex max-md:min-h-11 max-md:items-center`}>
            Forgot password?
          </Link>
        </div>

        <button type="submit" disabled={pending || passkeyPending} className={`mt-4 ${primaryActionClass} disabled:cursor-not-allowed disabled:opacity-60 max-md:mt-2 max-md:h-12 max-md:rounded-lg max-md:font-semibold`}>
          {pending ? "Signing in…" : "Sign in"}
        </button>
        <p role="status" className={`text-center text-xs leading-5 not-empty:mt-2 ${feedback?.success ? "text-[#006b56]" : "text-[#9e2a29]"}`}>
          {feedback?.message}
        </p>
        <button type="button" disabled={pending || passkeyPending} onClick={(event) => void signInWithPasskey(event.currentTarget.form)} className={`mt-1.5 flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-[#dedede] bg-[#f5f5f5] text-sm font-medium hover:bg-[#eee] disabled:cursor-not-allowed disabled:opacity-60 ${focusClass} max-md:mt-2 max-md:h-12 max-md:rounded-lg max-md:bg-transparent`}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="size-5">
            <path d="M2.5 10a9.7 9.7 0 0 1 18.2-2.7m.8 3.2c.4 2 .3 4.1 0 6.3M3.2 13.7c0 1.3-.2 2.6-.5 3.7m3.9-6.3a5.6 5.6 0 0 1 11.1 1c0 3-.2 5.6-1.1 8.1M6.4 14c-.1 2.1-.5 4.2-1.2 6.2m4-5.6c0-1.4.2-2.3.7-3a2.4 2.4 0 0 1 4.4 1.4c0 3.2-.5 6.2-1.5 9m-4.3-1.2c.6-1.3.8-2.8.8-3.9m2.8-3.5v2.8" />
          </svg>
          {passkeyPending ? "Signing in with a passkey…" : "Sign in with a passkey"}
        </button>
      </form>

      <p className="mt-5 text-center text-xs leading-5 text-[#5f5f5f]">
        Don’t have an account?{" "}
        <Link href="/sign-up" className={`font-bold ${textActionClass}`}>Sign up</Link>
      </p>

      <SignInDivider className="mt-5" />

      <div className="contents max-md:[&_[role=group]>*]:h-12 max-md:[&_[role=group]>*]:rounded-lg">
        <QuickAccountOptions onStatus={setStatus} onGoogleAuth={startGoogleAuth} googlePending={googlePending} />
      </div>

      <p className="mt-3 text-center text-xs leading-5 max-md:mt-1">
        <button type="button" onClick={() => setStatus("Check that you’re using the email and password you used to create your account.")} className={`font-bold ${textActionClass} max-md:min-h-11`}>Trouble signing in?</button>
      </p>
      <p role="status" className="text-center text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">{status || callbackFeedback}</p>
    </div>
  );
}
