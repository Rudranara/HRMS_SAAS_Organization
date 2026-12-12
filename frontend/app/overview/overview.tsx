"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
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

const setupTasks = [
  { id: "organization", name: "Set up your organization", description: "Add work locations, departments and designations.", action: "Configure organization" },
  { id: "schedules", name: "Configure work schedules", description: "Define working days, hours and shifts.", action: "Set up schedules" },
  { id: "attendance", name: "Set up attendance", description: "Configure attendance methods and rules.", action: "Set up attendance" },
  { id: "leave", name: "Configure leave policies", description: "Define leave types, entitlements and approval rules.", action: "Set up leave policies" },
  { id: "employees", name: "Add employees", description: "Create or import employee records.", action: "Add employees" },
];

const customization: { icon: WorkspaceIconName; name: string; description: string; action: string }[] = [
  { icon: "mail", name: "Email domain", description: "Send employee notifications from your company email address.", action: "Configure email" },
  { icon: "globe", name: "Custom domain", description: "Let employees access HRMS from your company domain.", action: "Connect domain" },
  { icon: "plug", name: "Integrations", description: "Connect attendance devices and third-party applications.", action: "View integrations" },
  { icon: "import", name: "Data import", description: "Import historical attendance, leave balances, and other HR records.", action: "Import data" },
];

const actionClass = `inline-flex min-h-8 items-center gap-2 rounded-md border border-[#eaeaea] bg-[#f8f8f8] px-3 py-1.5 text-[13px] font-medium hover:bg-[#ededed] disabled:cursor-not-allowed disabled:opacity-55 ${focusClass}`;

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

