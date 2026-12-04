"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore } from "react";
import { primaryActionClass, textActionClass } from "@/components/account-ui";
import { VerificationCodeInput, verificationCodeLength as codeLength } from "@/components/verification-code-input";
import {
  decodeStoredChallenge,
  emailVerificationError,
  postEmailVerification,
  readStoredChallenge,
  storeChallenge,
  subscribeToChallenge,
  useEmailRetryDelay,
  withDeliveryReference,
} from "../email-verification";

const emptyServerSnapshot = () => null;

export function VerifyEmailForm() {
  const router = useRouter();
  const raw = useSyncExternalStore(subscribeToChallenge, readStoredChallenge, emptyServerSnapshot);
  const challenge = decodeStoredChallenge(raw);
  const sandboxDelivery = challenge?.delivery === "sandbox";
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState<"verify" | "resend" | null>(null);
  const [verified, setVerified] = useState(false);
  const [closed, setClosed] = useState(false);
  const requestInProgress = useRef(false);
  const codeInput = useRef<HTMLInputElement>(null);
  const { retrySeconds, waitBeforeRetry } = useEmailRetryDelay();
  const canEnterCode = Boolean(challenge) && !verified && !closed;

  async function submit(action: "verify" | "resend") {
    if (!challenge || !canEnterCode || requestInProgress.current || (action === "verify" && code.length !== codeLength) || (action === "resend" && retrySeconds)) return;

    requestInProgress.current = true;
    setPending(action);
    setStatus("");
    const failure = action === "verify"
      ? "We couldn't verify the code. Please try again."
      : "We couldn't resend the code. Please try again.";

    try {
      const path = `/${encodeURIComponent(challenge.id)}/${action}`;
      const response = await postEmailVerification(path, action === "verify" ? { code } : undefined);
      if (response.status !== 204) {
        if (response.status === 410) setClosed(true);
        const feedback = await emailVerificationError(response, failure, { includeRequestId: false });
        setStatus(feedback.code === "EMAIL_CODE_INVALID"
          ? "That code doesn’t match. Enter the latest 6-digit code from your email."
          : feedback.message);
        if (feedback.retryAfterSeconds) waitBeforeRetry(feedback.retryAfterSeconds);
        return;
      }

      if (action === "verify") {
        setCode("");
        setVerified(true);
        storeChallenge(null);
        setStatus("Your email address has been verified.");
        router.replace("/sign-up/create-password");
      } else {
        setCode("");
        const updatedChallenge = withDeliveryReference(challenge, response);
        storeChallenge(updatedChallenge);
        setStatus(updatedChallenge.delivery === "sandbox" ? "Mailtrap Sandbox accepted the new email. Open your sandbox inbox for the code." : "A new code was submitted for delivery to your email address.");
        waitBeforeRetry(60);
        codeInput.current?.focus();
      }
    } catch {
      setStatus(failure);
    } finally {
      requestInProgress.current = false;
      setPending(null);
    }
  }

  return (
    <div className="row-start-3 w-full max-w-[22rem] self-center justify-self-center md:row-start-2">
      <h1 id="account-heading" className="text-[1.5625rem] leading-[1.875rem] font-semibold tracking-normal">
        {verified ? "Email verified" : "Verify your email"}
      </h1>
      {verified ? (
        <p role="status" className="mt-2 text-sm leading-5 text-[#006b56]">{status}</p>
      ) : (
        <>
          <p id="verification-instructions" className="mt-2 text-sm leading-5 text-[#5f5f5f]">
            {challenge ? (
              <>
                {sandboxDelivery ? (
                  <>
                    Get the 6-digit code from{" "}
                    <a href="https://mailtrap.io/sandboxes" target="_blank" rel="noreferrer" className={`${textActionClass} underline underline-offset-2`}>Mailtrap Sandbox</a>{" "}for
                  </>
                ) : "Enter the 6-digit verification code sent to"}
                <strong className="block font-medium break-all text-[#2d2e2e]">{challenge.email}</strong>
                {sandboxDelivery && challenge.requestId && <span className="block break-all text-xs">Delivery reference {challenge.requestId}</span>}
              </>
            ) : "Enter the 6-digit verification code sent to your business email."}
          </p>

          <form className="mt-6" method="post" onSubmit={(event) => {
            event.preventDefault();
            void submit("verify");
          }}>
            <VerificationCodeInput id="verification-code" describedBy="verification-instructions"
              inputRef={codeInput} disabled={!canEnterCode} readOnly={Boolean(pending)} code={code} onChange={setCode} />

            <button
              type="submit"
              disabled={!canEnterCode || Boolean(pending) || code.length !== codeLength}
              className={`mt-[1.375rem] ${primaryActionClass} disabled:cursor-not-allowed disabled:bg-[#e1e1e1] disabled:text-[#696969]`}
            >
              {pending === "verify" ? "Verifying…" : "Verify email"}
            </button>
          </form>

          {canEnterCode ? (
            <p className="mt-6 text-center text-xs leading-5 text-[#5f5f5f]">
              {sandboxDelivery ? "Can’t find the email in Mailtrap?" : "Didn’t receive the email?"}{" "}
              <button type="button" disabled={Boolean(pending) || Boolean(retrySeconds)} onClick={() => void submit("resend")} className={`font-bold ${textActionClass} underline underline-offset-2 disabled:cursor-not-allowed`}>
                {pending === "resend" ? "Sending…" : "Resend the code"}
              </button>
              {" "}or <Link href="/sign-in" className={`font-bold ${textActionClass} underline underline-offset-2`}>sign in</Link>{" "}
              if you already have an account with this email address.
            </p>
          ) : raw !== null && (
            <p className="mt-6 text-center text-xs leading-5 text-[#5f5f5f]">
              <Link href="/sign-up" className={`${textActionClass} underline underline-offset-2`}>Return to sign up</Link> to request a verification code.
            </p>
          )}

          <p role="status" className="text-center text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">{status}</p>
          {retrySeconds > 0 && <p className="text-center text-xs leading-5 text-[#5f5f5f]">You can resend in {retrySeconds}s.</p>}
        </>
      )}
    </div>
  );
}
