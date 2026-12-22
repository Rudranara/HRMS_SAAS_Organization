"use client";

import type { ReactNode } from "react";
import { focusClass } from "@/components/account-ui";
import { WorkspaceIcon } from "../../workspace-icon";
import { breakRecordingOptions, permittedBreakDuration, weekdays, type BreakRules, type ScheduleBreak } from "../schedule-storage";

const divider = "space-y-3 border-t border-[#ededed] py-4 first:border-0 first:pt-0 last:pb-0";
const field = `block min-h-[34px] w-full rounded-md border border-[#a3a3a3] bg-white px-3 py-1.5 disabled:border-[#dedede] disabled:text-[#999] ${focusClass}`;
const hint = "block text-xs leading-4 text-[#656565]";
const choice = `mt-0.5 size-4 shrink-0 accent-[#303030] ${focusClass}`;

export function BreakAdvancedSettings({ rules, timing, duration, workingDays, scheduledStart, defaultOpen, onChange }: {
  rules: BreakRules;
  timing: NonNullable<ScheduleBreak["timing"]>;
  duration: number;
  workingDays: string[];
  scheduledStart: boolean;
  defaultOpen: boolean;
  onChange: (patch: Partial<BreakRules>) => void;
}) {
  const selectedDays = weekdays.filter((day) => workingDays.includes(day) && rules.days?.includes(day));
  const timed = timing !== "flexible";
  const fixed = timing === "fixed";
  const frequency = fixed ? "once" : rules.frequency;
  const conditional = rules.requirement === "conditional";
  const mandatory = rules.requirement === "mandatory";
  const { usesBreakRecords, canFlagMissed, canRemindEnd, canNotifyManagers, values } = breakRecordingOptions(rules, scheduledStart);
  const extendedCutoff = permittedBreakDuration(duration, rules);

  return (
    <details open={defaultOpen} className="group rounded-lg border border-[#ededed] bg-white">
      <summary className={`flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg p-3 [&::-webkit-details-marker]:hidden ${focusClass}`}>
        <span><span className="block text-sm font-medium">Advanced settings</span><span className="mt-1 block">Break requirements and recording rules.</span></span>
        <WorkspaceIcon name="chevron" className="size-4 shrink-0 text-[#656565] group-open:rotate-180" />
      </summary>
      <div className="mx-3 border-t border-[#ededed] pt-3 pb-3">
        <section aria-labelledby="break-rules" className={divider}>
          <h3 id="break-rules" className="text-sm font-medium">Break rules</h3>
          <div className="space-y-1">
            <label htmlFor="break-requirement" className="block">Break requirement</label>
            <select id="break-requirement" className={field} value={rules.requirement}
              onChange={(event) => {
                const requirement = event.target.value as BreakRules["requirement"];
                onChange(requirement === "optional" ? { requirement, flagMissed: false } : { requirement });
              }}>
              <option value="mandatory">Mandatory</option>
              <option value="optional">Optional</option>
              <option value="conditional">Conditional</option>
            </select>
            <p className={hint}>{conditional ? "Required only when the shift meets the specified duration."
              : mandatory ? "Employees are required to take this break." : "Employees can choose whether to take this break."}</p>
          </div>
          {conditional && <div className="space-y-1">
            <label htmlFor="minimum-shift-duration" className="block">Minimum shift duration</label>
            <div className="flex min-h-[34px] items-center gap-2 rounded-md border border-[#a3a3a3] bg-white pr-3 focus-within:ring-2 focus-within:ring-[#007861]">
              <input id="minimum-shift-duration" type="number" step="any" aria-required="true" aria-describedby="minimum-shift-duration-unit"
                value={rules.minimumShiftHours ?? ""} onChange={(event) => onChange({
                  minimumShiftHours: event.target.value === "" ? undefined : Number(event.target.value),
                })}
                className="min-w-0 flex-1 rounded-md px-3 py-1.5 outline-none" />
              <span id="minimum-shift-duration-unit" className={`shrink-0 ${hint}`}>hours</span>
            </div>
          </div>}
          <div className="space-y-1">
            <label htmlFor="break-frequency" className="block">Frequency</label>
            <select id="break-frequency" className={field} value={frequency} disabled={fixed}
              onChange={(event) => onChange({ frequency: event.target.value as BreakRules["frequency"] })}>
              <option value="once">Once per shift</option>
              <option value="multiple">Multiple times</option>
              <option value="recurring">Recurring</option>
            </select>
            <p className={hint}>{frequency === "once" ? "Take the break once during each shift."
              : frequency === "multiple" ? "Take the break a specified number of times per shift." : "Take the break at regular intervals based on time worked."}</p>
          </div>
          {frequency === "multiple" && <div className={timed ? "grid gap-3 sm:grid-cols-2" : undefined}>
            <NumberField label="Breaks per shift" value={rules.occurrences} min={2} required onChange={(occurrences) => onChange({ occurrences })} />
            {timed && <NumberField label="Repeat every (minutes)" value={rules.interval} onChange={(interval) => onChange({ interval })} />}
          </div>}
          {frequency === "recurring" && <div className="space-y-1">
            <label htmlFor="break-repeat-after" className="block">Repeat after</label>
            <div className="flex min-h-[34px] items-center gap-2 rounded-md border border-[#a3a3a3] bg-white pr-3 focus-within:ring-2 focus-within:ring-[#007861]">
              <input id="break-repeat-after" type="number" min={1} max={1439} step={1} aria-required="true" aria-describedby="break-repeat-hint"
                value={rules.interval || ""} onChange={(event) => onChange({ interval: Number(event.target.value) })}
                className="min-w-0 flex-1 rounded-md px-3 py-1.5 outline-none" />
              <span className={`shrink-0 ${hint}`}>minutes</span>
            </div>
            <p id="break-repeat-hint" className={hint}>Minutes worked between breaks.</p>
          </div>}
          <Toggle label="Allow split breaks" checked={rules.split} onChange={(split) => onChange({ split })}>
            Allow employees to take the break in multiple intervals.
          </Toggle>
          {rules.split && <div className="ml-[26px] space-y-1">
            <label htmlFor="break-minimum-interval" className="block">Minimum interval</label>
            <div className="flex min-h-[34px] items-center gap-2 rounded-md border border-[#a3a3a3] bg-white pr-3 focus-within:ring-2 focus-within:ring-[#007861]">
              <input id="break-minimum-interval" type="number" step={1} aria-required="true" aria-describedby="break-minimum-interval-hint"
                value={rules.minimumSegmentMinutes ?? ""} onChange={(event) => onChange({
                  minimumSegmentMinutes: event.target.value === "" ? undefined : Number(event.target.value),
                })}
                className="min-w-0 flex-1 rounded-md px-3 py-1.5 outline-none" />
              <span className={`shrink-0 ${hint}`}>minutes</span>
            </div>
            <p id="break-minimum-interval-hint" className={hint}>Minimum duration of each break segment.</p>
          </div>}
          <Toggle label="Set duration limits" checked={rules.limitDuration} onChange={(limitDuration) => onChange({ limitDuration })}>
            Set the minimum and maximum break duration.
          </Toggle>
          {rules.limitDuration && <div className="ml-[26px] grid grid-cols-2 gap-2.5">
            <MinuteField id="break-minimum-duration" label="Minimum duration" value={rules.minimum} onChange={(minimum) => onChange({ minimum })} />
            <MinuteField id="break-maximum-duration" label="Maximum duration" value={rules.maximum} onChange={(maximum) => onChange({ maximum })} />
          </div>}
        </section>

        <fieldset className="space-y-3 border-t border-[#ededed] py-4" aria-labelledby="break-applicable-days">
          <h3 id="break-applicable-days" className="text-sm font-medium">Applicable days</h3>
          <label className="flex cursor-pointer items-start gap-2.5"><input type="radio" name="break-days" checked={rules.days === undefined}
            onChange={() => onChange({ days: undefined })} className={choice} /> All working days</label>
          <label className="flex cursor-pointer items-start gap-2.5"><input type="radio" name="break-days" checked={rules.days !== undefined}
            onChange={() => onChange({ days: [...workingDays] })} className={choice} /> Selected working days</label>
          {rules.days !== undefined && <div className="ml-[26px] space-y-1">
            <div role="group" aria-label="Working days for this break" className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {weekdays.map((day) => {
                const selected = selectedDays.includes(day);
                return <button key={day} type="button" disabled={!workingDays.includes(day)} aria-pressed={selected}
                  onClick={() => onChange({ days: selected ? selectedDays.filter((value) => value !== day) : [...selectedDays, day] })}
                  className={`min-h-[34px] cursor-pointer rounded-md border px-0.5 text-xs disabled:cursor-not-allowed disabled:border-[#ededed] disabled:bg-[#efefef] disabled:text-[#999] ${selected
                    ? "border-[#303030] bg-[#303030] text-white"
                    : "border-[#a3a3a3] bg-white hover:bg-[#f5f5f5]"} ${focusClass}`}>{day}</button>;
              })}
            </div>
            <p className={hint} aria-live="polite">{selectedDays.length} {selectedDays.length === 1 ? "day" : "days"} selected</p>
            {!workingDays.length && <p className={hint}>Select working days in the schedule first.</p>}
          </div>}
        </fieldset>

        <section aria-labelledby="break-recording" className={divider}>
          <h3 id="break-recording" className="text-sm font-medium">Break recording</h3>
          <div className="space-y-1">
            <label htmlFor="break-recording-method" className="block">Recording method</label>
            <select id="break-recording-method" className={field} value={rules.recording}
              onChange={(event) => onChange({ recording: event.target.value as BreakRules["recording"] })}>
              <option value="employee">Employee recorded</option>
              <option value="manager">Manager recorded</option>
              <option value="automatic">Automatic</option>
              <option value="none">No recording</option>
            </select>
            <p className={hint}>{rules.recording === "employee" ? "Employees record the start and end of their breaks."
              : rules.recording === "manager" ? "Managers record breaks on behalf of employees."
                : rules.recording === "automatic" ? "Break time is calculated from the configured rules." : "Break times are not recorded."}</p>
          </div>
          <Toggle label="Allow break correction requests" disabled={!usesBreakRecords} checked={values.corrections}
            onChange={(corrections) => onChange({ corrections })}>
            {rules.recording === "automatic" ? "Correction requests are required for automatically calculated breaks."
              : usesBreakRecords ? "Employees can request corrections to their recorded breaks." : "Requires a recorded or calculated break."}
          </Toggle>
        </section>

        <section aria-labelledby="break-exceptions" className={divider}>
          <h3 id="break-exceptions" className="text-sm font-medium">Exceptions</h3>
          <Toggle label="Flag missed breaks for review" disabled={!canFlagMissed}
            checked={values.flagMissed} onChange={(flagMissed) => onChange({ flagMissed })}>
            {!usesBreakRecords ? "Requires actual break records." : canFlagMissed ? "Flag required breaks that were not taken." : "Available for required breaks only."}
          </Toggle>
          <Toggle label="Flag extended breaks for review" disabled={!usesBreakRecords} checked={values.flagExtended} onChange={(flagExtended) => onChange({ flagExtended })}>
            {!usesBreakRecords ? "Requires actual break records." : values.flagExtended && Number.isInteger(extendedCutoff) && extendedCutoff > 0
              ? `Flag recorded breaks that exceed the ${extendedCutoff}-minute ${rules.limitDuration ? "maximum" : "standard"} duration.`
              : "Flag breaks that exceed the permitted duration."}
          </Toggle>
        </section>

        <section aria-labelledby="break-notifications" className={divider}>
          <h3 id="break-notifications" className="text-sm font-medium">Notifications</h3>
          <Toggle label="Remind employees to take a break" disabled={!timed} checked={timed && rules.remindStart}
            onChange={(remindStart) => onChange({ remindStart })}>
            {!timed && "Available for breaks with a specified time or work threshold."}
          </Toggle>
          {timed && rules.remindStart && <div className="ml-[26px]">
            <MinuteField id="break-start-reminder" label="Remind before break starts" value={rules.remindStartMinutes ?? 0}
              onChange={(remindStartMinutes) => onChange({ remindStartMinutes })} />
          </div>}
          <Toggle label="Remind employees before a break ends" disabled={!canRemindEnd} checked={values.remindEnd} onChange={(remindEnd) => onChange({ remindEnd })}>
            {!canRemindEnd && "Requires a recorded or scheduled break start time."}
          </Toggle>
          {values.remindEnd && <div className="ml-[26px]">
            <MinuteField id="break-end-reminder" label="Remind before break ends" value={rules.remindEndMinutes ?? 0}
              onChange={(remindEndMinutes) => onChange({ remindEndMinutes })} />
          </div>}
          <Toggle label="Notify managers of break exceptions" disabled={!canNotifyManagers} checked={values.notifyManagers}
            onChange={(notifyManagers) => onChange({ notifyManagers })}>
            {!canNotifyManagers && "Available when break exceptions are enabled."}
          </Toggle>
        </section>
      </div>
    </details>
  );
}

