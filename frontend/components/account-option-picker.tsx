"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { fieldClass, focusClass } from "@/components/account-ui";

export function AccountOptionPicker<Option extends { id: string; name: string }>({ selected, options, onChange, label, listLabel, disabled, inline = false, triggerId, triggerContent, optionContent, maxMenuHeight = 448 }: {
  selected: Option;
  options: readonly Option[];
  onChange: (option: Option) => void;
  label: string;
  listLabel: string;
  disabled?: boolean;
  inline?: boolean;
  triggerId?: string;
  triggerContent?: ReactNode;
  optionContent?: (option: Option) => ReactNode;
  maxMenuHeight?: number;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ above: boolean; maxHeight: number } | null>(null);

  useEffect(() => {
    if (!menu) return;

    const selected = list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: "nearest" });

    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setMenu(null);
    }

    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [menu]);

  function openMenu() {
    const bounds = trigger.current?.getBoundingClientRect();
    if (!bounds) return;
    const spaceBelow = window.innerHeight - bounds.bottom;
    const above = spaceBelow < Math.min(280, maxMenuHeight + 20) && bounds.top > spaceBelow;
    const available = above ? bounds.top : spaceBelow;
    setMenu({ above, maxHeight: Math.max(80, Math.min(maxMenuHeight, available - 20)) });
  }

  function closeMenu() {
    setMenu(null);
    trigger.current?.focus({ preventScroll: true });
  }

  function handleListKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;

    event.preventDefault();
    const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="option"]'));
    const last = options.length - 1;
    const current = options.findIndex((option) => option === document.activeElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? last
      : event.key === "ArrowDown" ? Math.min(current + 1, last) : Math.max(current - 1, 0);
    options[next]?.focus();
  }

  return (
    <div ref={root} className={inline ? "shrink-0" : "relative mt-1.5"} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setMenu(null);
    }}>
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={Boolean(menu)}
        aria-controls={menu ? id : undefined}
        disabled={disabled}
        onClick={() => menu ? closeMenu() : openMenu()}
        onKeyDown={(event) => {
          if (!menu && ["ArrowDown", "ArrowUp"].includes(event.key)) {
            event.preventDefault();
            openMenu();
          }
        }}
        className={`${inline ? "flex min-h-8 items-center" : `${fieldClass} w-full text-left`} cursor-pointer disabled:cursor-not-allowed ${focusClass}`}
      >
        <span className={`flex min-w-0 items-center text-sm ${inline ? "h-5 gap-1.5 border-r border-[#dedede] pr-2.5" : "w-full gap-2"}`} aria-hidden="true">
          {triggerContent ?? <span className="flex-1 truncate">{selected.name}</span>}
          <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className={`${inline ? "size-3" : "size-4"} shrink-0 text-[#575757]`}>
            <path d="m3 5 3 3 3-3" />
          </svg>
        </span>
      </button>
      {menu && (
        <div
          ref={list}
          id={id}
          role="listbox"
          aria-label={listLabel}
          onKeyDown={handleListKeys}
          style={{ maxHeight: menu.maxHeight }}
          className={`absolute z-20 overflow-y-auto overscroll-contain rounded-md border border-[#dedede] bg-white p-1.5 ${inline ? "inset-x-[-1px] space-y-1" : "inset-x-0"} ${menu.above ? "bottom-full mb-1" : "top-full mt-1"}`}
        >
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              role="option"
              aria-selected={selected.id === option.id}
              tabIndex={-1}
              disabled={disabled}
              onClick={() => {
                onChange(option);
                closeMenu();
              }}
              className="flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left text-xs text-[#5f5f5f] hover:bg-[#f5f5f5] focus-visible:bg-[#f5f5f5] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#007861] aria-selected:bg-[#f5f5f5] aria-selected:font-medium aria-selected:text-[#2d2e2e]"
            >
              {optionContent?.(option) ?? <span className="flex-1">{option.name}</span>}
              {!inline && (
                <span aria-hidden="true" className="size-3.5 shrink-0">
                  {selected.id === option.id && (
                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-full">
                      <path d="m3 8 3 3 7-7" />
                    </svg>
                  )}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
