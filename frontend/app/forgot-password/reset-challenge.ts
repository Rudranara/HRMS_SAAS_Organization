import { postAccountRequest } from "../sign-up/email-verification";

const storageKey = "hrms.password-reset.verification";
const storageEvent = "hrms:password-reset-verification";
let completed = false;

export function markPasswordResetComplete() {
  completed = true;
}

export function isPasswordResetComplete() {
  return completed;
}

export type ResetChallenge = { id: string; maskedEmail: string; resendAt: number };

export function postResetRequest(path: string, body?: object): Promise<Response> {
  return postAccountRequest(`/password-reset/email${path}`, body);
}

export function writeResetChallenge(challenge: ResetChallenge | null) {
  if (challenge) {
    completed = false;
    window.sessionStorage.setItem(storageKey, JSON.stringify(challenge));
  }
  else window.sessionStorage.removeItem(storageKey);
  window.dispatchEvent(new Event(storageEvent));
}

export function readResetChallenge(): string {
  try {
    return window.sessionStorage.getItem(storageKey) ?? "";
  } catch {
    return "";
  }
}

export function subscribeToResetChallenge(onChange: () => void) {
  window.addEventListener(storageEvent, onChange);
  return () => window.removeEventListener(storageEvent, onChange);
}

export function parseResetChallenge(data: unknown): ResetChallenge | null {
  if (!data || typeof data !== "object" || !("id" in data) || !("maskedEmail" in data) || !("resendAt" in data)) return null;
  const { id, maskedEmail, resendAt } = data;
  if (typeof id !== "string" || !/^[a-f\d-]{36}$/i.test(id) || typeof maskedEmail !== "string" || typeof resendAt !== "number" || !Number.isFinite(resendAt)) return null;
  return { id, maskedEmail, resendAt };
}

export function decodeResetChallenge(raw: string | null) {
  if (!raw) return null;
  try {
    return parseResetChallenge(JSON.parse(raw));
  } catch {
    return null;
  }
}
