"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { focusClass } from "@/components/account-ui";

export const defaultDialingOption = { id: "IN", name: "India", code: "+91" };

const dialingOptions = [
  { id: "AU", name: "Australia", code: "+61" },
  { id: "BD", name: "Bangladesh", code: "+880" },
  { id: "CA", name: "Canada", code: "+1" },
  { id: "FR", name: "France", code: "+33" },
  { id: "DE", name: "Germany", code: "+49" },
  defaultDialingOption,
  { id: "ID", name: "Indonesia", code: "+62" },
  { id: "JP", name: "Japan", code: "+81" },
  { id: "NP", name: "Nepal", code: "+977" },
  { id: "SG", name: "Singapore", code: "+65" },
  { id: "GB", name: "United Kingdom", code: "+44" },
  { id: "US", name: "United States", code: "+1" },
  { id: "AE", name: "United Arab Emirates", code: "+971" },
  { id: "other", name: "Other country code", code: "" },
];

type DialingOption = (typeof dialingOptions)[number];

function CountryFlag({ id }: { id: string }) {
  if (id === "other") return <span className="w-5 shrink-0" aria-hidden="true" />;

  return <Image unoptimized src={`/flags/${id.toLowerCase()}.png`} alt="" width={20} height={16} className="h-4 w-5 shrink-0 rounded-[2px] object-contain object-left" />;
}

export function CountryCodePicker({ country, onChange, disabled }: {
  country: DialingOption;
  onChange: (country: DialingOption) => void;
  disabled: boolean;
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
    const above = spaceBelow < 280 && bounds.top > spaceBelow;
    const available = above ? bounds.top : spaceBelow;
    setMenu({ above, maxHeight: Math.max(80, Math.min(448, available - 20)) });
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
    <div ref={root} className="shrink-0" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setMenu(null);
    }}>
      <button
        ref={trigger}
        type="button"
        aria-label={`Country calling code: ${country.name} ${country.code}`.trim()}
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
        className={`flex min-h-8 cursor-pointer items-center disabled:cursor-not-allowed ${focusClass}`}
      >
        <span className="flex h-5 items-center gap-1.5 border-r border-[#dedede] pr-2.5 text-sm" aria-hidden="true">
          <CountryFlag id={country.id} />
          {country.code || "+"}
          <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className="size-3 text-[#575757]">
            <path d="m3 5 3 3 3-3" />
          </svg>
        </span>
      </button>
      {menu && (
        <div
          ref={list}
          id={id}
          role="listbox"
          aria-label="Country calling codes"
          onKeyDown={handleListKeys}
          style={{ maxHeight: menu.maxHeight }}
          className={`absolute inset-x-[-1px] z-20 space-y-1 overflow-y-auto overscroll-contain rounded-md border border-[#dedede] bg-white p-1.5 ${menu.above ? "bottom-full mb-1" : "top-full mt-1"}`}
        >
          {dialingOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              role="option"
              aria-selected={country.id === option.id}
              tabIndex={-1}
              disabled={disabled}
              onClick={() => {
                onChange(option);
                closeMenu();
              }}
              className="flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left text-xs text-[#5f5f5f] hover:bg-[#f5f5f5] focus-visible:bg-[#f5f5f5] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#007861] aria-selected:bg-[#f5f5f5] aria-selected:font-medium aria-selected:text-[#2d2e2e]"
            >
              <CountryFlag id={option.id} />
              <span className="flex-1">{option.name}</span>
              <span className="shrink-0 tabular-nums">{option.code}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
