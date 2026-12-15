"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { fieldClass, focusClass } from "@/components/account-ui";

export function AccountOptionPicker<Option extends { id: string; name: string }>({ selected, options, onChange, label, listLabel, disabled, inline = false, compact = false, triggerId, triggerContent, optionContent, searchPlaceholder, placement, maxMenuHeight = 448 }: {
  selected: Option | null;
  options: readonly Option[];
  onChange: (option: Option) => void;
  label: string;
  listLabel: string;
  disabled?: boolean;
  inline?: boolean;
  compact?: boolean;
  triggerId?: string;
  triggerContent?: ReactNode;
  optionContent?: (option: Option) => ReactNode;
  searchPlaceholder?: string;
  placement?: "above" | "below";
  maxMenuHeight?: number;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<{ above: boolean; maxHeight: number } | null>(null);

  const filter = query.trim().toLowerCase();
  const visibleOptions = filter ? options.filter(({ id, name }) => name.toLowerCase().includes(filter) || id.toLowerCase() === filter) : options;

  useEffect(() => {
    if (!menu) return;

    if (placement) {
      const scrollArea = root.current?.closest("[data-option-picker-boundary]");
      const boundary = scrollArea?.getBoundingClientRect();
      const popup = panel.current?.getBoundingClientRect();
      if (scrollArea && boundary && popup) {
        if (placement === "above") {
          scrollArea.scrollTop -= Math.max(0, Math.max(0, boundary.top) - popup.top + 4);
        } else {
          scrollArea.scrollTop += Math.max(0, popup.bottom - Math.min(boundary.bottom, window.innerHeight) + 4);
        }
      }
    }

    const results = list.current;
    const firstOption = results?.querySelector<HTMLButtonElement>('[role="option"]');
    const activeOption = results?.querySelector<HTMLButtonElement>('[aria-selected="true"]') ?? firstOption;
    if (search.current) {
      search.current.focus({ preventScroll: true });
      if (results && activeOption && firstOption) {
        results.scrollTop = activeOption.offsetTop - firstOption.offsetTop - activeOption.offsetHeight * 3;
      }
    } else {
      activeOption?.focus({ preventScroll: true });
      activeOption?.scrollIntoView({ block: "nearest" });
    }

    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setMenu(null);
    }

    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [menu, placement]);

  function openMenu() {
    const button = trigger.current;
    if (!button) return;

    const scrollArea = root.current?.closest("[data-option-picker-boundary]");
    const boundary = scrollArea?.getBoundingClientRect();
    const top = Math.max(0, boundary?.top ?? 0);
    const bottom = Math.min(window.innerHeight, boundary?.bottom ?? window.innerHeight);
    const bounds = button.getBoundingClientRect();
    const spaceBelow = bottom - bounds.bottom;
    const spaceAbove = bounds.top - top;
    const above = placement ? placement === "above" : spaceBelow < Math.min(280, maxMenuHeight + 20) && spaceAbove > spaceBelow;
    const available = placement && scrollArea ? bottom - top - bounds.height : above ? spaceAbove : spaceBelow;
    setQuery("");
    setMenu({ above, maxHeight: Math.max(80, Math.min(maxMenuHeight, available - 12)) });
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
    const typing = event.target === search.current;
    if (typing && event.key === "Enter") {
      event.preventDefault();
      const match = list.current?.querySelector<HTMLButtonElement>(filter ? '[role="option"]' : '[aria-selected="true"]');
      match?.click();
      return;
    }
    const keys = typing ? ["ArrowDown", "ArrowUp"] : ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;

    event.preventDefault();
    const options = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button[role="option"]') ?? []);
    const last = options.length - 1;
    const current = options.findIndex((option) => option === document.activeElement);
    const next = current === -1 && event.key === "ArrowUp" ? last
      : event.key === "Home" ? 0 : event.key === "End" ? last
      : event.key === "ArrowDown" ? Math.min(current + 1, last) : Math.max(current - 1, 0);
    options[next]?.focus();
  }

  const triggerClass = inline ? "flex min-h-8 items-center" : compact
    ? "flex h-[34px] w-full items-center rounded-lg border border-[#a3a3a3] bg-white px-3 text-left"
    : `${fieldClass} w-full text-left`;

  return (
    <div ref={root} className={inline ? "shrink-0" : compact ? "relative" : "relative mt-1.5"} onBlur={(event) => {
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
        className={`${triggerClass} cursor-pointer disabled:cursor-not-allowed ${focusClass}`}
      >
        <span className={`flex min-w-0 items-center ${compact ? "text-[13px]" : "text-sm"} ${inline ? "h-5 gap-1.5 border-r border-[#dedede] pr-2.5" : "w-full gap-2"}`} aria-hidden="true">
          {triggerContent ?? <span className="flex-1 truncate">{selected?.name}</span>}
          <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className={`${inline ? "size-3" : "size-4"} shrink-0 text-[#575757] ${compact && menu ? "rotate-180" : ""}`}>
            <path d="m3 5 3 3 3-3" />
          </svg>
        </span>
      </button>
      {menu && (
        <div
          ref={panel}
          onKeyDown={handleListKeys}
          style={{ maxHeight: menu.maxHeight }}
          className={`absolute z-20 flex flex-col overflow-hidden rounded-md border border-[#dedede] bg-white p-1.5 ${compact ? "shadow-md" : ""} ${inline ? "inset-x-[-1px]" : "inset-x-0"} ${menu.above ? "bottom-full mb-1" : "top-full mt-1"}`}
        >
          {searchPlaceholder && (
            <label className="mb-1 flex h-8 shrink-0 items-center gap-2 rounded-md border border-[#dedede] bg-[#fafafa] px-2 text-[#656565] focus-within:border-[#008269]">
              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" className="size-3.5 shrink-0">
                <circle cx="7" cy="7" r="4.25" />
                <path d="m10 10 3 3" />
              </svg>
              <input
                ref={search}
                type="search"
                aria-label={searchPlaceholder}
                aria-controls={id}
                value={query}
                placeholder={searchPlaceholder}
                autoComplete="off"
                onChange={(event) => {
                  setQuery(event.target.value);
                  if (list.current) list.current.scrollTop = 0;
                }}
                className="min-w-0 flex-1 bg-transparent text-xs text-[#2d2e2e] outline-none"
              />
            </label>
          )}
          <div ref={list} id={id} role="listbox" aria-label={listLabel}
            className={`min-h-0 overflow-y-auto overscroll-contain ${compact ? "[scrollbar-width:thin]" : ""} ${inline ? "space-y-1" : ""}`}
          >
            {visibleOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={selected?.id === option.id}
                tabIndex={-1}
                disabled={disabled}
                onClick={() => {
                  onChange(option);
                  closeMenu();
                }}
                className={`flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left ${compact ? "text-[13px]" : "text-xs"} text-[#5f5f5f] hover:bg-[#f5f5f5] focus-visible:bg-[#f5f5f5] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#007861] aria-selected:bg-[#f5f5f5] aria-selected:font-medium aria-selected:text-[#2d2e2e]`}
              >
                {optionContent?.(option) ?? <span className="flex-1">{option.name}</span>}
                {!inline && (
                  <span aria-hidden="true" className="size-3.5 shrink-0">
                    {selected?.id === option.id && (
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-full">
                        <path d="m3 8 3 3 7-7" />
                      </svg>
                    )}
                  </span>
                )}
              </button>
            ))}
          </div>
          {visibleOptions.length === 0 && <p role="status" className="px-2 py-1.5 text-xs text-[#656565]">No matching options.</p>}
        </div>
      )}
    </div>
  );
}
