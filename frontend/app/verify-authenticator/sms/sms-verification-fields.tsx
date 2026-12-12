"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { primaryActionClass, textActionClass } from "@/components/account-ui";
import { VerificationCodeInput, verificationCodeLength } from "@/components/verification-code-input";
import { getSignInNext, overviewPath, resumeSignIn } from "../../sign-in-flow";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
const unavailable = "SMS verification is temporarily unavailable. Use another method to sign in.";

type SmsStatus = {
  maskedPhone: string | null;
  enabled: boolean;
  delivery: "idle" | "sending" | "submitted" | "uncertain" | "failed";
  resendAfterSeconds: number;
  canVerify: boolean;
  canResend: boolean;
};

async function request(path: "" | "/send" | "/verify", signal: AbortSignal, body?: object) {
  if (!apiUrl) throw new Error(unavailable);
  const response = await fetch(`${apiUrl}/sign-in/totp/sms${path}`, {
    credentials: "include",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => null);
  return { response, result };
}

function deliveryMessage(status: SmsStatus) {
  if (!status.maskedPhone) return "SMS requires a registered Indian mobile number. Use another method to sign in.";
  if (!status.enabled) return "SMS delivery is disabled. Use another method to sign in.";
  if (status.delivery === "failed") return "The SMS request failed. Try resending or use another method.";
  if (status.delivery === "uncertain") return "We couldn’t confirm the SMS request. Try an earlier code or resend when available.";
  if (status.delivery === "sending") return "Requesting an SMS code…";
  return "";
}

export function SmsVerificationFields() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<SmsStatus>();
  const [code, setCode] = useState("");
  const [message, setMessage] = useState(apiUrl ? "Checking your registered phone number…" : unavailable);
  const [busy, setBusy] = useState(Boolean(apiUrl));
  const [invalid, setInvalid] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [verifyAt, setVerifyAt] = useState(0);
  const [now, setNow] = useState(0);

  const updateStatus = useCallback((next: SmsStatus) => {
    const time = Date.now();
    setStatus(next);
    setMessage(deliveryMessage(next));
    setNow(time);
    setResendAt(time + next.resendAfterSeconds * 1000);
  }, []);

  const handleFailure = useCallback((response: Response, failure: { code?: string; retryAfterSeconds?: number } | null,
    action: "send" | "verify") => {
    if (response.status === 401) {
      setStatus(undefined);
      setCode("");
      setMessage("This verification session has expired. Sign in again to continue.");
      return;
    }
    if (failure?.code === "SIGN_IN_SMS_ATTEMPTS_EXHAUSTED") {
      setStatus((current) => current && { ...current, canVerify: false, canResend: false });
      setMessage("Too many incorrect SMS codes. Sign in again or use another method.");
      return;
    }
    if (response.status === 429) {
      const delay = Number(response.headers.get("Retry-After") ?? failure?.retryAfterSeconds);
      const time = Date.now();
      setNow(time);
      const deadline = time + 1000 * (Number.isFinite(delay) && delay > 0 ? delay : 60);
      if (action === "send") setResendAt(deadline);
      else setVerifyAt(deadline);
      setMessage("Too many requests. Wait before trying again.");
      return;
    }
    if (action === "verify" && response.status === 422) {
      setCode("");
      setInvalid(true);
      setMessage(failure?.code === "SIGN_IN_SMS_CODE_REQUIRED" ? "Request a new SMS code." : "Enter the current SMS code from your phone.");
      input.current?.focus();
      return;
    }
    if (failure?.code === "SIGN_IN_SMS_DISABLED") {
      setStatus((current) => current && { ...current, enabled: false, canVerify: false, canResend: false });
    }
    setMessage(unavailable);
  }, []);

  const sendCode = useCallback(async (resend: boolean, signal: AbortSignal) => {
    const { response, result } = await request("/send", signal, { resend });
    if (signal.aborted) return;
    if (response.ok && result?.success === true && result.data) {
      updateStatus(result.data);
      if (resend && result.data.delivery === "submitted") {
        setCode("");
        setInvalid(false);
      }
    } else handleFailure(response, result, "send");
  }, [handleFailure, updateStatus]);

  useEffect(() => {
    if (!apiUrl) return;
    const controller = new AbortController();
    async function start() {
      try {
        const { response, result } = await request("", controller.signal);
        if (controller.signal.aborted) return;
        if (!response.ok) return handleFailure(response, result, "send");
        if (result?.success !== true || !result.data) throw new Error(unavailable);
        const info: SmsStatus = result.data;
        updateStatus(info);
        if (info.enabled && info.delivery === "idle" && info.canResend) {
          setMessage("Requesting an SMS code…");
          await sendCode(false, controller.signal);
        }
      } catch {
        if (!controller.signal.aborted) setMessage(unavailable);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    const timer = window.setTimeout(() => void start(), 0);
    return () => { window.clearTimeout(timer); controller.abort(); activeRequest.current?.abort(); };
  }, [handleFailure, sendCode, updateStatus]);

  const resendSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const verifySeconds = Math.max(0, Math.ceil((verifyAt - now) / 1000));
  const waiting = resendSeconds > 0 || verifySeconds > 0;
  useEffect(() => {
    if (!waiting) return;
    const ticker = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(ticker);
  }, [waiting]);

  const pollDelivery = status?.delivery === "sending" && resendSeconds > 0 && !busy;
  useEffect(() => {
    if (!pollDelivery) return;
    const controller = new AbortController();
    const ticker = window.setInterval(async () => {
      try {
        const { response, result } = await request("", controller.signal);
        if (controller.signal.aborted) return;
        if (response.ok && result?.success === true && result.data) updateStatus(result.data);
        else handleFailure(response, result, "send");
      } catch {
        if (!controller.signal.aborted) setMessage(unavailable);
      }
    }, 2_000);
    return () => { window.clearInterval(ticker); controller.abort(); };
  }, [handleFailure, pollDelivery, updateStatus]);

  async function resendCode() {
    if (busy || activeRequest.current || !status?.canResend || Date.now() < resendAt) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy(true);
    setMessage("Requesting an SMS code…");
    try {
      await sendCode(true, controller.signal);
    } catch {
      if (!controller.signal.aborted) setMessage(unavailable);
    } finally {
      activeRequest.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || activeRequest.current || !status?.canVerify || code.length !== verificationCodeLength || Date.now() < verifyAt) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy(true);
    setInvalid(false);
    setMessage("");
    let redirecting = false;
    try {
      const { response, result } = await request("/verify", controller.signal, { code });
      if (controller.signal.aborted) return;
      if (response.ok && result?.success === true) {
        let destination = overviewPath;
        try {
          destination = resumeSignIn(getSignInNext(result)) ?? destination;
        } catch {
          // Continue to the dashboard if the onboarding draft cannot be restored.
        }
        router.replace(destination);
        redirecting = true;
      } else handleFailure(response, result, "verify");
    } catch {
      if (!controller.signal.aborted) setMessage(unavailable);
    } finally {
      activeRequest.current = null;
      if (!controller.signal.aborted && !redirecting) setBusy(false);
    }
  }

  return (
    <>
      {status?.maskedPhone && <p className="mt-2 text-sm font-medium">{status.maskedPhone}</p>}
      <p id="sms-code-status" role="status" className="text-xs leading-4 text-[#5f5f5f] not-empty:mt-2">{message}</p>
      <form onSubmit={verify} className="mt-6">
        <VerificationCodeInput
          id="sign-in-sms-code"
          code={code}
          onChange={(value) => { setCode(value); if (invalid) { setInvalid(false); setMessage(""); } }}
          inputRef={input}
          describedBy="sms-code-help sms-code-status"
          disabled={!status?.canVerify}
          readOnly={busy}
          invalid={invalid}
        />
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 text-sm text-[#5f5f5f]">
          <span>Didn&apos;t receive the code?</span>
          <button type="button" disabled={busy || !status?.canResend || resendSeconds > 0}
            onClick={() => void resendCode()}
            className={`${textActionClass} disabled:cursor-not-allowed disabled:text-[#737373] disabled:no-underline`}>
            {resendSeconds > 0 ? `Resend in ${Math.floor(resendSeconds / 60)}:${String(resendSeconds % 60).padStart(2, "0")}` : "Resend code"}
          </button>
        </div>
        <button type="submit" disabled={busy || !status?.canVerify || verifySeconds > 0 || code.length !== verificationCodeLength}
          className={`mt-4 ${primaryActionClass} disabled:cursor-not-allowed disabled:bg-[#e1e1e1] disabled:text-[#696969]`}>
          Verify and sign in
        </button>
      </form>
    </>
  );
}
