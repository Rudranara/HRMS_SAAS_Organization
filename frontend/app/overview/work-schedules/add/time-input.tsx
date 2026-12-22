"use client";

import { useEffect, useId, useRef, useState } from "react";
import { focusClass } from "@/components/account-ui";
import { WorkspaceIcon } from "../../workspace-icon";

const clockPattern = /^(?:0?[1-9]|1[0-2])(?::([0-5]\d))?\s*(?:AM|PM)$/i;
const storedPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const hours = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0"));
const minutes = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, "0"));
const optionList = `w-full rounded-md border border-[#dedede] bg-white p-1 text-center ${focusClass}`;

function displayTime(value: string) {
  if (!value) return "";
  const hour = Number(value.slice(0, 2));
  return `${String(hour % 12 || 12).padStart(2, "0")}:${value.slice(3, 5)} ${hour < 12 ? "AM" : "PM"}`;
}

function parseTime(text: string) {
  const value = text.trim();
  if (storedPattern.test(value)) return value;
  const match = clockPattern.exec(value);
  if (!match) return "";
  const hour = Number.parseInt(value, 10) % 12 + (value.toUpperCase().endsWith("PM") ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${match[1] ?? "00"}`;
}

export function TimeInput({ id, label, value, onChange, className, required, describedBy }: {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  required?: boolean;
  describedBy?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [selection, setSelection] = useState({ hour: "12", minute: "00", period: "AM" });
  const [expanded, setExpanded] = useState(false);
  const popupId = useId();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const hoursList = useRef<HTMLSelectElement>(null);

  function positionPicker() {
    const panel = popup.current;
    const anchor = trigger.current?.getBoundingClientRect();
    if (!panel || !anchor) return;
    const left = Math.max(8, Math.min(anchor.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - 8));
    const below = anchor.bottom + 4;
    const top = below + panel.offsetHeight <= window.innerHeight - 8 ? below : Math.max(8, anchor.top - panel.offsetHeight - 4);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  useEffect(() => {
    if (!expanded) return;
    window.addEventListener("resize", positionPicker);
    window.addEventListener("scroll", positionPicker, true);
    return () => {
      window.removeEventListener("resize", positionPicker);
      window.removeEventListener("scroll", positionPicker, true);
    };
  }, [expanded]);

  function preparePicker() {
    const panel = popup.current;
    if (panel?.matches(":popover-open")) return;
    if (!panel?.showPopover) {
      input.current?.focus();
      return;
    }
    const now = new Date();
    const current = value || `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const display = displayTime(current);
    setSelection({ hour: display.slice(0, 2), minute: display.slice(3, 5), period: display.slice(6) });
  }

  function closePicker() {
    popup.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }

  function applyTime() {
    const { hour, minute, period } = selection;
    input.current?.setCustomValidity("");
    setDraft(null);
    onChange(parseTime(`${hour}:${minute} ${period}`));
    closePicker();
  }

  return (
    <div className={`relative flex h-[34px] min-w-0 items-center rounded-md border border-[#a3a3a3] bg-white text-xs focus-within:ring-2 focus-within:ring-[#007861] sm:text-[13px] ${className ?? ""}`}>
      <input ref={input} id={id} type="text" aria-label={label} aria-describedby={describedBy} required={required}
        autoComplete="off" placeholder="hh:mm AM/PM" value={draft ?? displayTime(value)}
        className="min-w-0 flex-1 rounded-md px-2 outline-none sm:px-3"
        onChange={(event) => {
          const text = event.target.value;
          const parsed = parseTime(text);
          event.target.setCustomValidity(text.trim() && !parsed ? "Enter a time such as 09:00 AM or 06:00 PM." : "");
          setDraft(text);
          onChange(parsed);
        }}
        onBlur={() => { if (value || !draft?.trim()) setDraft(null); }} />
      <button ref={trigger} type="button" aria-label={`Open ${label.toLowerCase()} picker`} aria-haspopup="dialog"
        aria-expanded={expanded} popoverTarget={popupId} onClick={preparePicker}
        className={`grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-[#656565] hover:text-[#242424] ${focusClass}`}>
        <WorkspaceIcon name="clock" className="size-4" />
      </button>
      <div ref={popup} id={popupId} role="dialog" aria-label={`${label} picker`} popover="auto"
        onToggle={(event) => {
          const open = event.currentTarget.matches(":popover-open");
          setExpanded(open);
          if (open) {
            positionPicker();
            hoursList.current?.focus({ preventScroll: true });
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closePicker();
          } else if (event.key === "Enter" && event.target instanceof HTMLSelectElement) {
            event.preventDefault();
            applyTime();
          }
        }}
        className="fixed inset-auto m-0 hidden max-h-[calc(100dvh-1rem)] w-60 max-w-[calc(100vw-1rem)] overflow-auto rounded-lg border border-[#dedede] bg-white p-3 text-[13px] text-[#292929] shadow-lg [&:popover-open]:block">
        <div className="grid grid-cols-3 gap-2">
          <div className="space-y-1">
            <label htmlFor={`${popupId}-hour`} className="block">Hour</label>
            <select id={`${popupId}-hour`} ref={hoursList} size={5} value={selection.hour} className={optionList}
              onChange={(event) => setSelection({ ...selection, hour: event.target.value })}>
              {hours.map((hour) => <option key={hour} value={hour}>{hour}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${popupId}-minute`} className="block">Minute</label>
            <select id={`${popupId}-minute`} size={5} value={selection.minute} className={optionList}
              onChange={(event) => setSelection({ ...selection, minute: event.target.value })}>
              {minutes.map((minute) => <option key={minute} value={minute}>{minute}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${popupId}-period`} className="block">AM/PM</label>
            <select id={`${popupId}-period`} size={2} value={selection.period} className={optionList}
              onChange={(event) => setSelection({ ...selection, period: event.target.value })}>
              <option value="AM">AM</option>
              <option value="PM">PM</option>
            </select>
          </div>
        </div>
        <button type="button" onClick={applyTime}
          className={`mt-3 ml-auto block cursor-pointer rounded-md bg-[#303030] px-3 py-1.5 text-white hover:bg-[#454545] ${focusClass}`}>Set time</button>
      </div>
    </div>
  );
}
