"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { focusClass } from "@/components/account-ui";
import { WorkspaceIcon } from "../../workspace-icon";
import { WorkspaceShell } from "../../workspace-shell";
import { ScheduleLoadFeedback, useScheduleDraft } from "../schedule-draft";
import { BreakDrawer } from "./break-drawer";
import { DescriptiveSelect } from "./descriptive-select";
import { TimeInput } from "./time-input";
import { breakRequiredOnDay, breakRules, dayTotals, formatDuration, formatTime, hasWorkingHours, paidHoursForDay, scheduleBreaks, scheduleError, shiftForDay, weekdays, type Schedule, type ScheduleBreak, type Shift } from "../schedule-storage";

const listPath = "/overview/work-schedules";
const emptySchedule: Schedule = { id: "", name: "", days: [], start: "", end: "", hours: 0, breakMinutes: 0, breaks: [] };
const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const scheduleTypes = [
  { value: "fixed", label: "Fixed schedule", description: "Employees work set hours on specified days." },
  { value: "flexible", label: "Flexible schedule", description: "Employees complete required hours with flexible start and end times." },
] as const;
const button = `inline-flex min-h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-3 text-[13px] leading-5 font-medium ${focusClass}`;
const secondary = `${button} border-[#dedede] bg-[#f5f5f5] hover:bg-[#ededed]`;
const primary = `${button} border-[#2e2e2e] bg-[#2e2e2e] text-white hover:bg-[#454545]`;
const input = `mt-1 block min-h-[34px] w-full rounded-md border border-[#a3a3a3] bg-white px-3 py-1.5 text-[13px] ${focusClass}`;
const card = "rounded-lg border border-[#ededed] bg-white p-4";
const helper = "mt-1 block text-[11px] leading-4 text-[#656565]";

export function WorkScheduleEditor() {
  const router = useRouter();
  const id = useSearchParams().get("edit");
  const { schedules, status } = useScheduleDraft();
  const schedule = id ? schedules.find((row) => row.id === id) : emptySchedule;
  return (
    <WorkspaceShell section="work-schedules">
      {() => status !== "ready" ? <ScheduleLoadFeedback /> : schedule ? <EditorForm key={`${router.bfcacheId}:${schedule.id}`} schedule={schedule} /> : (
        <p role="status">This schedule is unavailable. <Link className="underline" href={listPath}>Return to work schedule setup</Link></p>
      )}
    </WorkspaceShell>
  );
}

