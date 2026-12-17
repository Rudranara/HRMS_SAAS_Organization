"use client";

import { twoFactorRequiredPath } from "./sign-in-flow";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");

export type Profile = {
  firstName: string | null;
  lastName: string | null;
  email: string;
  organization: { name: string; industry: string | null; country: string | null; timeZone: string | null; currency: string | null; departmentReviewVersion: number; departmentsReviewed: boolean; designationReviewVersion: number; employmentTypeReviewVersion: number; setupStatus: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETE" };
};
type AccountSession =
  | { profile: Profile; redirect?: never }
  | { profile?: never; redirect: "/sign-in" | "/onboarding" | typeof twoFactorRequiredPath };

const sessionLock = "hrms-account-session";
let refreshInProgress: Promise<boolean> | undefined;

function fetchProfile(baseUrl: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(10_000);
  return fetch(`${baseUrl}/onboarding/profile`, {
    credentials: "include",
    cache: "no-store",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}

function renewSession(baseUrl: string) {
  async function refresh() {
    // Another tab may have renewed the cookies while this tab waited for the lock.
    const profile = await fetchProfile(baseUrl);
    if (profile.status !== 401) return true;

    const response = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401) return false;
    if (!response.ok) throw new Error("Account session temporarily unavailable");
    return true;
  }

  if (!refreshInProgress) {
    const request = navigator.locks ? navigator.locks.request(sessionLock, refresh) : refresh();
    refreshInProgress = Promise.resolve(request)
      .finally(() => { refreshInProgress = undefined; });
  }
  return refreshInProgress;
}

export async function loadAccountSession(signal: AbortSignal): Promise<AccountSession> {
  if (!apiUrl) throw new Error("Account service unavailable");
  let response = await fetchProfile(apiUrl, signal);
  if (response.status === 401 && await renewSession(apiUrl)) response = await fetchProfile(apiUrl, signal);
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

export function requestWorkLocations(init: RequestInit = {}, id?: string) {
  return requestWorkspaceResource(`work-locations${id ? `/${encodeURIComponent(id)}` : ""}`, init);
}

export async function saveOrganizationSetup(): Promise<Pick<Profile["organization"], "setupStatus" | "departmentsReviewed" | "designationReviewVersion" | "employmentTypeReviewVersion">> {
  const response = await requestWorkspaceResource("organization-setup", { method: "POST" });
  if (!response.ok) throw new Error("Couldn’t save organization setup.");
  return (await response.json()).data;
}

export function requestClassification(kind: "departments" | "designations" | "employmentTypes", init: RequestInit = {}) {
  return requestWorkspaceResource(kind, init);
}

export function requestBranches(init: RequestInit = {}, id?: string) {
  return requestWorkspaceResource(`branches${id ? `/${encodeURIComponent(id)}` : ""}`, init);
}

async function requestWorkspaceResource(path: string, init: RequestInit) {
  if (!apiUrl) throw new Error("Account service unavailable");
  const request = () => fetch(`${apiUrl}/onboarding/profile/${path}`, {
    ...init, credentials: "include", cache: "no-store",
    signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
  });
  let response = await request();
  if (response.status === 401 && await renewSession(apiUrl)) response = await request();
  return response;
}

export async function signOutAccount() {
  if (!apiUrl) throw new Error("Account service unavailable");
  async function logout() {
    const response = await fetch(`${apiUrl}/onboarding/logout`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Sign-out failed");
  }
  if (navigator.locks) return navigator.locks.request(sessionLock, logout);
  await refreshInProgress?.catch(() => undefined);
  await logout();
}
