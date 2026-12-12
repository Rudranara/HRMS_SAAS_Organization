"use client";

import {
  browserSupportsWebAuthn, startRegistration, WebAuthnAbortService, type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import Link from "next/link";
import { overviewPath } from "../../sign-in-flow";
import { useEffect, useRef, useState } from "react";
import { primaryActionClass, textActionClass } from "@/components/account-ui";
import { PasskeyRequestError, passkeyFeedback, passkeyRequest } from "../../passkey-request";

type RegistrationOptions = { data: { ceremonyId: string; options: PublicKeyCredentialCreationOptionsJSON } };
type EnrollmentState = "checking" | "ready" | "busy" | "reauth" | "blocked" | "authenticator-required" | "complete";
const authorizeUrl = "/sign-in?continue=passkey";
const enrollmentApi = "/onboarding/passkey";

function needsSignIn(error: unknown) {
  return error instanceof PasskeyRequestError && (error.status === 401 || error.code === "PASSKEY_REAUTH_REQUIRED");
}

export function CreatePasskeyButton() {
  const [status, setStatus] = useState("");
  const [state, setState] = useState<EnrollmentState>("checking");
  const operation = useRef<AbortController | null>(null);
  const dialogOpen = useRef(false);

  useEffect(() => {
    const check = new AbortController();
    async function authorize() {
      if (!window.isSecureContext || !browserSupportsWebAuthn()) {
        setState("blocked");
        setStatus("Passkeys are unavailable in this browser.");
        return;
      }
      try {
        await passkeyRequest(`${enrollmentApi}/status`, check.signal);
        if (!check.signal.aborted) setState("ready");
      } catch (error) {
        if (check.signal.aborted) return;
        if (error instanceof PasskeyRequestError && error.code === "PASSKEY_AUTHENTICATOR_SETUP_REQUIRED") {
          setState("authenticator-required");
          setStatus("You already have a passkey. Set up your authenticator app to finish security setup.");
        } else {
          setState(needsSignIn(error) ? "reauth" : "blocked");
          setStatus(passkeyFeedback(error, true));
        }
      }
    }
    void authorize();
    return () => {
      check.abort();
      operation.current?.abort();
      if (dialogOpen.current) WebAuthnAbortService.cancelCeremony();
    };
  }, []);

  async function register() {
    if (state !== "ready" || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setState("busy");
    setStatus("");
    let next: EnrollmentState = "ready";
    try {
      const { data } = await passkeyRequest<RegistrationOptions>(`${enrollmentApi}/options`, controller.signal, {});
      if (controller.signal.aborted) return;
      dialogOpen.current = true;
      const response = await startRegistration({ optionsJSON: data.options });
      dialogOpen.current = false;
      if (controller.signal.aborted) return;
      await passkeyRequest(`${enrollmentApi}/verify`, controller.signal, { ceremonyId: data.ceremonyId, response });
      next = "complete";
      if (!controller.signal.aborted) setStatus("Passkey created. You can use it the next time you sign in.");
    } catch (error) {
      if (controller.signal.aborted) return;
      if (needsSignIn(error)) next = "reauth";
      setStatus(passkeyFeedback(error, true));
    } finally {
      dialogOpen.current = false;
      operation.current = null;
      if (!controller.signal.aborted) setState(next);
    }
  }

  return (
    <>
      {state === "complete" ? (
        <Link href={overviewPath} className={`mt-6 ${primaryActionClass}`}>Continue</Link>
      ) : state !== "authenticator-required" ? (
        <button
          type="button"
          className={`mt-6 ${primaryActionClass} disabled:cursor-not-allowed disabled:opacity-60`}
          onClick={() => void register()}
          disabled={state !== "ready"}
        >
          {state === "checking" ? "Checking authorization…" : state === "busy" ? "Creating passkey…" : "Create passkey"}
        </button>
      ) : null}
      <p role="status" className="text-center text-xs leading-4 text-[#5f5f5f] not-empty:mt-3">{status}</p>
      {(state === "reauth" || state === "complete") && (
        <p className="mt-3 text-center text-xs">
          <Link href={authorizeUrl} className={textActionClass}>
            {state === "complete" ? "Add a backup passkey" : "Sign in again"}
          </Link>
        </p>
      )}
    </>
  );
}