function Toggle({ label, checked, onChange, disabled, children }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return <label className="flex items-start gap-2.5">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className={choice} />
    <span><span className={disabled ? "text-[#999]" : undefined}>{label}</span>
      {children && <span className={`mt-1 ${hint}`}>{children}</span>}
    </span>
  </label>;
}

function MinuteField({ id, label, value, onChange }: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return <div className="min-w-0 space-y-1">
    <label htmlFor={id} className="block">{label}</label>
    <div className="flex min-h-[34px] items-center gap-1 rounded-md border border-[#a3a3a3] bg-white pr-2 focus-within:ring-2 focus-within:ring-[#007861] sm:pr-3">
      <input id={id} type="number" step="any" aria-required="true" aria-describedby={`${id}-unit`}
        value={value || ""} onChange={(event) => onChange(Number(event.target.value))}
        className="min-w-0 flex-1 rounded-md px-2 py-1.5 outline-none sm:px-3" />
      <span id={`${id}-unit`} className={`shrink-0 ${hint}`}>minutes</span>
    </div>
  </div>;
}

function NumberField({ label, value, min = 1, required, onChange }: {
  label: string;
  value: number;
  min?: number;
  required?: boolean;
  onChange: (value: number) => void;
}) {
  return <label className="block space-y-1"><span>{label}</span>
    <input type="number" min={min} max={1439} step={1} aria-required={required} value={value || ""}
      onChange={(event) => onChange(Number(event.target.value))} className={field} />
  </label>;
}