function EditorForm({ schedule }: { schedule: Schedule }) {
  const router = useRouter();
  const { save, saving } = useScheduleDraft();
  const [row, setRow] = useState(schedule);
  const [editingBreak, setEditingBreak] = useState<ScheduleBreak>();
  const [error, setError] = useState("");
  const breaks = scheduleBreaks(row);
  const selectedDays = weekdays.filter((day) => row.days.includes(day));
  const perDay = Boolean(row.flexible ? row.dailyPaidHours : row.dailyHours);
  const title = !schedule.id ? "Add work schedule" : schedule.suggested ? "Review work schedule" : "Edit work schedule";
  const selectedDayCount = `${selectedDays.length} working ${selectedDays.length === 1 ? "day" : "days"}`;
  const daysOff = `${7 - selectedDays.length} ${selectedDays.length === 6 ? "day" : "days"} off`;

  function update(changes: Partial<Schedule>) {
    setRow((current) => ({ ...current, ...changes }));
  }

  function toggleDay(day: string) {
    setRow((current) => ({
      ...current,
      days: current.days.includes(day) ? current.days.filter((value) => value !== day) : [...current.days, day],
    }));
  }

  function changeDailyShift(day: string, shift: Shift) {
    setRow((current) => ({ ...current, dailyHours: { ...current.dailyHours, [day]: shift } }));
  }

  function changeDailyPaidHours(day: string, hours: number) {
    setRow((current) => ({ ...current, dailyPaidHours: { ...current.dailyPaidHours, [day]: hours } }));
  }

  function updateBreaks(next: ScheduleBreak[]) {
    const updated = { ...row, breaks: next };
    update({ breaks: next, breakMinutes: Math.max(0, ...selectedDays.map((day) => dayTotals(updated, day).totalBreaks)) });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const updated: Schedule = { ...row, name: row.name.trim(), description: row.description?.trim(), suggested: false,
      dailyHours: row.flexible ? undefined : row.dailyHours };
    const problem = scheduleError(updated);
    if (problem) {
      setError(problem);
      return;
    }
    const next = {
      ...updated,
      id: updated.id || crypto.randomUUID(),
      hours: Number.isFinite(updated.hours) ? updated.hours : 0,
      dailyPaidHours: updated.flexible && updated.dailyPaidHours
        ? Object.fromEntries(Object.entries(updated.dailyPaidHours).filter(([, hours]) => Number.isFinite(hours)))
        : undefined,
    };
    try {
      setError("");
      await save(next);
      router.push(listPath);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t save the work schedule.");
    }
  }

  return (
    <>
      <Link href={listPath} onNavigate={(event) => { if (saving) event.preventDefault(); }} className={`inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[#ededed] bg-[#fafafa] px-2 text-xs text-[#656565] hover:bg-[#ededed] ${focusClass}`}>
        <WorkspaceIcon name="back" /> Work schedule setup
      </Link>
      <form noValidate onSubmit={submit}>
        <header className="mt-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl leading-7 font-semibold">{title}</h1>
            <p className="mt-1 text-[13px] leading-5 text-[#656565]">Set working days, hours and breaks for your employees.</p>
          </div>
          <div className="flex gap-2">
            <Link href={listPath} onNavigate={(event) => { if (saving) event.preventDefault(); }} className={secondary}>Cancel</Link>
            <button type="submit" className={`${primary} disabled:opacity-60`} disabled={saving}>{saving ? "Saving…" : schedule.suggested ? "Accept schedule" : "Save"}</button>
          </div>
        </header>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}

        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20.75rem]" inert={saving}>
          <div className="min-w-0 space-y-4">
            <section aria-labelledby="schedule-details" className={card}>
              <h2 id="schedule-details" className="mb-3 text-sm font-medium">Schedule details</h2>
              <label className="block text-[13px]">Schedule name
                <input className={input} value={row.name} onChange={(event) => update({ name: event.target.value })} required maxLength={100} />
              </label>
              <label className="mt-3 block text-[13px]">
                <span className="flex justify-between gap-2">Description <span className="text-xs text-[#737373]">Optional</span></span>
                <textarea className={`${input} min-h-[98px] resize-y`} value={row.description ?? ""} onChange={(event) => update({ description: event.target.value })} maxLength={500} />
              </label>
              <label className="mt-3 flex items-start gap-2 text-[13px]">
                <input type="checkbox" checked={Boolean(row.default)} disabled={Boolean(schedule.default)} onChange={(event) => update({ default: event.target.checked })} className={`mt-0.5 size-4 accent-[#2e2e2e] ${focusClass}`} />
                <span>Set as default work schedule
                  <span className={helper}>Automatically assign this schedule to new employees unless another schedule is selected.</span>
                </span>
              </label>
            </section>

            <section aria-labelledby="working-pattern" className={card}>
              <h2 id="working-pattern" className="mb-3 text-sm font-medium">Working pattern</h2>
              <DescriptiveSelect label="Schedule type" options={scheduleTypes} value={row.flexible ? "flexible" : "fixed"}
                onChange={(type) => update({ flexible: type === "flexible" })} />
              <fieldset className="mt-3">
                <legend className="text-[13px]">Working days</legend>
                <div className="mt-1 grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                  {weekdays.map((day) => {
                    const selected = row.days.includes(day);
                    return <button key={day} type="button" aria-pressed={selected} onClick={() => toggleDay(day)} className={`min-h-[34px] cursor-pointer rounded-md border border-[#a3a3a3] px-1 text-[13px] ${selected ? "bg-[#2e2e2e] text-white" : "bg-white hover:bg-[#f5f5f5]"} ${focusClass}`}>{day}</button>;
                  })}
                </div>
                <p className={helper}>{selectedDayCount} <span aria-hidden="true">·</span> {daysOff}</p>
              </fieldset>
              {!perDay && (row.flexible ? (
                <fieldset className="mt-3">
                  <legend className="mb-1 text-[13px]">Required working hours</legend>
                  <RequiredHoursInputs value={row.hours} onChange={(hours) => update({ hours })} />
                  <p className={helper}>Required paid hours per working day, including paid breaks.</p>
                </fieldset>
              ) : <div className="mt-3"><ShiftFields shift={row} onChange={update} /></div>)}
              <label className="mt-3 flex items-start gap-2 text-[13px]">
                <input type="checkbox" className={`mt-0.5 size-4 accent-[#2e2e2e] ${focusClass}`} checked={perDay}
                  onChange={(event) => {
                    const hours = event.target.checked ? {} : undefined;
                    update(row.flexible ? { dailyPaidHours: hours } : { dailyHours: hours });
                  }} />
                <span>Set different hours for each day<span className={helper}>{row.flexible
                  ? "Customize required hours for individual working days."
                  : "Customize start and end times for individual working days."}</span></span>
              </label>
              {perDay && <DailyHoursTable key={row.flexible ? "flexible" : "fixed"} schedule={row} days={selectedDays}
                onShiftChange={changeDailyShift} onPaidHoursChange={changeDailyPaidHours} />}
            </section>

            <section aria-labelledby="schedule-breaks" className={card}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 id="schedule-breaks" className="text-sm font-medium">Breaks</h2>
                  <p className="mt-1 text-[13px] text-[#656565]">Set break durations, timings and paid or unpaid status.</p>
                </div>
                <button type="button" className={secondary} onClick={() => setEditingBreak({ id: crypto.randomUUID(), name: "", offset: 0, duration: 60, paid: true, timing: "flexible" })}>
                  <WorkspaceIcon name="plus" /> Add break
                </button>
              </div>
              {breaks.length ? (
                <>
                  <ul className="mt-4 divide-y divide-[#ededed] border-y border-[#ededed]">
                    {breaks.map((item) => <BreakRow key={item.id} item={item} schedule={row} onEdit={() => setEditingBreak(item)}
                      onDuplicate={() => updateBreaks([...breaks, { ...item, id: crypto.randomUUID(), name: `${item.name.slice(0, 93)} (copy)` }])}
                      onDelete={() => updateBreaks(breaks.filter(({ id }) => id !== item.id))} />)}
                  </ul>
                  <p className="mt-3 flex justify-between gap-2 text-[13px]" aria-live="polite">
                    <span>Total break duration per day</span>
                    <span className="text-right font-medium">{dailyValue(selectedDays.map((day) => dayTotals(row, day).totalBreaks))}</span>
                  </p>
                </>
              ) : <p className="mt-4 border-t border-[#ededed] pt-4 text-xs text-[#737373]">No breaks added.</p>}
            </section>
          </div>
          <SchedulePreview row={row} selectedDayCount={selectedDayCount} daysOff={daysOff} />
        </div>
      </form>
      {editingBreak && <BreakDrawer item={editingBreak} schedule={row} onClose={() => setEditingBreak(undefined)} onSave={(next) => {
        updateBreaks(next);
        setEditingBreak(undefined);
      }} />}
    </>
  );
}

