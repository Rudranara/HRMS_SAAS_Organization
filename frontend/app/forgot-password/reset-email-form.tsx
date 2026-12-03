"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { EmailIcon, fieldClass, inputClass, primaryActionClass } from "@/components/account-ui";
import { emailVerificationError, useEmailRetryDelay } from "../sign-up/email-verification";
import { parseResetChallenge, postResetRequest, writeResetChallenge } from "./reset-challenge";

export function ResetEmailForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [missingEmail, setMissingEmail] = useState(false);
  const [status, setStatus] = useState("");
  const requestInProgress = useRef(false);
  const { retrySeconds, waitBeforeRetry } = useEmailRetryDelay();
  const minutes = Math.floor(retrySeconds / 60);
  const seconds = retrySeconds % 60;
  const retryTime = [minutes ? `${minutes} min` : "", seconds ? `${seconds} sec` : ""].filter(Boolean).join(" ");

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestInProgress.current || retrySeconds) return;
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    requestInProgress.current = true;
    setPending(true);
    setMissingEmail(false);
    setStatus("");

    try {
      const response = await postResetRequest("", { email });
      if (response.status === 201) {
        const { data } = await response.json();
        const challenge = parseResetChallenge({ ...data, resendAt: Date.now() + data?.resendAfterSeconds * 1000 });
        if (!challenge) throw new Error("Missing password reset challenge");
        writeResetChallenge(challenge);
        router.push("/forgot-password/verify-email");
        return;
      }

      const feedback = await emailVerificationError(response, "We couldn’t send the reset code. Please try again.", { includeRequestId: false });
      if (feedback.code === "RESET_EMAIL_NOT_FOUND") {
        setMissingEmail(true);
      } else if (response.status === 429 && feedback.retryAfterSeconds) {
        setStatus(feedback.code === "EMAIL_SEND_COOLDOWN"
          ? "A verification code was just requested."
          : "You’ve requested too many verification codes.");
      } else {
        setStatus(feedback.message);
      }
      if (feedback.retryAfterSeconds) waitBeforeRetry(feedback.retryAfterSeconds);
    } catch {
      setStatus("We couldn’t open email verification. Please try again.");
    } finally {
      requestInProgress.current = false;
      setPending(false);
    }
  }

  return (
    <form className="mt-6" method="post" onSubmit={submitEmail}>
      <div className={fieldClass}>
        <label htmlFor="reset-email" className="sr-only">Email address</label>
        <EmailIcon />
        <input
          id="reset-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="Enter your email address"
          maxLength={254}
          required
          readOnly={pending}
          aria-invalid={missingEmail || undefined}
          aria-describedby={missingEmail ? "reset-email-error" : undefined}
          onChange={() => { setMissingEmail(false); setStatus(""); }}
          className={inputClass}
        />
      </div>
      {missingEmail && <p id="reset-email-error" role="alert" className="mt-1 text-xs leading-5 text-[#9e2a29]">This email address does not exist.</p>}
      <button type="submit" disabled={pending || !!retrySeconds} className={`mt-3.5 ${primaryActionClass} disabled:cursor-not-allowed disabled:opacity-60`}>
        {pending ? "Sending…" : "Send verification code"}
      </button>
      <p role="status" className="text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">{status}</p>
      {retrySeconds > 0 && <p className="text-xs leading-5 text-[#5f5f5f]">You can request another code in {retryTime}.</p>}
    </form>
  );
}
