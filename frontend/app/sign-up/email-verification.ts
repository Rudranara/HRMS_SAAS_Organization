import { useEffect, useRef, useState } from "react";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
const storageKey = "hrms.signup.email-verification";
const storageEvent = "hrms:email-verification";

export type EmailChallenge = { id: string; email: string; delivery?: "sandbox" | "email"; requestId?: string };

export function parseChallenge(value: unknown): EmailChallenge | null {
  if (!value || typeof value !== "object" || !("id" in value) || !("email" in value)) return null;
  const { id, email } = value;
  if (typeof id !== "string" || !/^[a-f\d-]{36}$/i.test(id) || typeof email !== "string" || !email) return null;
  const delivery = "delivery" in value && (value.delivery === "sandbox" || value.delivery === "email")
    ? value.delivery
    : undefined;
  const requestId = "requestId" in value && typeof value.requestId === "string" ? value.requestId : undefined;
  return { id, email, delivery, requestId };
}

export function withDeliveryReference(challenge: EmailChallenge, response: Response): EmailChallenge {
  const delivery = response.headers.get("X-Email-Delivery");
  return {
    ...challenge,
    delivery: delivery === "sandbox" || delivery === "email" ? delivery : challenge.delivery,
    requestId: response.headers.get("X-Request-ID") ?? undefined,
  };
}

export function readStoredChallenge(): string {
  try {
    return window.sessionStorage.getItem(storageKey) ?? "";
  } catch {
    return "";
  }
}

export function subscribeToChallenge(onChange: () => void) {
  window.addEventListener(storageEvent, onChange);
  return () => window.removeEventListener(storageEvent, onChange);
}

export function storeChallenge(challenge: EmailChallenge | null): void {
  if (challenge) window.sessionStorage.setItem(storageKey, JSON.stringify(challenge));
  else window.sessionStorage.removeItem(storageKey);
  window.dispatchEvent(new Event(storageEvent));
}

export function decodeStoredChallenge(raw: string | null): EmailChallenge | null {
  if (!raw) return null;
  try {
    return parseChallenge(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function postEmailVerification(path: string, body?: object): Promise<Response> {
  return postSignup(`/email${path}`, body);
}

export function postSignup(path: string, body?: object): Promise<Response> {
  return postAccountRequest(`/signup${path}`, body);
}

export async function postAccountRequest(path: string, body?: object): Promise<Response> {
  if (!apiUrl) throw new Error("API URL is missing");
  return fetch(`${apiUrl}${path}`, {
    method: "POST",
    credentials: "include",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(135_000),
  });
}

export async function emailVerificationError(response: Response, fallback: string, { includeRequestId = true } = {}) {
  const body: unknown = await response.json().catch(() => null);
  const message = response.status !== 422 && body && typeof body === "object" && "message" in body && typeof body.message === "string"
    ? body.message
    : fallback;
  const code = body && typeof body === "object" && "code" in body && typeof body.code === "string" ? body.code : undefined;
  const retryAfter = response.headers.get("Retry-After");
  const retryAfterSeconds = retryAfter && /^\d+$/.test(retryAfter) ? Math.min(900, Number(retryAfter)) : 0;
  const requestId = response.headers.get("X-Request-ID");
  return {
    message: includeRequestId && requestId ? `${message} Request ID ${requestId}.` : message,
    code,
    retryAfterSeconds,
  };
}

export function useEmailRetryDelay() {
  const retryUntil = useRef(0);
  const [retrySeconds, setRetrySeconds] = useState(0);
  const retryActive = retrySeconds > 0;

  useEffect(() => {
    if (!retryActive) return;
    const timer = window.setInterval(() => setRetrySeconds(Math.max(0, Math.ceil((retryUntil.current - Date.now()) / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, [retryActive]);

  function waitBeforeRetry(seconds: number) {
    retryUntil.current = Date.now() + seconds * 1000;
    setRetrySeconds(seconds);
  }

  return { retrySeconds, waitBeforeRetry };
}

