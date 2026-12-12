export const passkeyApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");

export type SignInMethodAvailability = { data: {
  passkeyOnly: boolean;
  hasPasskey: boolean;
  emailUnavailable?: boolean;
} };

export class PasskeyRequestError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super("Passkey request failed");
  }
}

export async function passkeyRequest<T>(path: string, signal: AbortSignal, body?: object): Promise<T> {
  if (!passkeyApiUrl) throw new PasskeyRequestError(503);
  const response = await fetch(`${passkeyApiUrl}${path}`, {
    credentials: "include",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    ...(body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success !== true) throw new PasskeyRequestError(response.status, result?.code);
  return result as T;
}

export function passkeyFeedback(error: unknown, registration = false) {
  if (error instanceof PasskeyRequestError) {
    if (error.status === 401) return "Your session expired. Sign in again to continue.";
    if (error.code === "PASSKEY_UNAVAILABLE") return "The account used for this sign-in has no registered passkey.";
    if (error.code === "PASSKEY_REAUTH_REQUIRED") return "Sign in again to authorize passkey setup.";
    if (error.code === "PASSKEY_WORKSPACE_REQUIRED") return "Set up your workspace before adding a passkey.";
    if (error.code === "SIGN_IN_PASSKEY_REQUIRED") return "Use a registered passkey to continue signing in.";
    if (error.code === "PASSKEY_ALREADY_REGISTERED") return "This passkey has already been added.";
    if (error.status === 429) return "Too many attempts. Wait before trying again.";
    if (error.status === 409 || error.status === 410) return "This attempt is no longer available. Start a new attempt.";
    if (error.status >= 500) return "Passkeys are temporarily unavailable. Try again later.";
  }
  return registration
    ? "Couldn’t create the passkey. If you closed the dialog, you can try again."
    : "Couldn’t verify a passkey. Try again or use another method.";
}
