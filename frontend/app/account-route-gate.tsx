"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { loadAccountSession } from "./account-session";
import { decodeResetChallenge, isPasswordResetComplete, readResetChallenge } from "./forgot-password/reset-challenge";
import { hasRecoveryCodes, isRecoverySetupComplete } from "./onboarding/recovery-codes/recovery-code-handoff";
import { decodeStoredChallenge, readStoredChallenge } from "./sign-up/email-verification";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
const guardedRoutes = new Set([
  "/sign-up/verify-email", "/sign-up/create-password", "/sign-up/personal-details", "/sign-up/success",
  "/forgot-password/verify-email", "/forgot-password/new-password", "/forgot-password/success",
  "/onboarding", "/onboarding/select-method", "/onboarding/passkey", "/onboarding/authenticator",
  "/onboarding/recovery-codes", "/onboarding/success", "/two-factor-required",
]);

async function checkStep(path: string, signal: AbortSignal) {
  if (!apiUrl) throw new Error("Account service unavailable");
  const response = await fetch(`${apiUrl}${path}`, {
    credentials: "include", cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  if ([401, 403, 409, 410].includes(response.status)) return null;
  if (!response.ok) throw new Error("Account service unavailable");
  return response;
}

async function redirectFor(path: string, signal: AbortSignal): Promise<string | null> {
  if (path.startsWith("/verify-authenticator")) {
    const challenge = await checkStep("/sign-in/totp", signal);
    if (!challenge) return "/sign-in";
    const { data } = await challenge.json();
    if (data.passkeyOnly && !data.hasPasskey) return "/sign-in";
    if (path === "/verify-authenticator/email" && data.emailUnavailable) return "/verify-authenticator/methods";
    if (data.passkeyOnly && path !== "/verify-authenticator/passkey" && path !== "/verify-authenticator/methods") {
      return "/verify-authenticator/passkey";
    }
    if (path === "/verify-authenticator/passkey" && !data.hasPasskey) return "/verify-authenticator";
    return null;
  }

  switch (path) {
    case "/sign-up/verify-email":
      return decodeStoredChallenge(readStoredChallenge()) ? null : "/sign-up";
    case "/sign-up/create-password":
      return await checkStep("/signup/password/status", signal) ? null : "/sign-up";
    case "/sign-up/personal-details":
      return await checkStep("/signup/personal-details", signal) ? null : "/sign-up";
    case "/forgot-password/verify-email":
      return decodeResetChallenge(readResetChallenge()) ? null : "/forgot-password";
    case "/forgot-password/new-password":
      return await checkStep("/password-reset/password/status", signal) ? null : "/forgot-password";
    case "/forgot-password/success":
      return isPasswordResetComplete() ? null : "/forgot-password";
    case "/onboarding/recovery-codes":
    case "/onboarding/success": {
      const hasHandoff = path === "/onboarding/recovery-codes" ? hasRecoveryCodes() : isRecoverySetupComplete();
      if (!hasHandoff) return "/sign-in";
      const enrollment = await checkStep("/onboarding/totp/status", signal);
      return enrollment && (await enrollment.json()).data?.state === "enrolled" ? null : "/sign-in";
    }
  }

  const session = await loadAccountSession(signal);
  if (path === "/onboarding" || path === "/sign-up/success") {
    return session.redirect === "/onboarding" ? null : session.redirect ?? "/dashboard";
  }
  if (path === "/two-factor-required") {
    return session.redirect === "/two-factor-required" ? null : session.redirect ?? "/dashboard";
  }
  // A workspace session can open the method screens. Enrollment APIs still require their own proofs.
  return session.redirect === "/onboarding" || session.redirect === "/sign-in" ? session.redirect : null;
}

function GuardedRoute({ path, children }: { path: string; children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<"checking" | "allowed" | "unavailable">("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void redirectFor(path, controller.signal).then((redirect) => {
      if (controller.signal.aborted) return;
      if (redirect) router.replace(redirect);
      else setState("allowed");
    }).catch(() => {
      if (!controller.signal.aborted) setState("unavailable");
    });
    return () => controller.abort();
  }, [attempt, path, router]);

  function recheck() {
    setState("checking");
    setAttempt((count) => count + 1);
  }

  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) recheck();
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  if (state === "allowed") return children;
  return (
    <main className="grid min-h-dvh place-content-center gap-3 px-6 text-center text-sm text-[#565656]">
      <p role="status">{state === "checking" ? "Checking access…" : "We couldn’t check your access."}</p>
      {state === "unavailable" && (
        <button type="button" onClick={recheck} className="font-semibold text-[#007f66] underline">Try again</button>
      )}
    </main>
  );
}

export function AccountRouteGate({ children }: { children: ReactNode }) {
  const path = usePathname();
  const guarded = guardedRoutes.has(path) || path === "/verify-authenticator" || path.startsWith("/verify-authenticator/");
  return guarded ? <GuardedRoute key={path} path={path}>{children}</GuardedRoute> : children;
}