export function Overview() {
  const { organization } = useOverviewProfile();
  const [query, setQuery] = useState("");
  const [collapsedTasks, setCollapsedTasks] = useState(() => setupTasks.filter(({ id }) => id !== "organization").map(({ id }) => id));
  const [guideOpen, setGuideOpen] = useState(true);
  const [supportStatus, setSupportStatus] = useState("");
  const [supportPending, setSupportPending] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const workspaceDetails = useRef<HTMLDialogElement>(null);
  const plans = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "k" || (!event.ctrlKey && !event.metaKey)) return;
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

  const filter = query.trim().toLowerCase();
  const matchesSearch = ({ name, description }: { name: string; description: string }) => `${name} ${description}`.toLowerCase().includes(filter);
  const visibleTasks = setupTasks.filter(matchesSearch);
  const visibleCards = customization.filter(matchesSearch);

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
            Workspace <WorkspaceIcon name="right" className="size-3" /> <span className="text-[#242424]">Getting started</span>
          </div>
          <label className="order-last flex min-h-9 w-full items-center gap-2 rounded-lg border border-[#dedede] bg-[#f8f8f8] px-2.5 text-[#666] focus-within:ring-2 focus-within:ring-[#007861] sm:order-none sm:ml-auto sm:w-60 lg:mr-6">
            <WorkspaceIcon name="search" />
            <span className="sr-only">Search workspace setup</span>
            <input ref={search} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search…" className="min-w-0 flex-1 bg-transparent text-xs text-[#292929] outline-none" />
            <kbd className="hidden rounded border border-[#dedede] bg-white px-1.5 py-0.5 text-[11px] sm:inline">Ctrl + K</kbd>
          </label>
          <div className="lg:hidden"><OverviewProfile compact /></div>
        </div>
      </header>

      <div className="grid lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="sticky top-28 z-10 hidden h-[calc(100dvh-7rem)] flex-col self-start border-r border-[#ebebeb] bg-white lg:flex">
          <nav aria-label="Workspace navigation" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-y-contain px-4 py-2 text-[13px]">
            <Link href="/overview" aria-current="page" className={`flex min-h-8 items-center gap-2 rounded-md bg-[#efefef] px-2 font-medium ${focusClass}`}>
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

        <main className="mx-auto w-full max-w-[71rem] min-w-0 px-4 pt-6 pb-8 sm:px-6">
          <h1 className="text-xl leading-7 font-semibold">Getting started</h1>
          <p className="mt-1 text-[13px] leading-5 text-[#656565]">Set up your workspace and start managing your workforce.</p>

          {visibleTasks.length > 0 && (
            <section className="mt-4 rounded-xl border border-[#ebebeb] bg-white p-4">
              <h2 className="text-base font-semibold">
                <button type="button" aria-expanded={guideOpen || Boolean(filter)} aria-controls="workspace-setup-tasks" onClick={() => setGuideOpen((open) => !open)} disabled={Boolean(filter)} className={`flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-sm text-left ${focusClass}`}>
                  <span>Setup guide</span>
                  <span className="flex items-center gap-2 text-xs font-normal text-[#656565] sm:gap-3">
                    <span aria-hidden="true" className="size-5 shrink-0 rounded-full border-4 border-[#efefef]" />
                    <span>0 of {setupTasks.length} tasks completed</span>
                    <WorkspaceIcon name="chevron" className={`size-4 shrink-0 ${guideOpen || filter ? "rotate-180" : ""}`} />
                  </span>
                </button>
              </h2>
              <p className="mt-1 text-[13px] leading-5 text-[#656565]">Set up your workspace and start managing your workforce.</p>
              <ul id="workspace-setup-tasks" hidden={!guideOpen && !filter} className="mt-4 space-y-1">
                {visibleTasks.map(({ id, name, description, action }) => {
                  const open = !collapsedTasks.includes(id);
                  return (
                    <li key={id} className={open ? "rounded-md bg-[#f7f7f7]" : undefined}>
                      <button type="button" aria-expanded={open} aria-controls={`setup-${id}`} onClick={() => setCollapsedTasks((tasks) => open ? [...tasks, id] : tasks.filter((task) => task !== id))} className={`flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-[#f7f7f7] ${focusClass}`}>
                        <span aria-hidden="true" className="size-5 shrink-0 rounded-full border border-dashed border-[#777]" />
                        <span className="flex-1">{name}</span>
                        <WorkspaceIcon name="chevron" className={`size-4 text-[#656565] ${open ? "rotate-180" : ""}`} />
                      </button>
                      <div id={`setup-${id}`} hidden={!open} className="px-3 pb-3 pl-10">
                        <p className="text-[13px] leading-5 text-[#656565]">{description}</p>
                        <button
                          type="button"
                          disabled={id !== "organization"}
                          title={id !== "organization" ? "Coming soon" : undefined}
                          onClick={() => workspaceDetails.current?.showModal()}
                          className={`mt-3 min-h-8 rounded-md bg-[#2d2d2d] px-3 text-[13px] font-medium text-white enabled:hover:bg-[#424242] disabled:cursor-not-allowed ${focusClass}`}
                        >
                          {action}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {visibleCards.length > 0 && (
            <section className="mt-4" aria-labelledby="customize-title">
              <h2 id="customize-title" className="text-base font-semibold">Customize your workspace</h2>
              <p className="mt-1 text-[13px] leading-5 text-[#656565]">Configure additional settings for your organization.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {visibleCards.map(({ icon, name, description, action }) => (
                  <article key={name} className="flex flex-col rounded-lg border border-[#ebebeb] bg-white p-3">
                    <span className="grid size-9 place-items-center rounded-lg bg-[#f4f4f4] text-[#565656]">
                      <WorkspaceIcon name={icon} className="size-5" />
                    </span>
                    <h3 className="mt-3 text-sm font-medium">{name}</h3>
                    <p className="mt-1 mb-3 flex-1 text-[13px] leading-5 text-[#656565]">{description}</p>
                    <button type="button" disabled title="Coming soon" className={`self-start ${actionClass}`}>{action} <WorkspaceIcon name="external" /></button>
                  </article>
                ))}
              </div>
            </section>
          )}
          {visibleTasks.length === 0 && visibleCards.length === 0 && <p role="status" className="mt-6 text-sm text-[#656565]">No workspace setup options match your search.</p>}

          <section className="mt-4 rounded-xl border border-[#ebebeb] bg-white p-4">
            <h2 className="text-base font-semibold">Help &amp; resources</h2>
            <p className="mt-1 text-[13px] leading-5 text-[#656565]">Find setup instructions, product guides, and answers to common questions.</p>
            <button type="button" disabled={supportPending} onClick={() => void openSupport()} className={`mt-4 ${actionClass}`}>
              {supportPending ? "Opening…" : "Visit Help Center"} <WorkspaceIcon name="external" />
            </button>
            {supportStatus && <p role="status" className="mt-2 text-xs text-[#656565]">{supportStatus}</p>}
          </section>
        </main>
      </div>

      <dialog ref={plans} aria-labelledby="workspace-plans-title" className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-md rounded-xl border border-[#ededed] bg-white p-6 backdrop:bg-black/40">
        <h2 id="workspace-plans-title" className="text-lg font-semibold">Subscription plans</h2>
        <p className="mt-2 text-sm text-[#656565]">The trial banner is a preview. Subscription plans are coming soon.</p>
        <form method="dialog" className="mt-6 flex justify-end"><button className={actionClass}>Close</button></form>
      </dialog>

      <dialog ref={workspaceDetails} aria-labelledby="workspace-details-title" className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-md rounded-xl border border-[#ededed] bg-white p-6 backdrop:bg-black/40">
        <h2 id="workspace-details-title" className="text-lg font-semibold">Organization details</h2>
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-sm">
          {[
            ["Organization", organization?.name], ["Industry", organization?.industry], ["Country or region", organization?.country],
            ["Time zone", organization?.timeZone], ["Default currency", organization?.currency],
          ].filter(([, value]) => Boolean(value)).map(([label, value]) => (
            <div key={label} className="contents"><dt className="text-[#656565]">{label}</dt><dd className="wrap-break-word">{value}</dd></div>
          ))}
        </dl>
        <form method="dialog" className="mt-6 flex justify-end"><button className={actionClass}>Close</button></form>
      </dialog>
    </div>
  );
}
