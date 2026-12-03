"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { AccountLegalButton } from "@/components/account-footer";
import { QuickAccountOptions } from "@/components/account-providers";
import {
  AccountCheckbox,
  EmailIcon,
  fieldClass,
  inputClass,
  primaryActionClass,
  SignInDivider,
  textActionClass,
} from "@/components/account-ui";
import { TurnstileWidget, type TurnstileWidgetHandle } from "./turnstile-widget";
import { emailVerificationError, parseChallenge, postEmailVerification, storeChallenge, useEmailRetryDelay, withDeliveryReference } from "./email-verification";

export function SignUpForm() {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [existingAccount, setExistingAccount] = useState(false);
  const [emailValid, setEmailValid] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const widget = useRef<TurnstileWidgetHandle>(null);
  const submissionInProgress = useRef(false);
  const { retrySeconds, waitBeforeRetry } = useEmailRetryDelay();
  const canContinue = emailValid && termsAccepted && Boolean(token) && !submitting && !retrySeconds;

  async function sendVerificationCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = emailInput.current?.value.trim();
    if (!email || !canContinue || !token || submissionInProgress.current || !event.currentTarget.checkValidity()) return;

    submissionInProgress.current = true;
    setSubmitting(true);
    setToken(null);
    setStatus("Sending your verification code…");

    let response: Response | undefined;
    try {
      response = await postEmailVerification("", { email, termsAccepted, token });
      if (response.status === 201) {
        const result = await response.json();
        const challenge = parseChallenge(result.data);
        if (!challenge) throw new Error("Missing email challenge");
        storeChallenge(withDeliveryReference(challenge, response));
        setStatus("");
        router.push("/sign-up/verify-email");
        return;
      }

      const fallback = response.status >= 500
        ? "The signup service couldn’t complete the request. Try again shortly."
        : "Check your email address and complete human verification again.";
      const failure = await emailVerificationError(response, fallback);
      if (response.status === 409 && failure.code === "EMAIL_ALREADY_EXISTS") {
        setExistingAccount(true);
        setStatus("");
      } else {
        setStatus(failure.message);
      }
      waitBeforeRetry(failure.retryAfterSeconds);
      widget.current?.reset();
    } catch (error) {
      const requestId = response?.headers.get("X-Request-ID");
      let message = "Couldn’t connect to the signup service. Check your connection and try again.";
      if (response?.status === 201) {
        message = "The mail server accepted your verification email, but this browser couldn’t open the next step. Your code may still arrive.";
      } else if (error instanceof DOMException && error.name === "TimeoutError") {
        message = "The signup service took too long to respond. Wait a minute before trying again.";
        waitBeforeRetry(60);
      }
      setStatus(requestId ? `${message} Request ID ${requestId}.` : message);
      widget.current?.reset();
    } finally {
      submissionInProgress.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="row-start-3 w-full max-w-[22rem] self-center justify-self-center md:row-start-2">
      <h1 id="account-heading" className="text-[1.5625rem] leading-[1.875rem] font-semibold tracking-normal">
        Create your account
      </h1>
      <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
        Enter your business email to get started.
      </p>

      <form className="mt-6" method="post" onSubmit={sendVerificationCode}>
        <div className={fieldClass}>
          <label htmlFor="business-email" className="sr-only">Business email</label>
          <EmailIcon />
          <input
            ref={emailInput}
            id="business-email"
            type="email"
            autoComplete="email"
            placeholder="Enter your work email"
            required
            readOnly={submitting}
            aria-invalid={existingAccount || undefined}
            aria-describedby={existingAccount ? "business-email-error" : undefined}
            onChange={(event) => {
              setEmailValid(event.currentTarget.validity.valid);
              setExistingAccount(false);
            }}
            className={inputClass}
          />
        </div>
        {existingAccount && (
          <p id="business-email-error" role="alert" className="mt-1 text-xs leading-5 text-[#9e2a29]">
            An account with this email address already exists.
          </p>
        )}

        <TurnstileWidget ref={widget} onTokenChange={setToken} />

        <div className="mt-4 flex items-start gap-2.5 text-xs leading-5 text-[#5f5f5f]">
          <div className="pt-0.5"><AccountCheckbox id="accept-terms" aria-labelledby="terms-consent" required onChange={(event) => setTermsAccepted(event.currentTarget.checked)} /></div>
          <p id="terms-consent">
            <label htmlFor="accept-terms" className="cursor-pointer">I agree to the</label>{" "}
            <AccountLegalButton document="Terms of Service" onStatus={setStatus} />
            <label htmlFor="accept-terms" className="cursor-pointer"> and acknowledge that I have read and understood the </label>
            <AccountLegalButton document="Privacy Policy" onStatus={setStatus} />.
          </p>
        </div>

        <label className="mt-3.5 flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-[#5f5f5f]">
          <span className="pt-0.5"><AccountCheckbox /></span>
          <span>I agree to receive product updates, newsletters, event invitations, and promotional offers from My Attendance via email. I can unsubscribe at any time.</span>
        </label>

        <button type="submit" disabled={!canContinue} className={`mt-6 ${primaryActionClass} disabled:cursor-not-allowed disabled:bg-[#e1e1e1] disabled:text-[#696969]`}>
          Continue
        </button>
      </form>

      <p className="mt-5 text-center text-xs leading-5 text-[#5f5f5f]">
        Already have an account?{" "}
        <Link href="/sign-in" className={`font-bold ${textActionClass}`}>Sign in</Link>
      </p>

      <SignInDivider className="mt-5" />
      <QuickAccountOptions action="Sign up" onStatus={setStatus} />

      <p className="mt-3 text-center text-xs leading-5">
        <button type="button" onClick={() => setStatus("Account setup help is not available yet.")} className={`font-bold ${textActionClass}`}>Need help getting started?</button>
      </p>
      <p role="status" className="text-center text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">{status}</p>
      {retrySeconds > 0 && <p className="text-center text-xs leading-5 text-[#5f5f5f]">Try again in {retrySeconds}s.</p>}
    </div>
  );
}
