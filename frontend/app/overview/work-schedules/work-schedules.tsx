"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { focusClass } from "@/components/account-ui";
import { WorkspaceIcon } from "../workspace-icon";
import { WorkspaceShell } from "../workspace-shell";
import { ScheduleLoadFeedback, useScheduleDraft } from "./schedule-draft";
import { formatDuration, formatTime, hasActiveDefault, scheduleError, weekdays, type Schedule } from "./schedule-storage";

const button = `inline-flex min-h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-3 text-[13px] leading-5 font-medium ${focusClass}`;
const secondary = `${button} border-[#dedede] bg-[#f5f5f5] hover:bg-[#ededed]`;
const primary = `${button} border-[#2e2e2e] bg-[#2e2e2e] text-white hover:bg-[#454545]`;
const rowAction = `flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left hover:bg-[#f5f5f5] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent ${focusClass}`;
const addPath = "/overview/work-schedules/add";

function describeDays(days: string[]) {
  const ranges: string[][] = [];
  weekdays.forEach((day, index) => {
    if (!days.includes(day)) return;
    if (index > 0 && days.includes(weekdays[index - 1])) ranges.at(-1)?.push(day);
    else ranges.push([day]);
  });
  return ranges.map((range) => range.length > 1 ? `${range[0]}–${range.at(-1)}` : range[0]).join(", ");
}

export function WorkSchedules() {
  return (
    <WorkspaceShell section="work-schedules">
      {({ query }) => <ScheduleSetup query={query} />}
    </WorkspaceShell>
  );
}

