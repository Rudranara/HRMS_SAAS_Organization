"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { focusClass } from "@/components/account-ui";

type WidgetSize = "flexible" | "compact";

type Turnstile = {
  render: (container: HTMLElement, options: {
    sitekey: string;
    action: string;
    size: WidgetSize;
    theme: "light";
    appearance: "interaction-only";
    retry: "never";
    "refresh-expired": "manual";
    "refresh-timeout": "manual";
    "response-field": false;
    callback: (token: string) => void;
    "before-interactive-callback": () => void;
    "after-interactive-callback": () => void;
    "error-callback": (code: string) => void;
    "expired-callback": () => void;
    "timeout-callback": () => void;
  }) => string | undefined;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
const scriptUrl = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptLoad: Promise<Turnstile> | undefined;

function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);

  scriptLoad ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = scriptUrl;
    script.async = true;

    function fail() {
      window.clearTimeout(timeout);
      script.onload = null;
      script.onerror = null;
      script.remove();
      reject(new Error("Unable to load Turnstile"));
    }

    const timeout = window.setTimeout(fail, 15_000);
    script.onerror = fail;
    script.onload = () => {
      if (!window.turnstile) {
        fail();
        return;
      }
      window.clearTimeout(timeout);
      resolve(window.turnstile);
    };
    document.head.append(script);
  }).catch((error: unknown) => {
    scriptLoad = undefined;
    throw error;
  });

  return scriptLoad;
}

export type TurnstileWidgetHandle = { reset: () => void };

