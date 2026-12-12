"use client";

import {
  browserSupportsWebAuthn, startAuthentication, WebAuthnAbortService, type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { primaryActionClass, textActionClass } from "@/components/account-ui";
import { PasskeyRequestError, passkeyFeedback, passkeyRequest, type SignInMethodAvailability } from "../../passkey-request";
import { getSignInNext, overviewPath, resumeSignIn } from "../../sign-in-flow";

const sessionPath = "/sign-in/totp";
type AuthenticationOptions = { data: { ceremonyId: string; options: PublicKeyCredentialRequestOptionsJSON } };

export function PasskeyButton() {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [state, setState] = useState<"checking" | "ready" | "busy" | "expired" | "unavailable" | "unsupported">("checking");
  const operation = useRef<AbortController | null>(null);
  const dialogOpen = useRef(false);

  useEffect(() => {
    const check = new AbortController();
    async function checkSession() {
      try {
        const { data } = await passkeyRequest<SignInMethodAvailability>(sessionPath, check.signal);
        if (check.signal.aborted) return;
        setState(data.hasPasskey ? "ready" : "unavailable");
        if (!data.hasPasskey) setStatus("The account used for this sign-in has no registered passkey.");
      } catch (error) {
        if (check.signal.aborted) return;
        setStatus(passkeyFeedback(error));
        setState(error instanceof PasskeyRequestError && error.status === 401 ? "expired" : "ready");
      }
    }
    if (window.isSecureContext && browserSupportsWebAuthn()) {
      void checkSession();
    } else {
      queueMicrotask(() => {
        if (check.signal.aborted) return;
        setState("unsupported");
        setStatus("Passkeys are unavailable in this browser. Use another verification method.");
      });
    }
    return () => {
      check.abort();
      operation.current?.abort();
      if (dialogOpen.current) WebAuthnAbortService.cancelCeremony();
    };
  }, []);

  async function authenticate() {
    if (state !== "ready" || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setStatus("");
    setState("busy");
    let nextState: "ready" | "expired" | "unavailable" | "busy" = "ready";
    try {
      const { data } = await passkeyRequest<AuthenticationOptions>(`${sessionPath}/passkey/options`, controller.signal, {});
      if (controller.signal.aborted) return;
      dialogOpen.current = true;
      const response = await startAuthentication({ optionsJSON: data.options });
      dialogOpen.current = false;
      if (controller.signal.aborted) return;
      const result = await passkeyRequest(`${sessionPath}/passkey/verify`, controller.signal, {
        ceremonyId: data.ceremonyId, response,
      });
      if (controller.signal.aborted) return;
      let destination = overviewPath;
      try {
        destination = resumeSignIn(getSignInNext(result)) ?? destination;
      } catch {
        // The verified session remains usable if local draft storage is unavailable.
      }
      nextState = "busy";
      router.replace(destination);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof PasskeyRequestError) {
        if (error.status === 401) nextState = "expired";
        if (error.code === "PASSKEY_UNAVAILABLE") nextState = "unavailable";
      }
      setStatus(passkeyFeedback(error));
    } finally {
      dialogOpen.current = false;
      operation.current = null;
      if (!controller.signal.aborted) setState(nextState);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void authenticate()}
        disabled={state !== "ready"}
        className={`mt-6 gap-2 ${primaryActionClass} disabled:cursor-not-allowed disabled:opacity-60`}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-5 shrink-0">
          <path d="M2.5 10a9.7 9.7 0 0 1 18.2-2.7m.8 3.2c.4 2 .3 4.1 0 6.3M3.2 13.7c0 1.3-.2 2.4-.5 3.7m3.9-6.3a5.6 5.6 0 0 1 11.1 1c0 3-.2 5.9-1.1 8.6M6.4 14c-.1 2.1-.6 4.1-1.4 6m4.2-8a2.9 2.9 0 0 1 5.8 0c0 4-.6 7.5-1.5 10M12 12v2.7m-.4 3.1c-.2 1.5-.5 2.9-1 4.2" />
        </svg>
        {state === "busy" ? "Verifying…" : "Continue with passkey"}
      </button>
      <p role="status" className="text-center text-xs leading-4 text-[#565656] not-empty:mt-3">
        {status}
        {state === "expired" && <> <Link href="/sign-in" className={textActionClass}>Sign in again</Link></>}
      </p>
    </>
  );
}
