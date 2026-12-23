"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { focusClass } from "@/components/account-ui";
import { WorkspaceIcon } from "../../workspace-icon";

type Option<Value extends string> = {
  value: Value;
  label: string;
  description: string;
  disabled?: boolean;
  hidden?: boolean;
};

export function DescriptiveSelect<Value extends string>({ label, options, value, disabled, onChange }: {
  label: string;
  options: readonly Option<Value>[];
  value: Value;
  disabled?: boolean;
  onChange: (value: Value) => void;
}) {
  const selected = options.findIndex((option) => option.value === value);
  const enabled = options.flatMap((option, index) => option.disabled || option.hidden ? [] : [index]);
  const initialActive = enabled.includes(selected) ? selected : enabled[0];
  const [active, setActive] = useState<number>();
  const open = active !== undefined;
  const labelId = useId();
  const descriptionId = useId();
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
    const option = options[index];
    if (!option || option.disabled || option.hidden) return;
    onChange(option.value);
    setActive(undefined);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    switch (event.key) {
      case "ArrowDown":
        setActive(active === undefined ? initialActive : enabled[Math.min(enabled.indexOf(active) + 1, enabled.length - 1)]);
        break;
      case "ArrowUp":
        setActive(active === undefined ? initialActive : enabled[Math.max(enabled.indexOf(active) - 1, 0)]);
        break;
      case "Home":
        setActive(enabled[0]);
        break;
      case "End":
        setActive(enabled[enabled.length - 1]);
        break;
      case "Enter":
      case " ":
        if (active === undefined) setActive(initialActive);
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
      <span id={labelId} className="block">{label}</span>
      <button type="button" role="combobox" disabled={disabled} aria-labelledby={labelId} aria-haspopup="listbox" aria-expanded={open}
        aria-describedby={descriptionId}
        aria-controls={open ? listId : undefined} aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onKeyDown={navigate} onBlur={() => setActive(undefined)} onClick={() => setActive(open ? undefined : initialActive)}
        className={`mt-1 flex min-h-[34px] w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-[#a3a3a3] bg-white px-3 py-1.5 text-left disabled:cursor-not-allowed disabled:border-[#dedede] disabled:text-[#999] ${focusClass}`}>
        {options[selected]?.label}
        <WorkspaceIcon name="chevron" className={`size-3.5 shrink-0 text-[#656565] ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={listId} role="listbox" aria-labelledby={labelId} className="absolute inset-x-0 z-10 mt-1 space-y-0.5 rounded-lg border border-[#ededed] bg-white p-2 shadow-lg">
          {options.map((option, index) => option.hidden ? null : (
            <button key={option.value} id={`${listId}-${index}`} type="button" role="option" aria-selected={index === selected} aria-disabled={option.disabled} tabIndex={-1}
              onPointerDown={(event) => event.preventDefault()} onClick={() => select(index)}
              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-[#f5f5f5] aria-disabled:cursor-not-allowed aria-disabled:opacity-60 ${index === active ? "bg-[#efefef]" : ""}`}>
              <span className="min-w-0">
                <span className="block leading-5">{option.label}</span>
                <span className="block text-[11px] leading-4 text-[#656565]">{option.description}</span>
              </span>
              {index === selected && <WorkspaceIcon name="check" className="size-4 shrink-0" />}
            </button>
          ))}
        </div>
      )}
      <p id={descriptionId} className="mt-1 text-[11px] leading-4 text-[#656565]">{options[selected]?.description}</p>
    </div>
  );
}