function BreakRow({ item, schedule, onEdit, onDuplicate, onDelete }: {
  item: ScheduleBreak;
  schedule: Schedule;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const rules = breakRules(item);
  const icon = /\b(?:lunch|meal|breakfast|dinner)\b/i.test(item.name) ? "meal"
    : /\b(?:tea|coffee)\b/i.test(item.name) ? "cup" : "clock";
  const timing = item.timing === "window" && item.window ? `Time window ${formatTime(item.window.start)} – ${formatTime(item.window.end)}`
    : item.timing === "flexible" ? "Flexible timing"
      : item.timing === "threshold" ? `Conditional · after ${item.offset} min worked` : "Fixed timing";
  const requiredDays = rules.requirement === "conditional" ? weekdays.filter((day) => breakRequiredOnDay(schedule, item, day)) : undefined;
  const frequency = rules.frequency === "multiple" ? ` × ${rules.occurrences}`
    : rules.frequency === "recurring" ? ` · Every ${rules.interval} min worked` : "";
  const action = `flex min-h-9 w-full cursor-pointer items-center gap-2 rounded px-2 text-left hover:bg-[#f5f5f5] ${focusClass}`;

  return (
    <li className="flex items-center justify-between gap-2 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-[#f5f5f5] text-[#656565]">
          <WorkspaceIcon name={icon} />
        </span>
        <div className="min-w-0 break-words text-[13px]">
          <p className="font-medium">{item.name}</p>
          <p className={helper}>{item.duration} min{frequency} · {item.paid ? "Paid" : "Unpaid"} · {timing}{rules.days ? ` · ${weekdays.filter((day) => rules.days?.includes(day)).join(", ")}` : ""}</p>
          {requiredDays && <p className={helper}>{requiredDays.length ? `Required on ${requiredDays.join(", ")}` : "Optional on the scheduled days"}</p>}
        </div>
      </div>
      <details name="schedule-break-actions" className="group relative" onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }} onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}>
        <summary aria-label={`Actions for ${item.name}`} className={`grid size-8 cursor-pointer list-none place-items-center rounded-md text-[#656565] group-open:bg-[#f5f5f5] hover:bg-[#f5f5f5] [&::-webkit-details-marker]:hidden ${focusClass}`}>
          <WorkspaceIcon name="more" className="size-[18px] stroke-[3.5]" />
        </summary>
        <div className="absolute right-0 z-10 mt-1 w-40 rounded-lg border border-[#ededed] bg-white p-1 text-[13px] shadow-md"
          onClick={(event) => {
            const details = event.currentTarget.closest("details");
            details?.querySelector("summary")?.focus();
            if (details) details.open = false;
          }}>
          <button type="button" onClick={onEdit} className={action}><WorkspaceIcon name="edit" /> Edit</button>
          <button type="button" onClick={onDuplicate} className={action}><WorkspaceIcon name="copy" /> Duplicate</button>
          <div className="mt-1 border-t border-[#ededed] pt-1">
            <button type="button" onClick={onDelete} className={`${action} text-[#b31515]`}><WorkspaceIcon name="trash" /> Delete</button>
          </div>
        </div>
      </details>
    </li>
  );
}

