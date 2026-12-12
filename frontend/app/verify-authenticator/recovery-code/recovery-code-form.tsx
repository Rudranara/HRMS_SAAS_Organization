"use client";

import { useRouter } from "next/navigation";
import { overviewPath } from "../../sign-in-flow";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { fieldClass, inputClass, primaryActionClass } from "@/components/account-ui";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
const unavailable = "Recovery code verification is temporarily unavailable. Please try again.";

export function RecoveryCodeForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<"ready" | "verifying" | "expired" | "redirecting">("ready");
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [retryAfter, setRetryAfter] = useState(0);
  const request = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!retryAfter) return;
    const timer = window.setTimeout(() => {
      setRetryAfter(0);
      setError("");
    }, retryAfter);
    return () => window.clearTimeout(timer);
  }, [retryAfter]);

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status !== "ready" || request.current || retryAfter || !code.trim()) return;
    if (!apiUrl) {
      setError(unavailable);
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setStatus("verifying");
    setError("");
    setInvalid(false);
    try {
      const response = await fetch(`${apiUrl}/sign-in/totp/recovery-code`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim() }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
      });
      const result = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (response.ok && result?.success === true) {
        setCode("");
        setStatus("redirecting");
        router.replace(overviewPath);
        return;
      }
      if (response.status === 401) {
        setCode("");
        setStatus("expired");
        setError("This verification session has expired. Sign in again to continue.");
        return;
      }
      if (response.status === 422) {
        setInvalid(true);
        setError("Enter a valid, unused recovery code.");
        input.current?.select();
      } else if (response.status === 429) {
        const seconds = Number(response.headers.get("Retry-After") ?? result?.retryAfterSeconds);
        setRetryAfter(Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) * 1000 : 60_000);
        setError("Too many verification attempts. Please wait and try again.");
      } else {
        setError(unavailable);
      }
      setStatus("ready");
    } catch {
      if (!controller.signal.aborted) {
        setError(unavailable);
        setStatus("ready");
      }
    } finally {
      request.current = null;
    }
  }

  return (
    <form onSubmit={verify} className="mt-6">
      <label htmlFor="recovery-code" className="sr-only">Recovery code</label>
      <div className={fieldClass}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0">
          <path d="M14.5 3a6.5 6.5 0 0 0-6.1 8.8L2 18v4h4v-2h3v-3l2.2-2.2A6.5 6.5 0 1 0 14.5 3Zm2 5h.01" />
        </svg>
        <input
          id="recovery-code"
          ref={input}
          className={inputClass}
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={32}
          placeholder="Enter recovery code"
          value={code}
          readOnly={status !== "ready"}
          aria-describedby="recovery-code-help recovery-code-error"
          aria-invalid={invalid}
          onChange={(event) => {
            setCode(event.currentTarget.value.toUpperCase());
            if (invalid) {
              setInvalid(false);
              setError("");
            }
          }}
        />
      </div>
      <p id="recovery-code-help" className="mt-1 text-[0.6875rem] leading-4 text-[#6f6f6f]">Each recovery code can only be used once.</p>
      <p id="recovery-code-error" role="alert" className="text-xs leading-4 text-[#a43500] not-empty:mt-2">{error}</p>
      <button
        type="submit"
        disabled={!code.trim() || status !== "ready" || Boolean(retryAfter)}
        className={`mt-4 ${primaryActionClass} disabled:cursor-not-allowed disabled:bg-[#e1e1e1] disabled:text-[#696969]`}
      >
        {status === "verifying" || status === "redirecting" ? "Verifying…" : "Verify and sign in"}
      </button>
    </form>
  );
}
