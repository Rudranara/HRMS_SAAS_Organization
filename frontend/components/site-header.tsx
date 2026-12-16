"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { loadAccountSession, type Profile } from "../app/account-session";
import { overviewPath } from "../app/sign-in-flow";

export function SiteHeader() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let request: AbortController | undefined;

    function checkSession() {
      request?.abort();
      const controller = new AbortController();
      request = controller;

      void loadAccountSession(controller.signal).then((session) => {
        if (!controller.signal.aborted) setProfile(session.profile ?? null);
      }).catch(() => {
        if (!controller.signal.aborted) setProfile(null);
      }).finally(() => {
        if (!controller.signal.aborted) setChecking(false);
      });
    }

    function checkRestoredPage(event: PageTransitionEvent) {
      if (event.persisted) checkSession();
    }

    function checkVisiblePage() {
      if (document.visibilityState === "visible") checkSession();
    }

    checkSession();
    window.addEventListener("pageshow", checkRestoredPage);
    document.addEventListener("visibilitychange", checkVisiblePage);
    return () => {
      request?.abort();
      window.removeEventListener("pageshow", checkRestoredPage);
      document.removeEventListener("visibilitychange", checkVisiblePage);
    };
  }, []);

  const name = profile?.firstName?.trim() || profile?.lastName?.trim() || profile?.email || "";
  const initial = Array.from(name)[0]?.toUpperCase();

  return (
    <header className="border-b border-neutral-200">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4 sm:px-8 lg:px-12">
        <span className="text-lg font-semibold tracking-tight">
          Organization HRMS
        </span>
        {checking ? (
          <span aria-hidden="true" className="size-11 shrink-0" />
        ) : profile ? (
          <Link
            href={overviewPath}
            prefetch={false}
            aria-label={`Open workspace for ${name}`}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-sm font-semibold text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neutral-900"
          >
            <span aria-hidden="true">{initial}</span>
          </Link>
        ) : (
          <Link
            href="/sign-in"
            prefetch={false}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md bg-neutral-900 px-5 text-sm font-semibold text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neutral-900"
          >
            Sign in
          </Link>
        )}
      </div>
    </header>
  );
}
