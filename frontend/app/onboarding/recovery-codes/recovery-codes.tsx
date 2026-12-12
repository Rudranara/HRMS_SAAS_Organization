"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AccountCheckbox, focusClass, primaryActionClass, textActionClass } from "@/components/account-ui";
import { overviewPath, signInVerificationPath } from "../../sign-in-flow";
import { takeRecoveryCodes } from "./recovery-code-handoff";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");

export function RecoveryCodes() {
  const router = useRouter();
  const [codes, setCodes] = useState<string[] | null | undefined>(undefined);
  const [saved, setSaved] = useState(false);
  const [status, setStatus] = useState("");
  const [continuing, setContinuing] = useState(false);
  const [continueError, setContinueError] = useState("");
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    // Read after hydration because the codes only exist in this tab.
    const timer = window.setTimeout(() => setCodes(takeRecoveryCodes() ?? null), 0);
    function onPageHide() {
      activeRequest.current?.abort();
      takeRecoveryCodes();
      setCodes(null);
      setSaved(false);
      setStatus("");
    }
    window.addEventListener("pagehide", onPageHide);
    return () => {
      activeRequest.current?.abort();
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, []);

  async function copyCodes() {
    if (!codes) return;
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setStatus("Recovery codes copied.");
    } catch {
      setStatus("Couldn’t copy the codes. Use Download to save them.");
    }
  }

  function downloadCodes() {
    if (!codes) return;
    const file = new Blob([`HRMS Cloud recovery codes\n\n${codes.join("\n")}\n`], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = "hrms-recovery-codes.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function completeSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saved || activeRequest.current) return;
    const request = new AbortController();
    activeRequest.current = request;
    setContinuing(true);
    setContinueError("");
    const fallback = "We couldn't send the security email. Please try again.";
    let completed = false;
    try {
      if (!apiUrl) throw new Error(fallback);
      const response = await fetch(`${apiUrl}/onboarding/totp/recovery-codes/complete`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(75_000)]),
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const result = await response.json().catch(() => null);
      if (request.signal.aborted) return;
      if (!response.ok || result?.success !== true) {
        setContinueError(result?.code?.startsWith("TOTP_RECOVERY_NOTICE_") ? result.message : fallback);
        return;
      }
      completed = true;
      router.replace(result.data?.next === "verify-passkey" ? `${signInVerificationPath}/passkey` : overviewPath);
    } catch {
      if (!request.signal.aborted) setContinueError(fallback);
    } finally {
      if (!completed) {
        activeRequest.current = null;
        if (!request.signal.aborted) setContinuing(false);
      }
    }
  }

  return (
    <>
      <Link
        href="/onboarding/select-method"
        className={`row-start-2 mb-8 inline-flex min-h-9 items-center gap-1.5 self-start justify-self-start rounded-full border border-[#ededed] bg-[#f8f8f8] px-3 text-xs font-bold text-[#565656] hover:bg-[#eee] md:row-start-1 md:mb-6 md:min-h-7 ${focusClass}`}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-4">
          <path d="m12 5-7 7 7 7M5 12h14" />
        </svg>
        Back to setup
      </Link>

      <div className="row-start-3 w-full min-w-0 max-w-[22rem] self-center justify-self-center md:row-start-2">
        <h1 id="account-heading" className="text-[1.5625rem] leading-8 font-semibold tracking-normal">
          Save your recovery codes
        </h1>
        {codes === undefined && <p role="status" className="mt-2 text-sm text-[#5f5f5f]">Loading recovery codes…</p>}
        {codes === null && (
          <>
            <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
              Recovery codes are shown after you verify your authenticator app. This page can only display them once.
            </p>
            <Link href="/onboarding/authenticator" className={`mt-6 ${primaryActionClass}`}>Go to authenticator setup</Link>
          </>
        )}
        {codes && (
          <>
            <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
              Keep these recovery codes in a safe place. Store them somewhere you can reach if you lose access to your authenticator app.
            </p>

            <section aria-labelledby="recovery-heading" className="mt-6 rounded-lg border border-[#ededed] p-4">
              <h2 id="recovery-heading" className="text-sm leading-5 font-medium">Recovery codes</h2>
              <ul className="mt-4 grid grid-cols-2 gap-x-2 gap-y-2 text-center text-xs leading-5 tabular-nums">
                {codes.map((code) => <li key={code} className="select-all">{code}</li>)}
              </ul>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#ededed] pt-5 text-sm">
                <button type="button" onClick={() => void copyCodes()} className={`inline-flex items-center gap-2 ${textActionClass}`}>
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-4">
                    <rect x="8" y="8" width="13" height="13" rx="2" />
                    <path d="M16 4H5a2 2 0 0 0-2 2v10" />
                  </svg>
                  Copy codes
                </button>
                <button type="button" onClick={downloadCodes} className={`inline-flex items-center gap-2 ${textActionClass}`}>
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-4">
                    <path d="M12 3v12m-4-4 4 4 4-4M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4" />
                  </svg>
                  Download
                </button>
              </div>
              <p role="status" className="text-xs leading-4 text-[#5f5f5f] not-empty:mt-2">{status}</p>
            </section>

            <p className="mt-6 flex gap-2 text-xs leading-4 text-[#5f5f5f]">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-[#a43500]">
                <path d="M10.3 4.9a2 2 0 0 1 3.4 0l7.9 13.2a2 2 0 0 1-1.7 3H4.1a2 2 0 0 1-1.7-3zM12 9v4m0 3h.01" />
              </svg>
              These codes are shown only once. Keep them private and store them securely.
            </p>

            <form className="mt-6" onSubmit={completeSetup}>
              <fieldset disabled={continuing}>
                <label className="flex cursor-pointer items-center gap-2.5 text-sm leading-5">
                  <AccountCheckbox onChange={(event) => setSaved(event.currentTarget.checked)} />
                  I&apos;ve saved my recovery codes
                </label>
              </fieldset>
              {continueError && <p role="alert" className="mt-3 text-sm text-[#a43500]">{continueError}</p>}
              <button type="submit" disabled={!saved || continuing} className={`mt-6 ${primaryActionClass} disabled:cursor-not-allowed disabled:opacity-60`}>
                {continuing ? "Continuing…" : "Continue"}
              </button>
            </form>
          </>
        )}
      </div>
    </>
  );
}
