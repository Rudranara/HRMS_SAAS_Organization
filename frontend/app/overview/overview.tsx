"use client";

import Link from "next/link";
import { useState } from "react";
import { focusClass } from "@/components/account-ui";
import { WorkspaceIcon, type WorkspaceIconName } from "./workspace-icon";
import { useOverviewProfile } from "./overview-profile";
import { WorkspaceShell, workspaceActionClass, type WorkspaceContent } from "./workspace-shell";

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

const setupActionBase = `mt-3 inline-flex min-h-8 items-center rounded-md px-3 text-[13px] font-medium ${focusClass}`;
const setupActionClass = `${setupActionBase} bg-[#2d2d2d] text-white hover:bg-[#424242] disabled:cursor-not-allowed disabled:hover:bg-[#2d2d2d]`;
const manageOrganizationClass = `${setupActionBase} border border-[#dfdfdf] bg-[#f5f5f5] hover:bg-[#ededed]`;

export function Overview() {
  const { organization } = useOverviewProfile();
  return (
    <WorkspaceShell section="overview">
      {(workspace) => <OverviewContent
        key={`${organization.setupStatus}:${organization.workScheduleVersion > 0}:${Boolean(organization.attendanceSetupCompleted)}`} {...workspace} />}
    </WorkspaceShell>
  );
}

function OverviewContent({ query, openSupport, supportPending, supportStatus }: WorkspaceContent) {
  const { organization } = useOverviewProfile();
  const completed = organization.setupStatus === "COMPLETE";
  const partial = organization.setupStatus === "IN_PROGRESS";
  const schedulesComplete = organization.workScheduleVersion > 0;
  const attendanceReady = completed && schedulesComplete;
  const attendanceComplete = attendanceReady && Boolean(organization.attendanceSetupCompleted);
  const completedCount = Number(completed) + Number(schedulesComplete) + Number(attendanceComplete);
  const progress = 100 * completedCount / setupTasks.length;
  const defaultTask = !completed ? "organization" : !schedulesComplete ? "schedules" : !attendanceComplete ? "attendance" : "organization";
  const [collapsedTasks, setCollapsedTasks] = useState(() => setupTasks
    .filter(({ id }) => id !== defaultTask && (id !== "organization" || defaultTask === "attendance"))
    .map(({ id }) => id));
  const [guideOpen, setGuideOpen] = useState(true);

  const filter = query.trim().toLowerCase();
  const matchesSearch = ({ name, description }: { name: string; description: string }) => `${name} ${description}`.toLowerCase().includes(filter);
  const visibleTasks = setupTasks.filter(matchesSearch);
  const visibleCards = customization.filter(matchesSearch);

  return (
    <>
      <h1 className="text-xl leading-7 font-semibold">Getting started</h1>
      <p className="mt-1 text-[13px] leading-5 text-[#656565]">Set up your workspace and start managing your workforce.</p>

      {visibleTasks.length > 0 && (
        <section className="mt-4 rounded-xl border border-[#ebebeb] bg-white p-4">
          <h2 className="text-base font-semibold">
            <button type="button" aria-expanded={guideOpen || Boolean(filter)} aria-controls="workspace-setup-tasks" onClick={() => setGuideOpen((open) => !open)} disabled={Boolean(filter)} className={`flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-sm text-left ${focusClass}`}>
              <span>Setup guide</span>
              <span className="flex items-center gap-2 text-xs font-normal text-[#656565] sm:gap-3">
                <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-[#efefef]"
                  style={completedCount ? { background: `conic-gradient(#008568 ${progress}%, #efefef 0)` } : undefined}>
                  <span className="size-3 rounded-full bg-white" />
                </span>
                <span>{completedCount} of {setupTasks.length} tasks completed ({progress}%)</span>
                <WorkspaceIcon name="chevron" className={`size-4 shrink-0 ${guideOpen || filter ? "rotate-180" : ""}`} />
              </span>
            </button>
          </h2>
          <p className="mt-1 text-[13px] leading-5 text-[#656565]">Set up your workspace and start managing your workforce.</p>
          <ul id="workspace-setup-tasks" hidden={!guideOpen && !filter} className="mt-4 space-y-1">
            {visibleTasks.map(({ id, name, description, action }) => {
              const open = !collapsedTasks.includes(id);
              const taskComplete = id === "organization" ? completed : id === "schedules" ? schedulesComplete : id === "attendance" && attendanceComplete;
              return (
                <li key={id} className={open ? "rounded-md bg-[#f7f7f7]" : undefined}>
                  <button type="button" aria-expanded={open} aria-controls={`setup-${id}`} onClick={() => setCollapsedTasks((tasks) => open ? [...tasks, id] : tasks.filter((task) => task !== id))} className={`flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-[#f7f7f7] ${focusClass}`}>
                    {taskComplete
                      ? <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[#008568] text-white"><WorkspaceIcon name="check" /><span className="sr-only">Completed</span></span>
                      : id === "organization" && partial
                        ? <span className="size-5 shrink-0 rounded-full border-2 border-[#777] bg-[linear-gradient(to_right,transparent_50%,#777_50%)]"><span className="sr-only">In progress</span></span>
                        : <span aria-hidden="true" className="size-5 shrink-0 rounded-full border border-dashed border-[#777]" />}
                    <span className="flex-1">{name}</span>
                    <WorkspaceIcon name="chevron" className={`size-4 text-[#656565] ${open ? "rotate-180" : ""}`} />
                  </button>
                  <div id={`setup-${id}`} hidden={!open} className="px-3 pb-3 pl-10">
                    <p className="text-[13px] leading-5 text-[#656565]">{id === "organization" && completed ? "Your organization structure is configured." : id === "organization" && partial ? "Finish setting up your organization." : description}</p>
                    {id === "organization" ? (
                      <Link href="/overview/organization-setup" className={completed ? manageOrganizationClass : setupActionClass}>{completed ? "Manage organization" : partial ? "Resume setup" : action}</Link>
                    ) : id === "schedules" ? (
                      <Link href="/overview/work-schedules" className={schedulesComplete ? manageOrganizationClass : setupActionClass}>{schedulesComplete ? "Manage schedules" : action}</Link>
                    ) : id === "attendance" && attendanceReady ? (
                      <Link href="/overview/attendance-setup" className={attendanceComplete ? manageOrganizationClass : setupActionClass}>{attendanceComplete ? "Manage attendance" : action}</Link>
                    ) : (
                      <button type="button" disabled title={id === "attendance" ? "Complete organization and work schedule setup first" : "Coming soon"} className={setupActionClass}>{action}</button>
                    )}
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
                <button type="button" disabled title="Coming soon" className={`self-start ${workspaceActionClass}`}>{action} <WorkspaceIcon name="external" /></button>
              </article>
            ))}
          </div>
        </section>
      )}
      {visibleTasks.length === 0 && visibleCards.length === 0 && <p role="status" className="mt-6 text-sm text-[#656565]">No workspace setup options match your search.</p>}

      <section className="mt-4 rounded-xl border border-[#ebebeb] bg-white p-4">
        <h2 className="text-base font-semibold">Help &amp; resources</h2>
        <p className="mt-1 text-[13px] leading-5 text-[#656565]">Find setup instructions, product guides, and answers to common questions.</p>
        <button type="button" disabled={supportPending} onClick={() => void openSupport()} className={`mt-4 ${workspaceActionClass}`}>
          {supportPending ? "Opening…" : "Visit Help Center"} <WorkspaceIcon name="external" />
        </button>
        {supportStatus && <p role="status" className="mt-2 text-xs text-[#656565]">{supportStatus}</p>}
      </section>
    </>
  );
}
