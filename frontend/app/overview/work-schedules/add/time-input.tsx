"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { focusClass } from "@/components/account-ui";
import { WorkspaceIcon } from "../../workspace-icon";

const clockPattern = /^(?:0?[1-9]|1[0-2])(?::([0-5]\d))?\s*(?:AM|PM)$/i;
const storedPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const hours = Array.from({ length: 12 }, (_, index) => String(index || 12).padStart(2, "0"));
const minutes = Array.from({ length: 12 }, (_, index) => String(index * 5).padStart(2, "0"));
const periods = ["AM", "PM"];
const pickerGap = 4;
const viewportPadding = 8;

export function formatTimeInputValue(value: string) {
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

function TimeColumn({ label, options, value, onChange, expanded }: {
  label: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
  expanded: boolean;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const column = list.current;
    const selected = column?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!expanded || !column || !selected) return;

    const firstVisible = column.scrollTop;
    const lastVisible = firstVisible + column.clientHeight;
    const optionBottom = selected.offsetTop + selected.offsetHeight;
    if (selected.offsetTop < firstVisible) column.scrollTop = selected.offsetTop;
    if (optionBottom > lastVisible) column.scrollTop = optionBottom - column.clientHeight;
  }, [expanded, value]);

  return (
    <div ref={list} role="listbox" tabIndex={0} aria-label={label} aria-activedescendant={`${id}-${value}`}
      className="relative h-full overflow-y-auto overscroll-y-contain p-1 outline-none [scrollbar-width:none] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#007861] [&::-webkit-scrollbar]:hidden"
      onKeyDown={(event) => {
        const index = options.indexOf(value);
        let next = index;
        switch (event.key) {
          case "ArrowUp": next = Math.max(0, index - 1); break;
          case "ArrowDown": next = Math.min(options.length - 1, index + 1); break;
          case "Home": next = 0; break;
          case "End": next = options.length - 1; break;
          default: return;
        }
        event.preventDefault();
        onChange(options[next]);
      }}>
      {options.map((option) => (
        <button key={option} id={`${id}-${option}`} type="button" role="option" tabIndex={-1}
          aria-selected={option === value}
          className="block h-10 w-full cursor-pointer rounded text-center tabular-nums outline-none hover:bg-[#f3f3f3] aria-selected:bg-[#006b56] aria-selected:font-medium aria-selected:text-white"
          onClick={() => {
            onChange(option);
            list.current?.focus({ preventScroll: true });
          }}>
          {option}
        </button>
      ))}
    </div>
  );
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
  const storedMinute = value.slice(3, 5);
  const minuteOptions = storedMinute && !minutes.includes(storedMinute) ? [...minutes, storedMinute].sort() : minutes;

  function positionPicker() {
    const panel = popup.current;
    const anchor = trigger.current?.parentElement?.getBoundingClientRect();
    if (!panel || !anchor) return;
    const left = Math.max(viewportPadding, Math.min(anchor.left, window.innerWidth - panel.offsetWidth - viewportPadding));
    const top = anchor.bottom + pickerGap;
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.style.maxHeight = `${Math.max(0, window.innerHeight - top - viewportPadding)}px`;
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
    const current = value || `${String(now.getHours()).padStart(2, "0")}:${minutes[Math.floor(now.getMinutes() / 5)]}`;
    const display = formatTimeInputValue(current);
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
        autoComplete="off" placeholder="hh:mm AM/PM" value={draft ?? formatTimeInputValue(value)}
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
            const panel = event.currentTarget;
            const field = trigger.current?.parentElement;
            panel.style.removeProperty("max-height");
            if (field && field.getBoundingClientRect().bottom + pickerGap + panel.offsetHeight > window.innerHeight - viewportPadding) {
              field.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
            }
            positionPicker();
            panel.querySelector<HTMLElement>('[role="listbox"]')?.focus({ preventScroll: true });
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closePicker();
          } else if (event.key === "Enter" && event.target instanceof HTMLElement && event.target.getAttribute("role") === "listbox") {
            event.preventDefault();
            applyTime();
          }
        }}
        className="fixed inset-auto m-0 hidden w-[174px] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-md border border-[#dedede] bg-white text-sm text-[#292929] shadow-lg [&:popover-open]:flex">
        <div className="grid h-56 min-h-0 grid-cols-3 grid-rows-1 divide-x divide-[#e5e5e5]">
          <TimeColumn label="Hour" options={hours} value={selection.hour} expanded={expanded}
            onChange={(hour) => setSelection((current) => ({ ...current, hour }))} />
          <TimeColumn label="Minute" options={minuteOptions} value={selection.minute} expanded={expanded}
            onChange={(minute) => setSelection((current) => ({ ...current, minute }))} />
          <TimeColumn label="AM/PM" options={periods} value={selection.period} expanded={expanded}
            onChange={(period) => setSelection((current) => ({ ...current, period }))} />
        </div>
        <div className="flex shrink-0 justify-end gap-1 border-t border-[#e5e5e5] p-2">
          <button type="button" onClick={closePicker}
            className={`h-8 cursor-pointer rounded px-3 text-[13px] font-medium text-[#006b56] hover:bg-[#f1f7f5] ${focusClass}`}>Cancel</button>
          <button type="button" onClick={applyTime}
            className={`h-8 cursor-pointer rounded px-3 text-[13px] font-medium text-[#006b56] hover:bg-[#f1f7f5] ${focusClass}`}>OK</button>
        </div>
      </div>
    </div>
  );
}
