"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { focusClass } from "@/components/account-ui";
import { OverviewProfile, useOverviewProfile } from "./overview-profile";
import { WorkspaceIcon, type WorkspaceIconName } from "./workspace-icon";

const navigation: { label: string; icon: WorkspaceIconName; items: string[] }[] = [
  { label: "Organization", icon: "building", items: ["Branches", "Work Locations", "Departments", "Designations"] },
  { label: "Workforce", icon: "users", items: ["Employees", "Onboarding", "Approvals", "Tasks"] },
  { label: "Time & Attendance", icon: "clock", items: ["Attendance", "Shifts", "Leave", "Overtime", "Holidays"] },
  { label: "Payroll & Benefits", icon: "wallet", items: ["Payroll", "Benefits"] },
  { label: "Assets", icon: "box", items: ["Asset inventory"] },
  { label: "Documents", icon: "files", items: ["Document library"] },
  { label: "Communication", icon: "megaphone", items: ["Announcements"] },
  { label: "Reports", icon: "chart", items: ["Workspace reports"] },
  { label: "Subscription", icon: "card", items: ["View plans"] },
  { label: "Administration", icon: "shield", items: ["Workspace settings"] },
];

export const workspaceActionClass = `inline-flex min-h-8 items-center gap-2 rounded-md border border-[#eaeaea] bg-[#f8f8f8] px-3 py-1.5 text-[13px] font-medium hover:bg-[#ededed] disabled:cursor-not-allowed disabled:opacity-55 ${focusClass}`;

function Brand({ organization }: { organization?: string }) {
  return (
    <Link href="/overview" className={`flex min-w-0 items-center gap-2 rounded-sm ${focusClass}`}>
      <svg aria-hidden="true" viewBox="0 0 28 28" fill="currentColor" className="size-7 shrink-0 text-[#006b55]">
        <path d="M14 0a14 14 0 1 0 0 28v-6.85A7.15 7.15 0 1 1 21.15 14H28A14 14 0 0 0 14 0ZM17.5 17.5H28V28H17.5z" />
      </svg>
      <span className="min-w-0 leading-tight">
        <span className="block text-sm font-medium">HRMS Cloud</span>
        {organization && <span className="block truncate text-xs text-[#737373]">{organization}</span>}
      </span>
    </Link>
  );
}

export type WorkspaceContent = {
  query: string;
  openSupport: () => Promise<void>;
  supportPending: boolean;
  supportStatus: string;
};

