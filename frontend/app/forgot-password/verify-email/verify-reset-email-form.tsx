"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { primaryActionClass, textActionClass } from "@/components/account-ui";
import { VerificationCodeInput, verificationCodeLength } from "@/components/verification-code-input";
import { emailVerificationError } from "../../sign-up/email-verification";
import { decodeResetChallenge, postResetRequest, readResetChallenge, subscribeToResetChallenge, writeResetChallenge } from "../reset-challenge";

const emptyServerSnapshot = () => null;

export function VerifyResetEmailForm() {
  const router = useRouter();
  const raw = useSyncExternalStore(subscribeToResetChallenge, readResetChallenge, emptyServerSnapshot);
  const challenge = decodeResetChallenge(raw);
  const resendAt = challenge?.resendAt ?? 0;
  const [now, setNow] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState<"verify" | "resend" | null>(null);
  const [verified, setVerified] = useState(false);
  const [closed, setClosed] = useState(false);
  const requestInProgress = useRef(false);
  const codeInput = useRef<HTMLInputElement>(null);
  const retrySeconds = now === null ? 0 : Math.max(0, Math.ceil((resendAt - now) / 1000));
  const resendCoolingDown = Boolean(resendAt && (now === null || retrySeconds));
  const canEnterCode = Boolean(challenge) && !verified && !closed;

  useEffect(() => {
    if (!resendAt) return;
    const timer = window.setInterval(() => {
      const currentTime = Date.now();
      setNow(currentTime);
      if (currentTime >= resendAt) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [resendAt]);

  async function submit(action: "verify" | "resend") {
    if (!challenge || !canEnterCode || requestInProgress.current
      || (action === "verify" && code.length !== verificationCodeLength) || (action === "resend" && resendCoolingDown)) return;

    requestInProgress.current = true;
    setPending(action);
    setStatus("");
    const fallback = action === "verify" ? "We couldn’t verify the code. Please try again." : "We couldn’t resend the code. Please try again.";
    function waitToResend(seconds: number) {
      if (!challenge) return;
      const currentTime = Date.now();
      setNow(currentTime);
      writeResetChallenge({ ...challenge, resendAt: currentTime + seconds * 1000 });
    }

    try {
      const response = await postResetRequest(`/${encodeURIComponent(challenge.id)}/${action}`, action === "verify" ? { code } : undefined);
      if (response.status !== 204) {
        const feedback = await emailVerificationError(response, fallback);
        setStatus(feedback.message);
        if (response.status === 410 || response.status === 404) setClosed(true);
        if (feedback.retryAfterSeconds) waitToResend(feedback.retryAfterSeconds);
        return;
      }

      setCode("");
      if (action === "verify") {
        setVerified(true);
        writeResetChallenge(null);
        router.replace("/forgot-password/new-password");
      } else {
        waitToResend(Number(response.headers.get("Retry-After")) || 30);
        setStatus("A new code was submitted for delivery to your email address.");
        codeInput.current?.focus();
      }
    } catch {
      setStatus(fallback);
    } finally {
      requestInProgress.current = false;
      setPending(null);
    }
  }

  return (
    <div className="row-start-3 w-full max-w-[22rem] self-center justify-self-center md:row-start-2">
      <h1 id="account-heading" className="text-[1.5625rem] leading-[1.875rem] font-semibold tracking-normal">
        {verified ? "Email verified" : "Verify your sign-in"}
      </h1>
      {verified ? (
        <p role="status" className="mt-2 text-sm leading-5 text-[#006b56]">Opening the new password page…</p>
      ) : (
        <>
          <p id="reset-verification-instructions" className="mt-2 text-sm leading-5 text-[#5f5f5f]">
            Enter the 6-digit verification code sent to your email address to reset your password.
          </p>
          {challenge && <p className="mt-2 text-sm font-medium break-all">{challenge.maskedEmail}</p>}

          <form className="mt-6" method="post" onSubmit={(event) => { event.preventDefault(); void submit("verify"); }}>
            <VerificationCodeInput id="reset-verification-code" code={code} onChange={setCode} describedBy="reset-verification-instructions"
              disabled={!canEnterCode} readOnly={Boolean(pending)} inputRef={codeInput} />

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 text-[0.8125rem] leading-5 text-[#5f5f5f]">
              <span>Didn&apos;t receive the code?</span>
              <button type="button" disabled={!canEnterCode || Boolean(pending) || resendCoolingDown} onClick={() => void submit("resend")}
                className={`${textActionClass} disabled:cursor-not-allowed disabled:text-[#737373] disabled:no-underline`}>
                {pending === "resend" ? "Sending…" : retrySeconds > 0
                  ? `Resend in ${Math.floor(retrySeconds / 60)}:${String(retrySeconds % 60).padStart(2, "0")}` : "Resend code"}
              </button>
            </div>
            <button type="submit" disabled={!canEnterCode || Boolean(pending) || code.length !== verificationCodeLength}
              className={`mt-4 ${primaryActionClass} disabled:cursor-not-allowed disabled:bg-[#e1e1e1] disabled:text-[#696969]`}>
              {pending === "verify" ? "Verifying…" : "Verify code"}
            </button>
          </form>
          <p className="mt-5 text-center text-xs leading-5 text-[#5f5f5f]">
            Entered the wrong email address?{" "}
            <Link href="/forgot-password" onClick={() => writeResetChallenge(null)} className={`font-medium ${textActionClass}`}>Change email address</Link>
          </p>
          <p role="status" className="text-center text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">
            {status || (raw === "" && "Enter your email address to request a reset code.")}
          </p>
        </>
      )}
    </div>
  );
}