export function TurnstileWidget({ ref, onTokenChange }: {
  ref: Ref<TurnstileWidgetHandle>;
  onTokenChange: (token: string | null) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const startRequested = useRef(false);
  const [checked, setChecked] = useState(false);
  const [started, setStarted] = useState(false);
  const [verified, setVerified] = useState(false);
  const [interactiveSize, setInteractiveSize] = useState<WidgetSize | null>(null);
  const [issue, setIssue] = useState("");

  function reset() {
    startRequested.current = false;
    onTokenChange(null);
    setIssue("");
    setChecked(false);
    setStarted(false);
    setVerified(false);
    setInteractiveSize(null);
  }

  useImperativeHandle(ref, () => ({ reset }));

  useEffect(() => {
    if (!checked) return;

    const timeout = window.setTimeout(() => {
      startRequested.current = true;
      setStarted(true);
      setChecked(false);
    }, 250);

    return () => {
      window.clearTimeout(timeout);
      setChecked(false);
    };
  }, [checked]);

  useEffect(() => {
    const target = container.current;
    if (!started || !startRequested.current || !siteKey || !target) return;

    const key = siteKey;
    let disposed = false;
    let observer: ResizeObserver | undefined;
    let api: Turnstile | undefined;
    let widgetId: string | undefined;

    function reportIssue(message: string) {
      if (disposed || !startRequested.current) return;
      startRequested.current = false;
      onTokenChange(null);
      setIssue(message);
      setStarted(false);
      setVerified(false);
      setInteractiveSize(null);
    }

    void loadTurnstile().then((turnstile) => {
      if (disposed || !startRequested.current) return;
      api = turnstile;
      const size = target.clientWidth < 300 ? "compact" : "flexible";

      widgetId = turnstile.render(target, {
        sitekey: key,
        action: "sign_up",
        size,
        theme: "light",
        appearance: "interaction-only",
        retry: "never",
        "refresh-expired": "manual",
        "refresh-timeout": "manual",
        "response-field": false,
        callback: (token) => {
          if (disposed || !startRequested.current) return;
          setIssue("");
          setVerified(true);
          setInteractiveSize(null);
          onTokenChange(token);
          observer?.disconnect();
        },
        "before-interactive-callback": () => {
          if (!disposed && startRequested.current) setInteractiveSize(size);
        },
        "after-interactive-callback": () => {
          if (!disposed && startRequested.current) setInteractiveSize(null);
        },
        "error-callback": (code) => reportIssue(String(code).startsWith("600")
          ? "Cloudflare couldn't complete the check in this browser. Retry or use a different browser."
          : "Verification failed. Please retry."),
        "expired-callback": () => reportIssue("Verification expired. Please retry."),
        "timeout-callback": () => reportIssue("Verification timed out. Please retry."),
      });
      if (!widgetId) {
        reportIssue("Verification failed to load. Please retry.");
        return;
      }
      observer = new ResizeObserver(() => {
        if ((target.clientWidth < 300) !== (size === "compact")) {
          reportIssue("Start verification again after resizing.");
        }
      });
      observer.observe(target);
    }).catch(() => {
      reportIssue("Verification failed to load. Please retry.");
    });

    return () => {
      disposed = true;
      startRequested.current = false;
      observer?.disconnect();
      if (widgetId) api?.remove(widgetId);
      onTokenChange(null);
      setStarted(false);
      setVerified(false);
      setInteractiveSize(null);
    };
  }, [started, onTokenChange]);

  const message = siteKey ? issue : "Verification could not load because the site key is missing.";

  return (
    <div className="mt-3.5">
      <div className={`relative ${interactiveSize === "compact" ? "min-h-[140px]" : ""}`}>
        {started && (
          <div
            ref={container}
            inert={!interactiveSize}
            className={`absolute inset-x-0 top-0 w-full leading-[0] ${interactiveSize ? "z-10" : "pointer-events-none opacity-0"}`}
          />
        )}
        <div inert={Boolean(interactiveSize)} className="flex min-h-[65px] items-center justify-between gap-2 rounded-md border border-[#dedede] bg-[#f8f8f8] px-2">
          {started ? (
            <div role="status" className="flex min-h-11 grow items-center gap-2 text-sm">
              {verified ? (
                <>
                  <span className="grid size-[30px] shrink-0 place-items-center rounded-full bg-[#218849] text-white" aria-hidden="true">
                    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m5 12 4 4L19 7" />
                    </svg>
                  </span>
                  Success!
                </>
              ) : (
                <>
                  <svg aria-hidden="true" viewBox="0 0 28 28" className="size-7 shrink-0 fill-[#218849] motion-safe:animate-spin motion-safe:[animation-duration:2.5s]">
                    <circle cx="14" cy="2.5" r="1.6" />
                    <circle cx="22.1" cy="5.9" r="1.6" opacity=".9" />
                    <circle cx="25.5" cy="14" r="1.6" opacity=".8" />
                    <circle cx="22.1" cy="22.1" r="1.6" opacity=".7" />
                    <circle cx="14" cy="25.5" r="1.6" opacity=".6" />
                    <circle cx="5.9" cy="22.1" r="1.6" opacity=".5" />
                    <circle cx="2.5" cy="14" r="1.6" opacity=".4" />
                    <circle cx="5.9" cy="5.9" r="1.6" opacity=".3" />
                  </svg>
                  <span className="text-black">Verifying...</span>
                </>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={!siteKey}
              aria-pressed={checked}
              onClick={() => {
                setIssue("");
                setChecked(true);
              }}
              className={`flex min-h-11 grow cursor-pointer items-center gap-2 rounded-sm text-left text-sm disabled:cursor-not-allowed ${focusClass}`}
            >
              <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-[3px] border-2 border-[#4a4a4a] bg-white text-[#c44d0e]">
                {checked && (
                  <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m3.5 10 4.25 4.25 8.75-8.75" />
                  </svg>
                )}
              </span>
              Verify you are human
            </button>
          )}
          <div className="flex shrink-0 flex-col items-end text-right">
            <svg aria-hidden="true" viewBox="0 0 44 20" className="h-4 w-9">
              <path fill="#f48120" d="M31 17H2a5.1 5.1 0 0 1 5.3-6.5 5.9 5.9 0 0 1 7.4-5 9.8 9.8 0 0 1 18.5 4.2c0 2.6-.9 5.4-2.2 7.3Z" />
              <path fill="#faae40" d="M43 17H31l1.9-7.4a7.1 7.1 0 0 1 10.1 7.4Z" />
              <path fill="none" stroke="white" strokeWidth="1" d="M7 13.1h24.7m1 0H37" />
            </svg>
            <span className="text-[0.5625rem] leading-3 font-extrabold tracking-[0.14em] text-black">CLOUDFLARE</span>
            <div className="mt-0.5 text-[0.5rem] leading-3 text-[#4d4d4d]">
              <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noreferrer" aria-label="Cloudflare privacy policy" className={`underline underline-offset-1 ${focusClass}`}>Privacy</a>
              <span aria-hidden="true"> · </span>
              <a href="https://developers.cloudflare.com/cloudflare-challenges/troubleshooting/challenge-solve-issues/" target="_blank" rel="noreferrer" aria-label="Cloudflare verification help" className={`underline underline-offset-1 ${focusClass}`}>Help</a>
            </div>
          </div>
        </div>
      </div>
      <p role="status" className="text-xs leading-5 text-[#5f5f5f]">{message}</p>
    </div>
  );
}
