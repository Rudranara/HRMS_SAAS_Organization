"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { focusClass } from "@/components/account-ui";
import { WorkspaceIcon } from "../../workspace-icon";
import { breakError, breakRecordingOptions, breakRules, formatDuration, hasWorkingHours, minutes, scheduleBreaks, shiftForDay, type BreakRules, type Schedule, type ScheduleBreak } from "../schedule-storage";
import { BreakAdvancedSettings } from "./break-advanced-settings";
import { DescriptiveSelect } from "./descriptive-select";
import { formatTimeInputValue, TimeInput } from "./time-input";

const section = "space-y-3 rounded-lg border border-[#ededed] bg-white p-3";
const field = `block min-h-[34px] w-full rounded-md border border-[#a3a3a3] bg-white px-3 py-1.5 leading-5 ${focusClass}`;
const hint = "text-xs leading-4 text-[#656565]";
const choice = `size-4 shrink-0 accent-[#303030] ${focusClass}`;
const button = `inline-flex min-h-8 cursor-pointer items-center justify-center rounded-md border px-3 font-medium ${focusClass}`;

function clockValue(total: number) {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function hasCustomBreakRules(rules: BreakRules) {
  return rules.requirement !== "mandatory" || rules.frequency !== "once"
    || rules.split || rules.limitDuration || rules.days !== undefined
    || rules.recording !== "employee" || !rules.corrections
    || !rules.flagMissed || rules.flagExtended
    || rules.remindStart || rules.remindEnd || rules.notifyManagers;
}

export function BreakDrawer({ item, schedule, onClose, onSave }: {
  item: ScheduleBreak;
  schedule: Schedule;
  onClose: () => void;
  onSave: (breaks: ScheduleBreak[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [paid, setPaid] = useState(item.paid);
  const [timing, setTiming] = useState(item.timing ?? "fixed");
  const [rules, setRules] = useState(() => {
    const saved = breakRules(item);
    return { ...saved, remindStartMinutes: saved.remindStartMinutes ?? 5, remindEndMinutes: saved.remindEndMinutes ?? 5 };
  });
  const [error, setError] = useState("");
  const existing = scheduleBreaks(schedule);
  const editing = existing.some(({ id }) => id === item.id);
  const clockTime = !schedule.flexible;
  const timingOptions = [
    { value: "flexible", label: "Flexible", description: "Take a break at any time during the shift." },
    { value: "fixed", label: "Fixed", description: "Take a break at a specified time." },
    { value: "window", label: "Time window", disabled: !clockTime,
      description: clockTime ? "Take a break within a specified time range." : "Requires a schedule with fixed shift times." },
    { value: "threshold", label: "Conditional", description: "Take a break after a specified period of work." },
  ] as const;
  const referenceDay = schedule.days.find((day) => rules.days?.includes(day) ?? true);
  const shiftStart = minutes(referenceDay ? shiftForDay(schedule, referenceDay).start : schedule.start);
  const [start, setStart] = useState(() => {
    if (item.timing && item.timing !== "fixed") return "";
    if (!clockTime) return String(item.offset);
    const previous = shiftStart + item.offset;
    return item.startTime ?? (previous >= 0 && previous < 1440 ? clockValue(previous) : "");
  });
  const [duration, setDuration] = useState(String(item.duration));
  const [threshold, setThreshold] = useState(item.timing === "threshold" ? String(item.offset) : "");
  const [windowStart, setWindowStart] = useState(item.window?.start ?? "");
  const [windowEndOverride, setWindowEndOverride] = useState(item.window?.end);
  const durationMinutes = Number(duration);
  const validDuration = Number.isInteger(durationMinutes) && durationMinutes > 0 && durationMinutes <= 1439;
  const suggestedWindowEnd = minutes(windowStart) + durationMinutes;
  const windowEnd = windowEndOverride ?? (validDuration && suggestedWindowEnd < 1440 ? clockValue(suggestedWindowEnd) : "");
  const scheduledStart = timing === "fixed" && clockTime && Boolean(start);
  const end = (clockTime ? minutes(start) : Number(start)) + durationMinutes;
  const validEnd = Boolean(start) && Number.isFinite(end) && validDuration;
  const endLabel = !validEnd ? "Enter a start time and duration to see when the break ends."
    : clockTime
      ? `Ends at ${formatTimeInputValue(clockValue(end % 1440))}${end >= 1440 ? " the next day" : ""}`
      : `Ends ${formatDuration(end)} after shift starts`;

  useEffect(() => { dialog.current?.showModal(); }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name")).trim();
    if (!name) {
      setError("Enter a break name.");
      return;
    }
    if (!schedule.days.length) {
      setError("Select a working day before adding a break.");
      return;
    }
    if (schedule.days.some((day) => !hasWorkingHours(schedule, day))) {
      setError("Enter valid working hours before adding a break.");
      return;
    }
    const days = rules.days?.filter((day) => schedule.days.includes(day));
    if (days?.length === 0) {
      setError("Select at least one applicable working day for the break.");
      return;
    }
    let offset = 0;
    const startTime = timing === "fixed" && clockTime ? start : undefined;
    if (timing === "fixed") {
      offset = clockTime ? minutes(start) - shiftStart : Number(start);
    }
    if (timing === "threshold") offset = Number(threshold);
    const recording = breakRecordingOptions(rules, scheduledStart).values;
    const remindStart = timing !== "flexible" && rules.remindStart;
    const updated = { ...item, name, offset, startTime, window: timing === "window" ? { start: windowStart, end: windowEnd } : undefined, duration: durationMinutes, paid, timing,
      rules: { ...rules, days, frequency: timing === "fixed" ? "once" as const : rules.frequency,
        ...recording, remindStart,
        remindStartMinutes: remindStart ? rules.remindStartMinutes : undefined,
        remindEndMinutes: recording.remindEnd ? rules.remindEndMinutes : undefined,
        minimumShiftHours: rules.requirement === "conditional" ? rules.minimumShiftHours : undefined,
        minimumSegmentMinutes: rules.split ? (rules.minimumSegmentMinutes ?? 0) : undefined,
      } };
    const next = editing ? existing.map((value) => value.id === item.id ? updated : value) : [...existing, updated];
    const updatedSchedule = { ...schedule, breaks: next };
    const problem = breakError(updatedSchedule);
    if (problem) {
      setError(problem);
      return;
    }
    dialog.current?.close();
    onSave(next);
  }

  function updateRules(patch: Partial<BreakRules>) {
    setRules((current) => ({ ...current, ...patch }));
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="break-title"
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-[30rem] overflow-hidden bg-[#f5f5f5] text-[#292929] shadow-xl backdrop:bg-black/35 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out motion-safe:starting:open:translate-x-full">
      <form onSubmit={submit} className="flex h-full min-h-0 flex-col text-[13px] leading-5">
        <header className="flex min-h-[53px] shrink-0 items-center justify-between gap-2 border-b border-[#ededed] bg-white px-4">
          <h2 id="break-title" className="text-base font-semibold">{editing ? "Edit break" : "Add break"}</h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close break drawer"
            className={`grid size-8 cursor-pointer place-items-center rounded-md text-[#656565] hover:bg-[#f5f5f5] ${focusClass}`}><WorkspaceIcon name="close" /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
          <section aria-labelledby="break-details" className={section}>
            <h3 id="break-details" className="text-sm font-medium">Break details</h3>
            <label className="block space-y-1"><span>Break name</span>
              <input name="name" required maxLength={100} defaultValue={item.name} className={field} />
            </label>
            <MinutesField id="break-duration" label="Duration" unit="minutes" value={duration} onChange={setDuration} />
            <fieldset aria-describedby="break-compensation-hint" className="space-y-1">
              <legend className="mb-1">Compensation</legend>
              <div className="flex flex-wrap gap-x-3 gap-y-2">
                <label className="flex cursor-pointer items-center gap-2"><input type="radio" name="compensation" checked={paid} onChange={() => setPaid(true)} className={choice} /> Paid</label>
                <label className="flex cursor-pointer items-center gap-2"><input type="radio" name="compensation" checked={!paid} onChange={() => setPaid(false)} className={choice} /> Unpaid</label>
              </div>
              <p id="break-compensation-hint" className={hint} aria-live="polite">{paid ? "Paid breaks are included in scheduled paid hours." : "Unpaid breaks are excluded from scheduled paid hours."}</p>
            </fieldset>
          </section>
          <section aria-labelledby="break-timing" className={section}>
            <h3 id="break-timing" className="text-sm font-medium">Break timing</h3>
            <DescriptiveSelect label="Timing type" options={timingOptions} value={timing} onChange={setTiming} />
            {timing === "fixed" && <div className="space-y-1">
              <label htmlFor="break-start" className="block">{clockTime ? "Start time" : "Start time (minutes after shift starts)"}</label>
              {clockTime ? <TimeInput id="break-start" label="Start time" required value={start} onChange={setStart} describedBy="break-end" />
                : <input id="break-start" type="number" min={0} max={1439} step={1} required className={field}
                  value={start} onChange={(event) => setStart(event.target.value)} aria-describedby="break-end" />}
              <p id="break-end" className={hint} aria-live="polite">{endLabel}</p>
            </div>}
            {timing === "window" && <div className="grid grid-cols-2 gap-2.5">
              <div className="min-w-0 space-y-1"><label htmlFor="break-window-start" className="block">Window starts</label>
                <TimeInput id="break-window-start" label="Window starts" value={windowStart} required onChange={setWindowStart} />
              </div>
              <div className="min-w-0 space-y-1"><label htmlFor="break-window-end" className="block">Window ends</label>
                <TimeInput id="break-window-end" label="Window ends" value={windowEnd} required onChange={setWindowEndOverride} />
              </div>
            </div>}
            {timing === "threshold" && <MinutesField id="break-threshold" label="Available after" unit="minutes worked"
              value={threshold} onChange={setThreshold} />}
          </section>
          <BreakAdvancedSettings rules={rules} timing={timing} duration={Number(duration)} workingDays={schedule.days} scheduledStart={scheduledStart}
            defaultOpen={editing && hasCustomBreakRules(breakRules(item))} onChange={updateRules} />
        </div>
        {error && <p role="alert" className="shrink-0 border-t border-[#ededed] bg-white px-4 pt-2 text-red-700">{error}</p>}
        <footer className="flex shrink-0 justify-end gap-2 border-t border-[#ededed] bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button type="button" onClick={() => dialog.current?.close()} className={`${button} border-[#dedede] bg-[#f5f5f5] hover:bg-[#ededed]`}>Cancel</button>
          <button type="submit" className={`${button} border-[#303030] bg-[#303030] text-white hover:bg-[#454545]`}>{editing ? "Save" : "Add"}</button>
        </footer>
      </form>
    </dialog>
  );
}

function MinutesField({ id, label, unit, value, onChange }: {
  id: string;
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block">{label}</label>
      <span className="flex min-h-[34px] items-center gap-2 rounded-md border border-[#a3a3a3] bg-white pr-3 focus-within:ring-2 focus-within:ring-[#007861]">
        <input id={id} type="number" min={1} max={1439} step={1} required value={value} onChange={(event) => onChange(event.target.value)}
          aria-describedby={`${id}-unit`} className="min-w-0 flex-1 rounded-md px-3 py-1.5 outline-none" />
        <span id={`${id}-unit`} className={`shrink-0 ${hint}`}>{unit}</span>
      </span>
    </div>
  );
}
