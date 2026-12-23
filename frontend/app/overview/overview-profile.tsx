"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { focusClass } from "@/components/account-ui";
import { loadAccountSession, saveAttendanceSetup, saveOrganizationSetup, signOutAccount, type Profile } from "../account-session";
import { WorkspaceIcon } from "./workspace-icon";

type ProfileState =
  | { status: "loading" | "unavailable" }
  | { status: "loaded"; account: Profile };

const ProfileContext = createContext<ProfileState | null>(null);
const SaveSetupContext = createContext<(() => Promise<void>) | null>(null);
const ScheduleProgressContext = createContext<((organizationId: string, version: number) => void) | null>(null);
const SaveAttendanceContext = createContext<typeof saveAttendanceSetup | null>(null);

export function useSaveAttendanceSetup() {
  const save = useContext(SaveAttendanceContext);
  if (!save) throw new Error("Attendance setup requires a profile provider");
  return save;
}

export function useSaveOrganizationSetup() {
  const save = useContext(SaveSetupContext);
  if (!save) throw new Error("Organization setup requires a profile provider");
  return save;
}

export function useUpdateScheduleProgress() {
  const update = useContext(ScheduleProgressContext);
  if (!update) throw new Error("Work schedule progress requires a profile provider");
  return update;
}

export function OverviewProfileProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [profile, setProfile] = useState<ProfileState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (!event.persisted) return;
      setProfile({ status: "loading" });
      setAttempt((count) => count + 1);
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    let loading = false;
    async function loadProfile(background = false) {
      if (loading) return;
      loading = true;
      try {
        const session = await loadAccountSession(controller.signal);
        if (controller.signal.aborted) return;
        if (session.redirect) {
          router.replace(session.redirect);
        } else {
          const account = session.profile;
          setProfile((current) => current.status === "loaded" && current.account.organization.id === account.organization.id
            ? { status: "loaded", account: { ...account, organization: {
              ...account.organization,
              workScheduleVersion: Math.max(current.account.organization.workScheduleVersion, account.organization.workScheduleVersion),
              attendanceSetupCompleted: current.account.organization.attendanceSetupCompleted || account.organization.attendanceSetupCompleted,
            } } }
            : { status: "loaded", account });
        }
      } catch {
        if (!background && !controller.signal.aborted) setProfile({ status: "unavailable" });
      } finally {
        loading = false;
      }
    }

    function checkVisibleSession() {
      if (document.visibilityState === "visible") void loadProfile(true);
    }

    void loadProfile();
    const timer = window.setInterval(checkVisibleSession, 60 * 60_000);
    document.addEventListener("visibilitychange", checkVisibleSession);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkVisibleSession);
    };
  }, [attempt, router]);

  async function saveSetup() {
    const progress = await saveOrganizationSetup();
    setProfile((current) => current.status === "loaded" ? { status: "loaded", account: {
      ...current.account, organization: { ...current.account.organization, ...progress },
    } } : current);
  }

  const updateScheduleProgress = useCallback((organizationId: string, version: number) => {
    setProfile((current) => current.status === "loaded" && current.account.organization.id === organizationId
      && version > current.account.organization.workScheduleVersion
      ? { status: "loaded", account: { ...current.account, organization: { ...current.account.organization, workScheduleVersion: version } } }
      : current);
  }, []);

  async function saveAttendance(organizationId: string, version: number) {
    await saveAttendanceSetup(organizationId, version);
    setProfile((current) => current.status === "loaded" && current.account.organization.id === organizationId
      ? { status: "loaded", account: { ...current.account, organization: { ...current.account.organization, attendanceSetupCompleted: true } } }
      : current);
  }

  return (
    <ProfileContext.Provider value={profile}>
      <SaveSetupContext.Provider value={saveSetup}>
        <ScheduleProgressContext.Provider value={updateScheduleProgress}>
          <SaveAttendanceContext.Provider value={saveAttendance}>{children}</SaveAttendanceContext.Provider>
        </ScheduleProgressContext.Provider>
      </SaveSetupContext.Provider>
    </ProfileContext.Provider>
  );
}

export function OverviewGate({ children }: { children: ReactNode }) {
  const profile = useContext(ProfileContext);
  if (!profile) throw new Error("Overview requires a profile provider");
  if (profile.status === "loaded") return children;

  return (
    <main className="grid min-h-dvh place-content-center bg-[#f7f8f8] text-[#2d2e2e]">
      <p role="status">{profile.status === "loading" ? "Loading your overview…" : "Overview is temporarily unavailable."}</p>
    </main>
  );
}

