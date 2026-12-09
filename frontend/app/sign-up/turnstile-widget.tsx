"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { focusClass, textActionClass } from "@/components/account-ui";

type Turnstile = {
  render: (container: HTMLElement, options: {
    sitekey: string;
    action: string;
    size: "flexible" | "compact";
    theme: "light";
    appearance: "interaction-only";
    retry: "never";
    "refresh-expired": "manual";
    "refresh-timeout": "manual";
    "response-field": false;
    callback: (token: string) => void;
    "before-interactive-callback": () => void;
    "after-interactive-callback": () => void;
    "error-callback": (code: string) => boolean;
    "expired-callback": () => void;
    "timeout-callback": () => void;
  }) => string | undefined;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
    onHrmsTurnstileLoad?: () => void;
  }
}

const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
const missingSiteKey = "Human verification is unavailable because the Cloudflare site key is missing.";
const scriptUrl = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onHrmsTurnstileLoad";
let scriptLoad: Promise<Turnstile> | undefined;

function loadTurnstile(): Promise<Turnstile> {
  scriptLoad ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = scriptUrl;
    script.async = true;

    function fail() {
      window.clearTimeout(timeout);
      delete window.onHrmsTurnstileLoad;
      script.onerror = null;
      script.remove();
      reject(new Error("Unable to load Turnstile"));
    }

    const timeout = window.setTimeout(fail, 15_000);
    script.onerror = fail;
    window.onHrmsTurnstileLoad = () => {
      const turnstile = window.turnstile;
      if (!turnstile) {
        fail();
        return;
      }
      window.clearTimeout(timeout);
      delete window.onHrmsTurnstileLoad;
      resolve(turnstile);
    };
    document.head.append(script);
  }).catch((error: unknown) => {
    scriptLoad = undefined;
    throw error;
  });

  return scriptLoad;
}

function challengeError(code: string) {
  switch (String(code)) {
    case "110100":
    case "110110":
    case "400020":
    case "400070":
      return "Human verification is unavailable because the Cloudflare site key is invalid or disabled.";
    case "110200":
    case "400021":
      return "Human verification is unavailable because this website address is not authorized in Cloudflare.";
    case "200500":
      return "The Cloudflare verification frame could not load. Check your browser or network settings and retry.";
    default:
      return "Cloudflare could not complete the check. Try verification again.";
  }
}

export type TurnstileWidgetHandle = { reset: () => void };

export function TurnstileWidget({ ref, onTokenChange }: {
  ref: Ref<TurnstileWidgetHandle>;
  onTokenChange: (token: string | null) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<"idle" | "checked" | "verifying" | "verified">("idle");
  const [interactive, setInteractive] = useState(false);
  const [issue, setIssue] = useState(siteKey ? "" : missingSiteKey);

  const startVerification = useCallback(() => {
    if (!siteKey) return;
    onTokenChange(null);
    setIssue("");
    setInteractive(false);
    setPhase("checked");
  }, [onTokenChange]);

  useImperativeHandle(ref, () => ({
    reset: () => {
      onTokenChange(null);
      setIssue(siteKey ? "" : missingSiteKey);
      setInteractive(false);
      setPhase("idle");
      setAttempt(0);
    },
  }), [onTokenChange]);

  useEffect(() => {
    if (phase !== "checked") return;

    const timer = window.setTimeout(() => {
      setPhase("verifying");
      setAttempt((current) => current + 1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    const target = container.current;
    if (attempt === 0 || !siteKey || !target) return;

    const key = siteKey;
    let active = true;
    let observer: ResizeObserver | undefined;
    let api: Turnstile | undefined;
    let widgetId: string | undefined;

    function reportIssue(message: string) {
      if (!active) return;
      active = false;
      observer?.disconnect();
      onTokenChange(null);
      setInteractive(false);
      setIssue(message);
    }

    void loadTurnstile().then((turnstile) => {
      if (!active) return;
      api = turnstile;
      const compact = target.clientWidth < 300;
      widgetId = turnstile.render(target, {
        sitekey: key,
        action: "sign_up",
        size: compact ? "compact" : "flexible",
        theme: "light",
        appearance: "interaction-only",
        retry: "never",
        "refresh-expired": "manual",
        "refresh-timeout": "manual",
        "response-field": false,
        callback: (token) => {
          if (!active) return;
          observer?.disconnect();
          setInteractive(false);
          setPhase("verified");
          onTokenChange(token);
        },
        "before-interactive-callback": () => { if (active) setInteractive(true); },
        "after-interactive-callback": () => { if (active) setInteractive(false); },
        "error-callback": (code) => {
          reportIssue(challengeError(code));
          return true;
        },
        "expired-callback": () => reportIssue("Human verification expired. Please verify again."),
        "timeout-callback": () => reportIssue("Human verification timed out. Please verify again."),
      });

      if (!widgetId) throw new Error("Unable to render Turnstile");
      if (!active) return;
      observer = new ResizeObserver(() => {
        if (active && (target.clientWidth < 300) !== compact) {
          active = false;
          startVerification();
        }
      });
      observer.observe(target);
    }).catch(() => {
      reportIssue("Cloudflare verification could not load. Check your connection and try again.");
    });

    return () => {
      active = false;
      observer?.disconnect();
      if (widgetId) api?.remove(widgetId);
    };
  }, [attempt, onTokenChange, startVerification]);

  return (
    <div className="mt-3.5 grid">
      {!issue && !interactive && (
        <div className="col-start-1 row-start-1 flex min-h-[65px] items-center justify-between gap-2 rounded-md border border-[#dedede] bg-[#f8f8f8] px-2">
          {phase === "idle" || phase === "checked" ? (
            <button
              type="button"
              onClick={startVerification}
              disabled={phase === "checked"}
              className={`flex min-h-11 grow cursor-pointer items-center gap-2 rounded-sm text-left text-sm ${focusClass}`}
            >
              <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-[3px] border-2 border-[#4a4a4a] bg-white text-[#c44d0e]">
                {phase === "checked" && (
                  <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m3.5 10 4.25 4.25 8.75-8.75" />
                  </svg>
                )}
              </span>
              Verify you are human
            </button>
          ) : (
            <div role="status" className="flex min-h-11 grow items-center gap-2 text-sm">
              {phase === "verifying" ? (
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
              ) : (
                <>
                  <span aria-hidden="true" className="grid size-[30px] shrink-0 place-items-center rounded-full bg-[#218849] text-white">
                    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m5 12 4 4L19 7" />
                    </svg>
                  </span>
                  Success!
                </>
              )}
            </div>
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
      )}
      {attempt > 0 && (
        <div
          ref={container}
          inert={!interactive}
          hidden={Boolean(issue)}
          className={`col-start-1 row-start-1 w-full min-w-0 self-start leading-[0] ${interactive ? "" : "invisible pointer-events-none"}`}
        />
      )}
      {issue && (
        <div className="rounded-md border border-[#dedede] bg-[#f8f8f8] p-3 text-xs leading-5 text-[#5f5f5f]">
          <p role="alert">{issue}</p>
          {siteKey && (
            <button type="button" onClick={startVerification} className={`mt-1 font-semibold ${textActionClass}`}>
              Retry verification
            </button>
          )}
        </div>
      )}
    </div>
  );
}
