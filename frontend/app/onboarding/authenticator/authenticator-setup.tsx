"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { focusClass, primaryActionClass, textActionClass } from "@/components/account-ui";
import { VerificationCodeInput, verificationCodeLength } from "@/components/verification-code-input";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");

type Setup = { enrollmentId: string; expiresAt: string; qrDataUrl: string; manualKey: string };
type Status = { state: "not_started" | "pending" | "enrolled"; expiresAt?: string };
type Screen =
  | { step: "loading" | "enrolled" | "redirecting" | "workspace" | "unavailable" | "restart" }
  | { step: "scan" | "verify"; setup: Setup };

class SetupError extends Error {
  constructor(message: string, readonly code?: string, readonly retryAfterSeconds?: number) {
    super(message);
  }
}

async function request<T>(path: string, signal: AbortSignal, body?: object): Promise<T> {
  if (!apiUrl) throw new SetupError("Authenticator setup is temporarily unavailable.");
  const response = await fetch(`${apiUrl}/onboarding/totp${path}`, {
    method: body ? "POST" : "GET",
    credentials: "include",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success !== true) {
    const retryAfter = Number(response.headers.get("Retry-After") ?? result?.retryAfterSeconds);
    throw new SetupError(
      result?.message ?? "Authenticator setup is temporarily unavailable.",
      result?.code,
      response.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
    );
  }
  if (path === "/enrollment" && !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(result.data?.qrDataUrl ?? "")) {
    throw new SetupError("The setup service returned an invalid QR code.");
  }
  return result.data as T;
}

async function writeSetupKeyToClipboard(key: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(key);
      return true;
    }
  } catch {
    // Locally served pages can fall back to copying from a selection.
  }

  const previousFocus = document.activeElement;
  const selection = document.createElement("textarea");
  selection.value = key;
  selection.readOnly = true;
  selection.tabIndex = -1;
  selection.style.position = "fixed";
  selection.style.opacity = "0";
  document.body.appendChild(selection);

  try {
    selection.focus({ preventScroll: true });
    selection.select();
    selection.setSelectionRange(0, key.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    selection.remove();
    if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
  }
}

