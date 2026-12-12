"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { overviewPath } from "../../sign-in-flow";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { primaryActionClass, textActionClass } from "@/components/account-ui";
import { VerificationCodeInput, verificationCodeLength } from "@/components/verification-code-input";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
const unavailable = "Email verification is temporarily unavailable. Please try again.";

type EmailDelivery = { maskedEmail: string; delivery: "sending" | "sent" | "uncertain" | "failed"; resendAt: number; serverTime: number };

async function request(action: "send" | "verify", body: object, signal: AbortSignal) {
  if (!apiUrl) throw new Error(unavailable);
  const response = await fetch(`${apiUrl}/sign-in/totp/email/${action}`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(action === "send" ? 70_000 : 15_000)]),
  });
  return { response, result: await response.json().catch(() => null) };
}

function retryDeadline(response: Response, retryAfterSeconds: unknown) {
  const seconds = Number(response.headers.get("Retry-After") ?? retryAfterSeconds);
  return Date.now() + 1000 * (Number.isFinite(seconds) && seconds > 0 ? seconds : 60);
}

function remainingSeconds(deadline: number) {
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
}

export function EmailSignInForm() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<"sending" | "verifying" | "redirecting" | null>("sending");
  const [delivery, setDelivery] = useState<EmailDelivery>();
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [expired, setExpired] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [resendUntil, setResendUntil] = useState(0);
  const [verifyUntil, setVerifyUntil] = useState(0);
  const [now, setNow] = useState(0);

  const sendCode = useCallback(async (resend: boolean) => {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy("sending");
    setMessage("");
    try {
      const { response, result } = await request("send", { resend }, controller.signal);
      if (controller.signal.aborted) return;
      if (response.status === 401) {
        setExpired(true);
      } else if (response.status === 429) {
        setNow(Date.now());
        setResendUntil(retryDeadline(response, result?.retryAfterSeconds));
        setMessage("Too many email requests. Wait before requesting another code.");
      } else if (response.ok && result?.success === true && result.data) {
        const info = result.data as EmailDelivery;
        const currentTime = Date.now();
        setNow(currentTime);
        setDelivery(info);
        setResendUntil(currentTime + Math.max(0, info.resendAt - info.serverTime));
        if (resend) {
          setCode("");
          setInvalid(false);
        }
        if (info.delivery === "failed") setMessage("We couldn’t send the email. Try again when resend is available.");
        if (info.delivery === "uncertain") setMessage("Check your inbox. If the code doesn’t arrive, you can request another.");
      } else {
        setMessage(unavailable);
      }
    } catch {
      if (!controller.signal.aborted) setMessage(unavailable);
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void sendCode(false), 0);
    return () => {
      window.clearTimeout(timer);
      activeRequest.current?.abort();
    };
  }, [sendCode]);

  const resendSeconds = Math.max(0, Math.ceil((resendUntil - now) / 1000));
  const verifySeconds = Math.max(0, Math.ceil((verifyUntil - now) / 1000));
  const waiting = resendSeconds > 0 || verifySeconds > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const canEnterCode = Boolean(delivery && delivery.delivery !== "failed");

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEnterCode || busy || activeRequest.current || remainingSeconds(verifyUntil) || code.length !== verificationCodeLength) return;

    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy("verifying");
    setInvalid(false);
    setMessage("");
    let redirecting = false;
    try {
      const { response, result } = await request("verify", { code }, controller.signal);
      if (controller.signal.aborted) return;
      if (response.ok && result?.success === true) {
        router.replace(overviewPath);
        redirecting = true;
        setBusy("redirecting");
      } else if (response.status === 401) {
        setCode("");
        setExpired(true);
      } else if (response.status === 422) {
        setCode("");
        setInvalid(true);
        setMessage("Enter the most recent code sent to your email address.");
        input.current?.focus();
      } else if (response.status === 429) {
        setNow(Date.now());
        setVerifyUntil(retryDeadline(response, result?.retryAfterSeconds));
        setMessage("Too many verification attempts. Wait before trying again.");
      } else {
        setMessage(unavailable);
      }
    } catch {
      if (!controller.signal.aborted) setMessage(unavailable);
    } finally {
      activeRequest.current = null;
      if (!controller.signal.aborted && !redirecting) setBusy(null);
    }
  }

  const resendLabel = resendSeconds > 0
    ? `Resend in ${Math.floor(resendSeconds / 60)}:${String(resendSeconds % 60).padStart(2, "0")}`
    : "Resend code";

  return (
    <div className="row-start-3 w-full min-w-0 max-w-[22rem] self-center justify-self-center md:row-start-2">
      <h1 id="account-heading" className="text-[1.5625rem] leading-8 font-semibold tracking-normal">Verify your sign-in</h1>
      {expired ? (
        <>
          <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">This verification session has expired. Sign in again to continue.</p>
          <Link href="/sign-in" className={`mt-6 ${primaryActionClass}`}>Return to sign-in</Link>
        </>
      ) : (
        <>
          <p id="email-sign-in-help" className="mt-2 text-sm leading-5 text-[#5f5f5f]">
            Enter the 6-digit verification code sent to your email address.
          </p>
          {delivery && <p className="mt-2 text-sm font-medium break-words">{delivery.maskedEmail}</p>}
          <form onSubmit={verify} className="mt-6">
            <VerificationCodeInput
              id="sign-in-email-code"
              code={code}
              onChange={(value) => {
                setCode(value);
                if (invalid) { setInvalid(false); setMessage(""); }
              }}
              inputRef={input}
              describedBy="email-sign-in-help email-sign-in-feedback"
              disabled={!canEnterCode}
              readOnly={Boolean(busy)}
              invalid={invalid}
            />
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 text-sm text-[#5f5f5f]">
              <span>Didn&apos;t receive the code?</span>
              <button type="button" disabled={Boolean(busy) || resendSeconds > 0}
                onClick={() => void sendCode(true)}
                className={`${textActionClass} disabled:cursor-not-allowed disabled:text-[#737373] disabled:no-underline`}>
                {resendLabel}
              </button>
            </div>
            <button type="submit" disabled={Boolean(busy) || !canEnterCode || verifySeconds > 0 || code.length !== verificationCodeLength}
              className={`mt-4 ${primaryActionClass} disabled:cursor-not-allowed disabled:bg-[#e1e1e1] disabled:text-[#696969]`}>
              {busy === "verifying" || busy === "redirecting" ? "Verifying…" : "Verify and sign in"}
            </button>
          </form>
          <p id="email-sign-in-feedback" role="status" className="text-center text-xs leading-4 text-[#565656] not-empty:mt-3">
            {busy === "sending" ? "Sending your verification code…" : message}
          </p>
          <p className="mt-6 text-center text-xs leading-4 text-[#5f5f5f]">
            Having trouble signing in?{" "}
            <Link href="/verify-authenticator/methods" className={`font-medium ${textActionClass}`}>Use another method</Link>
          </p>
        </>
      )}
    </div>
  );
}
