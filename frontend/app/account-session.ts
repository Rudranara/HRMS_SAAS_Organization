"use client";

import { twoFactorRequiredPath } from "./sign-in-flow";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");

export type Profile = {
  firstName: string | null;
  lastName: string | null;
  email: string;
  organization: { name: string; industry: string | null; country: string | null; timeZone: string | null; currency: string | null };
};
type AccountSession =
  | { profile: Profile; redirect?: never }
  | { profile?: never; redirect: "/sign-in" | "/onboarding" | typeof twoFactorRequiredPath };

export async function loadAccountSession(signal: AbortSignal): Promise<AccountSession> {
  if (!apiUrl) throw new Error("Account service unavailable");
  const response = await fetch(`${apiUrl}/onboarding/profile`, {
    credentials: "include",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  if (response.status === 401) return { redirect: "/sign-in" };
  if (response.status === 403) {
    const { code } = await response.json();
    if (code === "WORKSPACE_REQUIRED") return { redirect: "/onboarding" };
    if (code === "TWO_FACTOR_SETUP_REQUIRED") return { redirect: twoFactorRequiredPath };
  }
  if (!response.ok) throw new Error("Account service unavailable");
  const { data }: { data: Profile } = await response.json();
  return { profile: data };
}

export async function signOutAccount() {
  if (!apiUrl) throw new Error("Account service unavailable");
  const response = await fetch(`${apiUrl}/onboarding/logout`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Sign-out failed");
}