function ScheduleSetup({ query }: { query: string }) {
  const router = useRouter();
  const { schedules, setSchedules, status, legacy, saving, save: saveDraft, resetDraft } = useScheduleDraft();
  const [error, setError] = useState("");
  const filter = query.trim().toLowerCase();
  const visibleSchedules = schedules.filter(({ name }) => name.toLowerCase().includes(filter));

  if (status !== "ready") return <ScheduleLoadFeedback />;

  async function save() {
    if (!hasActiveDefault(schedules)) {
      setError("Choose one confirmed schedule as the default.");
      return;
    }
    const invalid = schedules.find((row) => scheduleError(row));
    if (invalid) {
      setError(`Review ${invalid.name || "the unnamed schedule"} before saving. ${scheduleError(invalid)}`);
      return;
    }
    try {
      setError("");
      await saveDraft();
      router.push("/overview");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t save work schedules.");
    }
  }

  function discardChanges() {
    resetDraft();
    setError("");
  }

  function duplicate(row: Schedule) {
    const id = crypto.randomUUID();
    setSchedules((current) => {
      let number = 1;
      let name: string;
      do {
        const suffix = number === 1 ? " (copy)" : ` (copy ${number})`;
        name = row.name.slice(0, 100 - suffix.length) + suffix;
        number++;
      } while (current.some((item) => item.name === name));
      const index = current.findIndex((item) => item.id === row.id) + 1;
      return [...current.slice(0, index), { ...row, id, name, default: false }, ...current.slice(index)];
    });
  }

  return (
    <>
      <Link href="/overview" onNavigate={(event) => saving ? event.preventDefault() : discardChanges()} className={`inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[#ededed] bg-[#fafafa] px-2 text-xs text-[#656565] hover:bg-[#ededed] ${focusClass}`}>
        <WorkspaceIcon name="back" /> Getting started
      </Link>
      <header className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl leading-7 font-semibold">Work schedule setup</h1>
          <p className="mt-1 text-[13px] leading-5 text-[#656565]">Set working days, hours and breaks for your employees.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/overview" onNavigate={(event) => saving ? event.preventDefault() : discardChanges()} className={secondary}>Cancel</Link>
          <button type="button" disabled={saving} onClick={save} className={`${primary} disabled:opacity-60`}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </header>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {legacy && <p className="mt-3 text-sm text-[#656565]">Schedules saved in this browser will be imported when you save.</p>}

      {schedules.some((row) => row.suggested) && <section aria-labelledby="schedule-suggestions" className="mt-4 flex gap-3 rounded-lg border border-[#ededed] bg-white px-4 py-3">
        <WorkspaceIcon name="info" className="mt-0.5 size-5 shrink-0" />
        <div>
          <h2 id="schedule-suggestions" className="text-sm leading-5 font-medium">Suggested work schedules</h2>
          <p className="mt-1 text-[13px] leading-5 text-[#656565]">Review the suggested schedules before adding them to your organization.</p>
        </div>
      </section>}

      <section aria-labelledby="schedules-title" className="mt-4" inert={saving}>
        <h2 id="schedules-title" className="text-base leading-6 font-semibold">Work schedules</h2>
        <div className="mt-3 rounded-lg border border-[#ededed] bg-white">
          <div className="flex min-h-[72px] items-start justify-between gap-3 px-4 py-4">
            <p aria-live="polite" className="self-start py-1.5 text-sm">{schedules.length} work {schedules.length === 1 ? "schedule" : "schedules"}</p>
            <Link href={addPath} className={primary}>
              <WorkspaceIcon name="plus" /> Add schedule
            </Link>
          </div>
          <ul>
            {visibleSchedules.map((row) => (
              <li key={row.id} className={`flex items-center justify-between gap-2 border-t border-[#ededed] px-4 py-3 ${row.default ? "min-h-[72px]" : "min-h-16"}`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5">
                    <span className="break-words">{row.name}</span>
                    {row.default && <span className="rounded-md bg-[#efefef] px-1.5 text-[11px] leading-5">Default</span>}
                    {row.suggested && <span role="img" aria-label="Suggested schedule" className="text-violet-600"><WorkspaceIcon name="sparkles" className="size-3.5" /></span>}
                  </div>
                  <p className="mt-0.5 text-xs leading-5 text-[#656565]">
                    {describeDays(row.days)} <span className="mx-1" aria-hidden="true">·</span> {(row.flexible ? row.dailyPaidHours : row.dailyHours)
                      ? "Hours vary by day"
                      : row.flexible ? `${formatDuration(Math.round(row.hours * 60))} per day` : `${formatTime(row.start)} – ${formatTime(row.end)}`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {row.suggested && <Link href={`${addPath}?edit=${encodeURIComponent(row.id)}`} className={secondary} aria-label={`Review ${row.name}`}>Review</Link>}
                  <details name="work-schedule-actions" className="group relative" onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
                  }} onKeyDown={(event) => {
                    if (event.key !== "Escape") return;
                    event.currentTarget.open = false;
                    event.currentTarget.querySelector("summary")?.focus();
                  }}>
                    <summary aria-label={`Actions for ${row.name}`} className={`grid size-7 cursor-pointer list-none place-items-center rounded-md text-[#656565] group-open:bg-[#f5f5f5] hover:bg-[#f5f5f5] [&::-webkit-details-marker]:hidden ${focusClass}`}>
                      <WorkspaceIcon name="more" className="size-[18px] stroke-[3.5]" />
                    </summary>
                    <div className="absolute right-0 z-10 mt-1 w-52 rounded-[10px] border border-[#ededed] bg-white p-2 text-sm shadow-md" onClick={(event) => {
                      const details = event.currentTarget.closest("details");
                      details?.querySelector("summary")?.focus();
                      if (details) details.open = false;
                    }}>
                      <Link href={`${addPath}?edit=${encodeURIComponent(row.id)}`} className={rowAction}>
                        <WorkspaceIcon name="edit" className="size-[18px] text-[#656565]" /> Edit
                      </Link>
                      <button type="button" className={rowAction} onClick={() => duplicate(row)}>
                        <WorkspaceIcon name="copy" className="size-[18px] text-[#656565]" /> Duplicate
                      </button>
                      <button type="button" className={rowAction} disabled={row.default || row.suggested}
                        title={row.suggested ? "Confirm this schedule before making it the default" : row.default ? "Already the default schedule" : undefined}
                        onClick={() => setSchedules((current) => current.map((item) => ({ ...item, default: item.id === row.id })))}>
                        <WorkspaceIcon name="circleCheck" className="size-[18px] text-[#656565]" /> Set as default
                      </button>
                      <div className="mt-1 border-t border-[#ededed] pt-1">
                        <button type="button" className={`${rowAction} text-[#b31515]`} disabled={row.default}
                          title={row.default ? "Choose another default schedule before deleting this one" : undefined}
                          onClick={() => setSchedules((current) => current.filter(({ id }) => id !== row.id))}>
                          <WorkspaceIcon name="trash" className="size-[18px]" /> Delete
                        </button>
                      </div>
                    </div>
                  </details>
                </div>
              </li>
            ))}
          </ul>
          {visibleSchedules.length === 0 && <p role="status" className="border-t border-[#ededed] px-4 py-4 text-sm text-[#656565]">No work schedules match your search.</p>}
        </div>
      </section>
    </>
  );
}
