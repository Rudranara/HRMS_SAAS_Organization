"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { emailVerificationError, postAccountRequest } from "./sign-up/email-verification";

const googleFeedback = new Map([
  ["cancelled", "Google authorization was cancelled. You can try again."],
  ["expired", "This Google session expired. Start again to continue."],
  ["failed", "We couldn’t complete Google authorization. Try again shortly."],
  ["identity", "We couldn’t verify your Google identity. Try again."],
  ["email", "Choose a verified Gmail or Google Workspace account."],
  ["existing", "An account with this email already exists. Sign in to your existing account."],
  ["unlinked", "We couldn’t sign you in with this Google account. If you’re new to HRMS Cloud, use Sign up."],
]);

function subscribeToCallback(update: () => void) {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
}

function getCallbackFeedback() {
  return googleFeedback.get(new URLSearchParams(window.location.hash.slice(1)).get("google") ?? "") ?? "";
}

const googleEndpoints = {
  signup: "/auth/google/signup",
  "more-options": "/auth/google/signup?entry=more-options",
  "sign-in": "/auth/google/sign-in",
  "sign-in-more-options": "/auth/google/sign-in?entry=more-options",
};

export function useGoogleAuth(onStatus: (message: string) => void, entry: keyof typeof googleEndpoints = "signup") {
  const action = entry.startsWith("sign-in") ? "sign-in" : "signup";
  const [googlePending, setGooglePending] = useState(false);
  const googleInProgress = useRef(false);
  const callbackFeedback = useSyncExternalStore(subscribeToCallback, getCallbackFeedback, () => "");

  useEffect(() => {
    function resetAfterBack(event: PageTransitionEvent) {
      if (!event.persisted || !googleInProgress.current) return;
      googleInProgress.current = false;
      setGooglePending(false);
      onStatus("");
    }
    window.addEventListener("pageshow", resetAfterBack);
    return () => window.removeEventListener("pageshow", resetAfterBack);
  }, [onStatus]);

  async function startGoogleAuth() {
    if (googleInProgress.current) return;
    googleInProgress.current = true;
    setGooglePending(true);
    onStatus("Opening Google…");
    try {
      const response = await postAccountRequest(googleEndpoints[entry]);
      if (!response.ok) {
        const feedback = await emailVerificationError(response, `Couldn’t start Google ${action}. Try again.`);
        onStatus(feedback.message);
      } else {
        const result = await response.json();
        const url = new URL(result.data.authorizationUrl);
        if (url.origin !== "https://accounts.google.com" || url.pathname !== "/o/oauth2/v2/auth") throw new Error("Unexpected authorization URL");
        window.location.assign(url.href);
        return;
      }
    } catch {
      onStatus(`Couldn’t start Google ${action}. Check your connection and try again.`);
    }
    googleInProgress.current = false;
    setGooglePending(false);
  }

  return { startGoogleAuth, googlePending, callbackFeedback };
}
