"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { focusClass } from "@/components/account-ui";
import { WorkspaceIcon } from "../../workspace-icon";

const options = [
  { label: "Fixed schedule", description: "Employees work set hours on specified days." },
  { label: "Flexible schedule", description: "Employees complete required hours with flexible start and end times." },
];

export function ScheduleTypePicker({ flexible, onChange }: { flexible: boolean; onChange: (flexible: boolean) => void }) {
  const selected = flexible ? 1 : 0;
  const [active, setActive] = useState<number>();
  const open = active !== undefined;
  const labelId = useId();
  const listId = useId();
  const picker = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (picker.current && !event.composedPath().includes(picker.current)) setActive(undefined);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function select(index: number) {
    onChange(index === 1);
    setActive(undefined);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    switch (event.key) {
      case "ArrowDown":
        setActive((current) => current === undefined ? selected : Math.min(current + 1, options.length - 1));
        break;
      case "ArrowUp":
        setActive((current) => current === undefined ? selected : Math.max(current - 1, 0));
        break;
      case "Home":
        setActive(0);
        break;
      case "End":
        setActive(options.length - 1);
        break;
      case "Enter":
      case " ":
        if (active === undefined) setActive(selected);
        else select(active);
        break;
      case "Escape":
        if (!open) return;
        setActive(undefined);
        event.stopPropagation();
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  return (
    <div ref={picker} className="relative text-[13px]">
      <span id={labelId} className="block">Schedule type</span>
      <button type="button" role="combobox" aria-labelledby={labelId} aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? listId : undefined} aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onKeyDown={navigate} onBlur={() => setActive(undefined)} onClick={() => setActive(open ? undefined : selected)}
        className={`mt-1 flex min-h-[34px] w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-[#a3a3a3] bg-white px-3 py-1.5 text-left ${focusClass}`}>
        {options[selected].label}
        <WorkspaceIcon name="chevron" className={`size-3.5 shrink-0 text-[#656565] ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={listId} role="listbox" aria-labelledby={labelId} className="absolute inset-x-0 top-full z-10 mt-1 space-y-0.5 rounded-lg border border-[#ededed] bg-white p-2 shadow-lg">
          {options.map((option, index) => (
            <button key={option.label} id={`${listId}-${index}`} type="button" role="option" aria-selected={index === selected} tabIndex={-1}
              onPointerDown={(event) => event.preventDefault()} onClick={() => select(index)}
              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-[#f5f5f5] ${index === active ? "bg-[#efefef]" : ""}`}>
              <span className="min-w-0">
                <span className="block leading-5">{option.label}</span>
                <span className="block text-[11px] leading-4 text-[#656565]">{option.description}</span>
              </span>
              {index === selected && <WorkspaceIcon name="check" className="size-4 shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