function ShiftFields({ shift, onChange }: { shift: Shift; onChange: (shift: Shift) => void }) {
  return <div className="grid grid-cols-2 gap-2.5">
    <div className="min-w-0 text-[13px]">
      <label htmlFor="shift-start">Start time</label>
      <TimeInput id="shift-start" label="Start time" className="mt-1" value={shift.start} onChange={(start) => onChange({ start, end: shift.end })} />
    </div>
    <div className="min-w-0 text-[13px]">
      <label htmlFor="shift-end">End time</label>
      <TimeInput id="shift-end" label="End time" className="mt-1" value={shift.end} onChange={(end) => onChange({ start: shift.start, end })} />
    </div>
  </div>;
}

function DailyHoursTable({ schedule, days, onShiftChange, onPaidHoursChange }: {
  schedule: Schedule;
  days: string[];
  onShiftChange: (day: string, shift: Shift) => void;
  onPaidHoursChange: (day: string, hours: number) => void;
}) {
  return (
    <div className="mt-3">
      <div className="overflow-x-auto rounded-md border border-[#ededed]">
        <table aria-label={schedule.flexible ? "Required paid hours by day" : "Working hours by day"} className="w-full min-w-64 table-fixed text-xs sm:text-[13px]">
          <thead className="border-b border-[#ededed] bg-[#f7f7f7] text-left text-xs text-[#656565]">
            <tr>
              <th scope="col" className="w-[23%] px-2.5 py-2 font-normal">Day</th>
              {schedule.flexible ? <th scope="col" colSpan={2} className="px-1.5 py-2 font-normal">Required paid hours</th> : (
                <>
                  <th scope="col" className="w-[38.5%] px-1.5 py-2 font-normal">Start time</th>
                  <th scope="col" className="px-1.5 py-2 font-normal">End time</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ededed]">
            {days.map((day) => {
              const name = dayNames[weekdays.indexOf(day)];
              const shift = shiftForDay(schedule, day);
              return (
                <tr key={day}>
                  <th scope="row" className="px-2.5 py-1.5 text-left font-normal">{name}</th>
                  {schedule.flexible ? (
                    <td colSpan={2} className="px-1.5 py-1.5 pr-2.5">
                      <RequiredHoursInputs day={name} value={paidHoursForDay(schedule, day)} onChange={(hours) => onPaidHoursChange(day, hours)} />
                    </td>
                  ) : (
                    <>
                      <td className="px-1.5 py-1.5">
                        <TimeInput label={`${name} start time`} value={shift.start}
                          onChange={(start) => onShiftChange(day, { start, end: shift.end })} />
                      </td>
                      <td className="px-1.5 py-1.5 pr-2.5">
                        <TimeInput label={`${name} end time`} value={shift.end}
                          onChange={(end) => onShiftChange(day, { start: shift.start, end })} />
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
            {!days.length && <tr><td colSpan={3} className="px-2.5 py-3 text-[#656565]">Select a working day to set its hours.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11px] leading-4 text-[#656565]">Paid hours are calculated for each working day, including paid breaks.</p>
    </div>
  );
}

function RequiredHoursInputs({ day, value, onChange }: { day?: string; value: number; onChange: (hours: number) => void }) {
  const [parts, setParts] = useState(() => {
    const total = Math.round(value * 60);
    return Number.isFinite(total) && total > 0
      ? { hours: String(Math.floor(total / 60)), minutes: String(total % 60) }
      : { hours: "", minutes: "" };
  });

  function change(field: keyof typeof parts, value: string) {
    const next = { ...parts, [field]: value };
    setParts(next);
    const hours = Number(next.hours);
    const minutes = Number(next.minutes);
    const valid = Number.isInteger(hours) && hours >= 0 && Number.isInteger(minutes) && minutes >= 0 && minutes < 60
      && hours * 60 + minutes <= 1440;
    onChange(valid ? (hours * 60 + minutes) / 60 : Number.NaN);
  }

  const field = `flex min-w-0 items-center gap-1 rounded-md border border-[#a3a3a3] bg-white pr-2.5 focus-within:ring-2 focus-within:ring-[#007861] ${day ? "text-xs" : "text-[13px]"}`;
  const numeric = "h-8 min-w-0 w-full rounded-md px-2.5 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
  return (
    <div className="grid grid-cols-2 gap-1.5 sm:gap-2.5">
      <label className={field}>
        <input aria-label={day ? `${day} hours` : "Hours"} type="number" min={0} max={24} step={1} className={numeric}
          value={parts.hours} onChange={(event) => change("hours", event.target.value)} />
        <span aria-hidden="true" className="shrink-0 text-[#656565]">hours</span>
      </label>
      <label className={field}>
        <input aria-label={day ? `${day} minutes` : "Minutes"} type="number" min={0} max={59} step={1} className={numeric}
          value={parts.minutes} onChange={(event) => change("minutes", event.target.value)} />
        <span aria-hidden="true" className="shrink-0 text-[#656565]">minutes</span>
      </label>
    </div>
  );
}

function dailyValue(values: number[], compactRange = false) {
  const valid = values.filter(Number.isFinite).map((value) => Math.max(0, value));
  if (!valid.length) return "—";
  const low = Math.min(...valid);
  const high = Math.max(...valid);
  if (low === high) return formatDuration(low);
  if (!compactRange) return `${formatDuration(low)} – ${formatDuration(high)}`;
  if (high < 60) return `${low}–${high} min`;
  if (low >= 60 && low % 60 === 0 && high % 60 === 0) return `${low / 60}–${high / 60} hrs`;
  const compact = (value: number) => formatDuration(value).replace(/ hrs?/, "h").replace(/ min/, "m");
  return `${compact(low)} – ${compact(high)}`;
}

function SchedulePreview({ row, selectedDayCount, daysOff }: { row: Schedule; selectedDayCount: string; daysOff: string }) {
  const days = row.days.every((day) => hasWorkingHours(row, day)) ? row.days.map((day) => dayTotals(row, day)) : [];
  const weeklyPaid = days.reduce((total, day) => total + (Number.isFinite(day.paid) ? Math.max(0, day.paid) : 0), 0);
  const details = [
    [row.flexible ? "Estimated shift duration" : "Shift duration", dailyValue(days.map((day) => day.shift), true)],
    ["Paid breaks", dailyValue(days.map((day) => day.paidBreaks), true)],
    ["Unpaid breaks", dailyValue(days.map((day) => day.unpaidBreaks), true)],
    ["Working duration", dailyValue(days.map((day) => day.working), true)],
  ];
  return <div className="min-w-0 space-y-4">
    <section aria-labelledby="schedule-summary" className={card}>
      <h2 id="schedule-summary" className="text-[15px] leading-5 font-medium">Schedule summary</h2>
      <p className="mt-4 text-[13px] leading-5 text-[#656565]">Scheduled paid hours per week</p>
      <p className="mt-1 text-[26px] leading-8 font-semibold text-black" aria-live="polite">{weeklyPaid > 0 ? formatDuration(weeklyPaid) : "--"}</p>
      <p className="mt-1 text-[13px] leading-5 text-[#656565]">{selectedDayCount} <span className="mx-1" aria-hidden="true">·</span> {daysOff}</p>
      <dl className="mt-4 space-y-3.5 border-t border-[#ededed] pt-4 text-sm leading-5">
        {details.map(([label, value]) => <div key={label} className="flex justify-between gap-2"><dt className="text-[#656565]">{label}</dt><dd className="text-right">{value}</dd></div>)}
        <div className="flex justify-between gap-2 border-t border-[#ededed] pt-4"><dt>Paid hours per day</dt><dd className="text-right">{dailyValue(days.map((day) => day.paid), true)}</dd></div>
      </dl>
    </section>
    <section aria-labelledby="weekly-preview" className={card}>
      <h2 id="weekly-preview" className="text-[15px] leading-5 font-medium">Weekly preview</h2>
      <table className="mt-3 w-full text-sm leading-5">
        <thead className="border-b border-[#ededed] text-[13px] text-[#656565]">
          <tr><th scope="col" className="pb-3 text-left font-normal">Day</th><th scope="col" className="pb-3 text-right font-normal">{row.flexible ? "Required paid hours" : "Shift timing"}</th></tr>
        </thead>
        <tbody>
          {weekdays.map((day, index) => {
            const shift = shiftForDay(row, day);
            return <tr key={day}>
              <th scope="row" className={`py-2 text-left font-normal ${index === 0 ? "pt-5" : ""}`}>{dayNames[index]}</th>
              <td className={`py-2 text-right ${index === 0 ? "pt-5" : ""}`}>
                {!row.days.includes(day) ? <span className="rounded-sm bg-[#efefef] px-2 py-0.5 text-xs text-[#656565]">Day off</span>
                  : !hasWorkingHours(row, day) ? "—"
                    : row.flexible ? formatDuration(Math.round(paidHoursForDay(row, day) * 60))
                      : `${formatTime(shift.start)} – ${formatTime(shift.end)}`}
              </td>
            </tr>;
          })}
        </tbody>
      </table>
    </section>
  </div>;
}
