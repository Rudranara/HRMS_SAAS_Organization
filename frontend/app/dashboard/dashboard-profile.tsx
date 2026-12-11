"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { focusClass, textActionClass } from "@/components/account-ui";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");

type Profile = { firstName: string | null; lastName: string | null; email: string };
type ProfileState =
  | { status: "loading" | "signed-out" | "unavailable" }
  | { status: "loaded"; account: Profile };

const ProfileContext = createContext<Profile | null>(null);

export function DashboardGate({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<ProfileState>({ status: apiUrl ? "loading" : "unavailable" });

  useEffect(() => {
    if (!apiUrl) return;
    const controller = new AbortController();

    async function loadProfile() {
      try {
        const response = await fetch(`${apiUrl}/onboarding/profile`, {
          credentials: "include",
          cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
        });
        if (response.status === 401) {
          setProfile({ status: "signed-out" });
          return;
        }
        if (!response.ok) throw new Error("Account profile unavailable");
        const result: { data: Profile } = await response.json();
        if (!controller.signal.aborted) setProfile({ status: "loaded", account: result.data });
      } catch {
        if (!controller.signal.aborted) setProfile({ status: "unavailable" });
      }
    }

    void loadProfile();
    return () => controller.abort();
  }, []);

  if (profile.status === "loaded") {
    return <ProfileContext.Provider value={profile.account}>{children}</ProfileContext.Provider>;
  }
  return (
    <main className="grid min-h-dvh place-content-center bg-[#f7f8f8] text-[#2d2e2e]">
      {profile.status === "signed-out" ? (
        <Link href="/sign-in" className={textActionClass}>Sign in to view your dashboard</Link>
      ) : (
        <p role="status">{profile.status === "loading" ? "Loading your dashboard…" : "Dashboard is temporarily unavailable."}</p>
      )}
    </main>
  );
}

export function DashboardProfile() {
  const router = useRouter();
  const account = useContext(ProfileContext);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const logoutDialog = useRef<HTMLDialogElement>(null);

  async function logOut() {
    if (!apiUrl || loggingOut) return;
    setLoggingOut(true);
    setLogoutError("");
    try {
      const response = await fetch(`${apiUrl}/onboarding/logout`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Logout failed");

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
        className="relative z-10 min-w-0"
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !event.currentTarget.open) return;
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }}
      >
        <summary
          aria-label="Account profile"
          className={`flex cursor-pointer list-none items-center gap-2 rounded-lg p-1 pr-2 hover:bg-[#f7f8f8] [&::-webkit-details-marker]:hidden ${focusClass}`}
        >
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-[#e7f4ef] text-xs font-semibold text-[#006b56]">
            {initials || (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="size-4">
                <circle cx="12" cy="8" r="3" />
                <path d="M5 20a7 7 0 0 1 14 0" />
              </svg>
            )}
          </span>
          <span className="hidden max-w-40 truncate text-sm font-medium sm:block">{name}</span>
          <span aria-hidden="true" className="mb-1 size-1.5 rotate-45 border-r border-b border-[#565656]" />
        </summary>

        <div className="absolute top-full right-0 mt-2 w-64 max-w-[calc(100vw-2.5rem)] rounded-lg border border-[#e5e7e6] bg-white p-4 text-sm shadow-sm">
          {account ? (
            <>
              <p className="font-semibold break-words">{names.length ? name : "Account profile"}</p>
              <p className="mt-1 text-xs break-words text-[#565656]">{account.email}</p>
              <div className="mt-3 border-t border-[#e5e7e6] pt-2">
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => {
                    setLogoutError("");
                    logoutDialog.current?.showModal();
                  }}
                  className={`w-full cursor-pointer rounded-md px-2 py-2 text-left font-medium text-[#9e2a29] hover:bg-[#faf2f2] disabled:cursor-wait disabled:opacity-60 ${focusClass}`}
                >
                  {loggingOut ? "Logging out…" : "Log out"}
                </button>
              </div>
            </>
          ) : null}
        </div>
      </details>
      <dialog
        ref={logoutDialog}
        aria-labelledby="logout-heading"
        onCancel={(event) => {
          if (loggingOut) event.preventDefault();
        }}
        className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-xl border border-[#e5e7e6] bg-white p-6 text-[#2d2e2e] shadow-lg backdrop:bg-black/40"
      >
        <h2 id="logout-heading" className="text-lg font-semibold leading-6">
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