export function WorkspaceShell({ section, children }: {
  section: "overview" | "organization-setup" | "work-schedules" | "attendance-setup";
  children: (content: WorkspaceContent) => ReactNode;
}) {
  const { organization } = useOverviewProfile();
  const [query, setQuery] = useState("");
  const [supportStatus, setSupportStatus] = useState("");
  const [supportPending, setSupportPending] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const plans = useRef<HTMLDialogElement>(null);
  const orbit = useRef<HTMLDialogElement>(null);

  const notifications = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.key !== "k" && event.key !== "K") || (!event.ctrlKey && !event.metaKey)) return;
      event.preventDefault();
      search.current?.focus();
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  async function openSupport() {
    setSupportPending(true);
    setSupportStatus("");
    try {
      const api = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
      if (api) {
        const response = await fetch(`${api}/onboarding/support`, { signal: AbortSignal.timeout(5000) });
        const { data } = await response.json();
        if (response.ok && typeof data?.url === "string" && /^https?:\/\//i.test(data.url)) {
          window.location.assign(data.url);
          return;
        }
      }
    } catch {
      // Use the local support message if the support link cannot be loaded.
    } finally {
      setSupportPending(false);
    }
    setSupportStatus("Contact your workspace administrator for help.");
  }

  return (
    <div className="min-h-dvh bg-[#f6f6f6] text-[#292929]">
      <header className="sticky top-0 z-20">
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-linear-to-r from-[#121615] to-[#002f25] px-4 py-2 text-[13px] leading-5 text-white sm:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-3">
              <WorkspaceIcon name="clock" />
              <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs leading-5 font-medium">30 days left</span>
            </span>
            <p>Subscribe during your trial and <strong className="font-semibold">save 25%.</strong></p>
          </div>
          <button type="button" onClick={() => plans.current?.showModal()} className={`ml-auto inline-flex min-h-8 shrink-0 items-center gap-2 rounded-md bg-white px-3 font-medium text-[#242424] hover:bg-[#f1f1f1] ${focusClass}`}>
            View plans <WorkspaceIcon name="arrow" />
          </button>
        </div>

        <div className="flex min-h-16 flex-wrap items-center gap-3 border-b border-[#ebebeb] bg-white px-4 py-2 lg:px-0">
          <div className="min-w-0 flex-1 lg:flex-none lg:w-60 lg:px-4"><Brand organization={organization?.name} /></div>
          <div className="hidden items-center gap-2 text-[13px] text-[#565656] lg:flex lg:pl-3">
            Workspace <WorkspaceIcon name="right" className="size-3" />
            {section === "work-schedules" || section === "attendance-setup" ? (
              <>
                <Link href="/overview" className={`rounded-sm hover:underline ${focusClass}`}>Getting started</Link>
                <WorkspaceIcon name="right" className="size-3" />
                <span aria-current="page" className="text-[#242424]">{section === "work-schedules" ? "Work schedule setup" : "Attendance setup"}</span>
              </>
            ) : <span className="text-[#242424]">Getting started</span>}
          </div>
          <label className="order-last flex min-h-9 w-full items-center gap-2 rounded-lg border border-[#dedede] bg-[#f8f8f8] px-2.5 text-[#666] focus-within:ring-2 focus-within:ring-[#007861] sm:order-none sm:ml-auto sm:w-60 lg:mr-0">
            <WorkspaceIcon name="search" />
            <span className="sr-only">Search workspace setup</span>
            <input ref={search} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search…" className="min-w-0 flex-1 bg-transparent text-xs text-[#292929] outline-none" />
            <kbd className="hidden rounded border border-[#dedede] bg-white px-1.5 py-0.5 text-[11px] sm:inline">Ctrl + K</kbd>
          </label>
          <button type="button" aria-label="Notifications" aria-haspopup="dialog" onClick={() => notifications.current?.showModal()} className={`grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-[#dedede] bg-white text-[#656565] hover:bg-[#f5f5f5] lg:mr-6 ${focusClass}`}>
            <WorkspaceIcon name="bell" className="size-[18px]" />
          </button>
          <div className="lg:hidden"><OverviewProfile compact /></div>
        </div>
      </header>

      <div className="grid lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="sticky top-28 z-10 hidden h-[calc(100dvh-7rem)] flex-col self-start border-r border-[#ebebeb] bg-white lg:flex">
          <nav aria-label="Workspace navigation" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-y-contain px-4 py-2 text-[13px]">
            <Link href="/overview" aria-current={section === "overview" ? "page" : undefined} className={`flex min-h-8 items-center gap-2 rounded-md bg-[#efefef] px-2 font-medium ${focusClass}`}>
              <WorkspaceIcon name="overview" className="size-4 shrink-0" /> Overview
            </Link>
            <div aria-disabled="true" className="flex min-h-8 items-center gap-2 px-2">
              <WorkspaceIcon name="activity" className="size-4 shrink-0" /> Activity
            </div>
            {navigation.map(({ label, icon, items }) => (
              <details key={label} className="group">
                <summary className={`flex min-h-8 cursor-pointer list-none items-center gap-2 rounded-md px-2 hover:bg-[#f5f5f5] [&::-webkit-details-marker]:hidden ${focusClass}`}>
                  <WorkspaceIcon name={icon} className="size-4 shrink-0" />
                  <span className="flex-1">{label}</span>
                  <WorkspaceIcon name="chevron" className="size-4 shrink-0 text-[#565656] group-open:rotate-180" />
                </summary>
                <ul className="space-y-0.5 pl-7 text-xs">
                  {items.map((item) => (
                    <li key={item}>
                      {item === "View plans" ? (
                        <button type="button" onClick={() => plans.current?.showModal()} className={`flex min-h-8 w-full items-center rounded-md px-2 text-left hover:bg-[#f5f5f5] ${focusClass}`}>
                          {item}
                        </button>
                      ) : <span aria-disabled="true" title="Coming soon" className="flex min-h-8 items-center px-2 text-[#454545]">{item}</span>}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </nav>
          <div className="shrink-0 border-t border-[#ededed] bg-white px-3 py-2.5"><OverviewProfile /></div>
        </aside>

        <main className="mx-auto w-full max-w-[71rem] min-w-0 px-4 pt-6 pb-[calc(4rem+env(safe-area-inset-bottom))] sm:px-6">
          {children({ query, openSupport, supportPending, supportStatus })}
        </main>
      </div>

      <button
        type="button"
        aria-label="Ask Orbit"
        aria-haspopup="dialog"
        onClick={() => orbit.current?.showModal()}
        className={`fixed right-[env(safe-area-inset-right)] bottom-[env(safe-area-inset-bottom)] z-30 w-[152px] cursor-pointer rounded-full hover:brightness-110 hover:drop-shadow-[0_4px_8px_rgba(0,107,85,0.4)] motion-safe:transition motion-safe:duration-200 motion-safe:ease-out motion-safe:hover:-translate-y-1 motion-safe:hover:scale-105 motion-safe:active:scale-100 ${focusClass}`}
      >
        <Image src="/Floating%20Launcher.png" alt="" width={173} height={88} unoptimized className="block h-auto w-full" />
      </button>

      <dialog
        ref={orbit}
        aria-labelledby="orbit-title"
        className="fixed inset-auto right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(4rem+env(safe-area-inset-bottom))] m-0 w-[calc(100%_-_2rem)] max-w-sm rounded-xl border border-[#ededed] bg-white p-5 shadow-lg backdrop:bg-black/20"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="orbit-title" className="text-lg font-semibold">Ask Orbit</h2>
          <form method="dialog"><button className={workspaceActionClass}>Close</button></form>
        </div>
        <p className="mt-2 text-sm text-[#656565]">AI chat is coming soon. For workspace setup help, visit the Help Center.</p>
        <button type="button" disabled={supportPending} onClick={() => void openSupport()} className={`mt-4 ${workspaceActionClass}`}>
          {supportPending ? "Opening…" : "Visit Help Center"} <WorkspaceIcon name="external" />
        </button>
        {supportStatus && <p role="status" className="mt-2 text-xs text-[#656565]">{supportStatus}</p>}
      </dialog>

      <dialog ref={plans} aria-labelledby="workspace-plans-title" className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-md rounded-xl border border-[#ededed] bg-white p-6 backdrop:bg-black/40">
        <h2 id="workspace-plans-title" className="text-lg font-semibold">Subscription plans</h2>
        <p className="mt-2 text-sm text-[#656565]">The trial banner is a preview. Subscription plans are coming soon.</p>
        <form method="dialog" className="mt-6 flex justify-end"><button className={workspaceActionClass}>Close</button></form>
      </dialog>

      <dialog ref={notifications} aria-labelledby="notifications-title" className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-xl border border-[#ededed] bg-white p-6 backdrop:bg-black/40">
        <h2 id="notifications-title" className="text-lg font-semibold">Notifications</h2>
        <p className="mt-2 text-sm text-[#656565]">No notifications to display.</p>
        <form method="dialog" className="mt-6 flex justify-end"><button className={workspaceActionClass}>Close</button></form>
      </dialog>
    </div>
  );
}