export function useLoadedOverviewProfile() {
  const profile = useContext(ProfileContext);
  return profile?.status === "loaded" ? profile.account : undefined;
}

export function useOverviewProfile() {
  const account = useLoadedOverviewProfile();
  if (!account) throw new Error("Overview requires an account session");
  return account;
}

export function OverviewProfile({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const account = useOverviewProfile();
  const logoutHeading = useId();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const profileMenu = useRef<HTMLDetailsElement>(null);
  const profileTrigger = useRef<HTMLElement>(null);
  const logoutDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    function closeOnOutsideClick(event: MouseEvent) {
      const menu = profileMenu.current;
      if (menu?.open && !event.composedPath().includes(menu)) menu.open = false;
    }

    document.addEventListener("click", closeOnOutsideClick, true);
    return () => document.removeEventListener("click", closeOnOutsideClick, true);
  }, []);

  async function logOut() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError("");
    try {
      await signOutAccount();

      logoutDialog.current?.close();
      router.replace("/sign-in");
    } catch {
      setLogoutError("Couldn’t log out. Try again.");
    } finally {
      setLoggingOut(false);
    }
  }

  const names = [account?.firstName?.trim(), account?.lastName?.trim()].filter(Boolean);
  const name = names.join(" ") || account?.email || "Profile";
  const initials = (names.length ? names.map((part) => Array.from(part ?? "")[0]).join("") : account?.email.charAt(0))?.toUpperCase();

  return (
    <>
      <details
        ref={profileMenu}
        className="relative z-10 min-w-0"
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !event.currentTarget.open) return;
          event.currentTarget.open = false;
          profileTrigger.current?.focus();
        }}
      >
        <summary
          ref={profileTrigger}
          aria-label="Account profile"
          className={`flex cursor-pointer list-none items-center gap-2.5 rounded-md p-1 text-sm hover:bg-[#f5f5f5] [&::-webkit-details-marker]:hidden ${compact ? "w-auto" : "w-full"} ${focusClass}`}
        >
          <span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-full text-xs font-medium ${compact ? "bg-[#e7f4ef] text-[#006b56]" : "bg-[#efefef] text-[#565656]"}`}>
            {initials || (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="size-4">
                <circle cx="12" cy="8" r="3" />
                <path d="M5 20a7 7 0 0 1 14 0" />
              </svg>
            )}
          </span>
          {!compact && <span className="min-w-0 flex-1 text-left">
            <span className="block truncate text-sm font-medium">{name}</span>
            <span className="block truncate text-xs text-[#656565]">{account.email}</span>
          </span>}
          <WorkspaceIcon name="chevrons" className="size-4 shrink-0 text-[#565656]" />
        </summary>

        <div className={`absolute rounded-lg border border-[#e5e7e6] bg-white p-1 text-sm shadow-sm ${compact ? "top-full right-0 mt-2 w-32" : "bottom-full inset-x-0 mb-1"}`}>
          <button
            type="button"
            onClick={() => {
              if (profileMenu.current) profileMenu.current.open = false;
              profileTrigger.current?.focus();
              setLogoutError("");
              logoutDialog.current?.showModal();
            }}
            className={`w-full cursor-pointer rounded-md px-2.5 py-1.5 text-left font-medium text-[#9e2a29] hover:bg-[#faf2f2] ${focusClass}`}
          >
            Log out
          </button>
        </div>
      </details>
      <dialog
        ref={logoutDialog}
        aria-labelledby={logoutHeading}
        onCancel={(event) => {
          if (loggingOut) event.preventDefault();
        }}
        className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-xl border border-[#e5e7e6] bg-white p-6 text-[#2d2e2e] shadow-lg backdrop:bg-black/40"
      >
        <h2 id={logoutHeading} className="text-lg font-semibold leading-6">
          Are you sure you want to sign out?
        </h2>
        {logoutError && <p role="alert" className="mt-3 text-sm text-[#9e2a29]">{logoutError}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => logoutDialog.current?.close()}
            className={`min-h-10 cursor-pointer rounded-md border border-[#dedede] px-4 text-sm font-medium hover:bg-[#f7f8f8] disabled:cursor-wait disabled:opacity-60 ${focusClass}`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => void logOut()}
            className={`min-h-10 cursor-pointer rounded-md bg-[#9e2a29] px-4 text-sm font-medium text-white hover:bg-[#82221f] disabled:cursor-wait disabled:opacity-60 ${focusClass}`}
          >
            {loggingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </dialog>
    </>
  );
}