export function AuthenticatorSetup() {
  const router = useRouter();
  const [screen, setScreen] = useState<Screen>({ step: "loading" });
  const [pageVisible, setPageVisible] = useState(false);
  const [showManualSetup, setShowManualSetup] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed" | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [invalidCode, setInvalidCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retrySeconds, setRetrySeconds] = useState(0);
  const retryUntil = useRef(0);
  const activeRequest = useRef<AbortController | null>(null);
  const copyInProgress = useRef(false);
  const codeInput = useRef<HTMLInputElement>(null);
  const successHeading = useRef<HTMLHeadingElement>(null);

  const clearInputs = useCallback(() => {
    setCode("");
    setInvalidCode(false);
    setShowManualSetup(false);
    setCopyStatus(null);
  }, []);

  const run = useCallback(async (operation: (signal: AbortSignal) => Promise<void>, onError: (issue: SetupError) => void) => {
    if (activeRequest.current || Date.now() < retryUntil.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy(true);
    setError("");
    try {
      await operation(controller.signal);
    } catch (issue) {
      if (!controller.signal.aborted) {
        const failure = issue instanceof SetupError ? issue : new SetupError("Couldn’t reach the setup service. Try again.");
        if (failure.retryAfterSeconds) {
          retryUntil.current = Date.now() + failure.retryAfterSeconds * 1000;
          setRetrySeconds(Math.ceil(failure.retryAfterSeconds));
        }
        onError(failure);
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setBusy(false);
      }
    }
  }, []);

  const coolingDown = retrySeconds > 0;
  useEffect(() => {
    if (!coolingDown) return;
    function updateRetryTime() {
      setRetrySeconds(Math.max(0, Math.ceil((retryUntil.current - Date.now()) / 1000)));
    }
    const timer = window.setInterval(updateRetryTime, 1000);
    document.addEventListener("visibilitychange", updateRetryTime);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", updateRetryTime);
    };
  }, [coolingDown]);

  const handleError = useCallback((issue: SetupError, duringStatus = false) => {
    setError(issue.message);
    switch (issue.code) {
      case "ONBOARDING_SESSION_REQUIRED":
        clearInputs();
        setError("");
        setScreen({ step: "redirecting" });
        router.replace("/sign-in?continue=authenticator");
        break;
      case "WORKSPACE_REQUIRED":
        clearInputs();
        setScreen({ step: "workspace" });
        break;
      case "TOTP_ALREADY_ENROLLED":
        clearInputs();
        setError("");
        setScreen({ step: "enrolled" });
        break;
      case "TOTP_ENROLLMENT_EXPIRED":
      case "TOTP_ATTEMPTS_EXHAUSTED":
      case "TOTP_ENROLLMENT_IN_PROGRESS":
        clearInputs();
        setScreen({ step: "restart" });
        break;
      case "TOTP_CODE_INVALID":
        setCode("");
        setInvalidCode(true);
        requestAnimationFrame(() => codeInput.current?.focus());
        break;
      case "TOTP_REAUTH_REQUIRED":
        clearInputs();
        setScreen({ step: "restart" });
        setError("Restart setup to get a new QR code.");
        break;
      default:
        if (duringStatus) setScreen({ step: "unavailable" });
    }
  }, [clearInputs, router]);

  const loadStatus = useCallback(() => run(async (signal) => {
    const status = await request<Status>("/status", signal);
    if (signal.aborted) return;
    if (status.state === "enrolled") {
      setScreen({ step: "enrolled" });
    } else if (status.state === "pending" && status.expiresAt) {
      const setup = await request<Setup>("/enrollment", signal, { action: "resume" });
      if (!signal.aborted) setScreen({ step: "scan", setup });
    } else if (status.state === "not_started") {
      const setup = await request<Setup>("/enrollment", signal, { action: "start" });
      if (!signal.aborted) setScreen({ step: "scan", setup });
    } else {
      setScreen({ step: "restart" });
    }
  }, (issue) => handleError(issue, true)), [handleError, run]);

  useEffect(() => {
    let needsStatus = true;

    function onVisibility() {
      setPageVisible(!document.hidden);
      if (document.hidden) {
        clearInputs();
        return;
      }

      // Returning to this tab can reuse the current setup until it expires.
      if (!needsStatus) return;
      needsStatus = false;
      if (Date.now() < retryUntil.current) {
        setScreen({ step: "unavailable" });
      } else {
        void loadStatus();
      }
    }

    function onPageHide() {
      needsStatus = true;
      setPageVisible(false);
      activeRequest.current?.abort();
      activeRequest.current = null;
      setBusy(false);
      setScreen({ step: "loading" });
      setError("");
      clearInputs();
    }

    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) onVisibility();
    }

    const timer = window.setTimeout(onVisibility, 0);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      activeRequest.current?.abort();
      activeRequest.current = null;
    };
  }, [clearInputs, loadStatus]);

  const setupExpiry = "setup" in screen ? screen.setup.expiresAt : undefined;
  useEffect(() => {
    if (!setupExpiry) return;
    const expiresAt = Date.parse(setupExpiry);
    function expireSetup() {
      activeRequest.current?.abort();
      activeRequest.current = null;
      setBusy(false);
      clearInputs();
      setError("This setup has expired. Restart to get a new QR code.");
      setScreen({ step: "restart" });
    }
    function checkExpiry() {
      if (!document.hidden && Date.now() >= expiresAt) expireSetup();
    }
    const timer = window.setTimeout(expireSetup, Math.max(0, expiresAt - Date.now()));
    document.addEventListener("visibilitychange", checkExpiry);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkExpiry);
    };
  }, [clearInputs, setupExpiry]);

  useEffect(() => {
    if (pageVisible && screen.step === "verify") codeInput.current?.focus();
    if (screen.step === "enrolled") successHeading.current?.focus();
  }, [pageVisible, screen.step]);

  function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (screen.step !== "verify" || code.length !== verificationCodeLength || activeRequest.current || coolingDown) return;
    const enrollmentId = screen.setup.enrollmentId;
    setInvalidCode(false);
    void run(async (signal) => {
      try {
        await request<Status>("/enrollment/confirm", signal, { enrollmentId, code });
      } catch (issue) {
        if (signal.aborted) return;
        if (issue instanceof SetupError && (issue.retryAfterSeconds || (issue.code && issue.code !== "TOTP_UNAVAILABLE"))) throw issue;
        const status = await request<Status>("/status", signal).catch(() => null);
        if (status?.state !== "enrolled") throw issue;
      }
      if (signal.aborted) return;
      clearInputs();
      setScreen({ step: "enrolled" });
    }, handleError);
  }

  function restart() {
    if (activeRequest.current || coolingDown) return;
    clearInputs();
    setScreen({ step: "restart" });
    void run(async (signal) => {
      const setup = await request<Setup>("/enrollment", signal, { action: "restart" });
      if (!signal.aborted) setScreen({ step: "scan", setup });
    }, handleError);
  }

  async function copyKey(key: string) {
    if (copyInProgress.current) return;
    copyInProgress.current = true;
    setCopyStatus(null);
    try {
      const copied = await writeSetupKeyToClipboard(key);
      if (!document.hidden) setCopyStatus(copied ? "copied" : "failed");
    } finally {
      copyInProgress.current = false;
    }
  }

  return (
    <>
      {screen.step === "loading" && (
        <p role="status" className="mt-6 rounded-lg border border-[#ededed] p-4 text-sm text-[#565656]">Checking authenticator setup…</p>
      )}

      {screen.step === "restart" && (
        <button type="button" disabled={busy || coolingDown} onClick={restart} className={`mt-6 ${primaryActionClass} disabled:opacity-60`}>
          {busy ? "Preparing QR code…" : "Restart setup"}
        </button>
      )}

      {pageVisible && screen.step === "scan" && (
        <>
          <section aria-labelledby="scan-heading" className="mt-6 rounded-lg border border-[#ededed] p-4">
            <h2 id="scan-heading" className="text-sm leading-5 font-medium">Scan the QR code</h2>
            <p className="mt-1 text-xs leading-4 text-[#686868]">Open your authenticator app and scan this code.</p>
            <Image
              src={screen.setup.qrDataUrl}
              alt="Authenticator setup QR code"
              width={124}
              height={124}
              unoptimized
              className="mx-auto my-4 size-[124px] [image-rendering:pixelated]"
            />
            <p className="text-center text-xs leading-4 text-[#686868]">
              Can&apos;t scan?{" "}
              <button type="button" aria-expanded={showManualSetup} aria-controls="manual-setup"
                onClick={() => {
                  setShowManualSetup((shown) => !shown);
                  setCopyStatus(null);
                }} className={`font-medium ${textActionClass}`}>
                {showManualSetup ? "Hide setup key" : "Enter setup key manually"}
              </button>
            </p>
            <div id="manual-setup" hidden={!showManualSetup} className="mt-7 border-t border-[#e5e5e5] pt-7">
              {showManualSetup && <>
                <h3 className="text-sm leading-5 font-medium">Manual setup key</h3>
                <div className="@container -mx-1.5 mt-2.5 flex min-h-10 items-center gap-1 rounded-[7px] border border-[#dedede] bg-[#f5f5f5] py-1 pr-1 pl-2 text-[#565656]">
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0">
                    <path d="M15.5 2.75a5.75 5.75 0 0 0-5.42 7.67L3 17.5V21h3.5l2.75-2.75v-2h2l2.33-2.33A5.75 5.75 0 1 0 15.5 2.75Z" />
                    <circle cx="16" cy="8" r="1" />
                  </svg>
                  <code className="min-w-0 flex-1 font-mono text-[min(1rem,calc((100cqi-3.5rem)/19))] leading-5 tracking-[-0.02em] whitespace-nowrap text-[#2d2e2e] select-all">
                    {screen.setup.manualKey}
                  </code>
                  <button type="button" aria-label="Copy setup key" title={copyStatus === "copied" ? "Copied" : "Copy setup key"}
                    onClick={() => void copyKey(screen.setup.manualKey)}
                    className={`grid size-8 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-[#e8e8e8] ${focusClass}`}>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-4">
                      {copyStatus === "copied" ? (
                        <path d="m5 12 4 4L19 6" />
                      ) : (
                        <>
                          <rect x="9" y="9" width="12" height="12" rx="2" />
                          <path d="M17 6V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h1" />
                        </>
                      )}
                    </svg>
                  </button>
                </div>
                <p className="mt-2.5 text-xs leading-4 text-[#686868]">
                  Keep this key private. Anyone with access to it can generate authentication codes for your account.
                </p>
              </>}
              <p role="status" className="text-xs leading-4 text-[#565656] not-empty:mt-2">
                {copyStatus === "copied" && "Setup key copied."}
                {copyStatus === "failed" && "Couldn’t copy the key. You can select and copy it manually."}
              </p>
            </div>
          </section>
          <button type="button" onClick={() => { clearInputs(); setScreen({ step: "verify", setup: screen.setup }); }}
            className={`mt-6 ${primaryActionClass}`}>
            Continue
          </button>
        </>
      )}

      {pageVisible && screen.step === "verify" && (
        <form onSubmit={submitCode} className="mt-6">
          <section aria-labelledby="verify-heading" className="rounded-lg border border-[#ededed] p-4">
            <h2 id="verify-heading" className="text-sm leading-5 font-medium">Enter your verification code</h2>
            <p id="authenticator-code-help" className="mt-1 mb-4 text-xs leading-4 text-[#686868]">Enter the six-digit code from your authenticator app.</p>
            <VerificationCodeInput id="authenticator-code" code={code} onChange={(value) => { setCode(value); setInvalidCode(false); setError(""); }}
              disabled={false} readOnly={busy} inputRef={codeInput} invalid={invalidCode}
              describedBy="authenticator-code-help authenticator-feedback" />
          </section>
          <button type="submit" disabled={busy || coolingDown || code.length !== verificationCodeLength} className={`mt-6 ${primaryActionClass} disabled:opacity-60`}>
            {busy ? "Verifying…" : "Verify code"}
          </button>
          <button type="button" disabled={busy} onClick={() => { clearInputs(); setError(""); setScreen({ step: "scan", setup: screen.setup }); }}
            className={`mt-3 text-xs ${textActionClass}`}>
            Back to QR code
          </button>
        </form>
      )}

      {screen.step === "enrolled" && (
        <div className="mt-6 rounded-lg border border-[#ededed] p-4">
          <h2 ref={successHeading} tabIndex={-1} className="text-sm font-semibold">Authenticator app added</h2>
        </div>
      )}
      {screen.step === "redirecting" && (
        <p role="status" className="mt-6 text-sm text-[#565656]">Opening sign-in…</p>
      )}
      {screen.step === "workspace" && <Link className={`mt-6 ${primaryActionClass}`} href="/onboarding">Continue workspace setup</Link>}
      {screen.step === "unavailable" && (
        <button type="button" disabled={busy || coolingDown} onClick={() => void loadStatus()} className={`mt-6 ${primaryActionClass} disabled:opacity-60`}>
          {busy ? "Checking…" : "Try again"}
        </button>
      )}
      <p id="authenticator-feedback" role="status" className="text-center text-xs leading-4 text-[#565656] not-empty:mt-3">
        {coolingDown ? "Too many requests. You can try again when the timer ends." : error}
      </p>
      {coolingDown && (
        <p role="timer" className="mt-1 text-center text-xs leading-4 text-[#565656]">
          {Math.floor(retrySeconds / 60)}:{String(retrySeconds % 60).padStart(2, "0")} remaining
        </p>
      )}
    </>
  );
}
