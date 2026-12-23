const icons = {
  check: "m5 12 4 4 10-10",
  sparkles: "m10 4 1.8 5.8L18 12l-6.2 2.2L10 20l-1.8-5.8L2 12l6.2-2.2L10 4zm9-3 .8 2.2L22 4l-2.2.8L19 7l-.8-2.2L16 4l2.2-.8L19 1z",
  branches: "M9 3h6v5H9zM3 16h6v5H3zm12 0h6v5h-6zM12 8v4m-6 4v-4h12v4",
  edit: "m4 16-1 5 5-1L20 8l-4-4L4 16zm10-10 4 4",
  copy: "M8 8h12v12H8zM16 8V4H4v12h4",
  circleCheck: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM8 12l3 3 5-6",
  trash: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  warehouse: "M2 21V8l10-5 10 5v13H2zm4 0V11h12v10M6 14h12M6 17h12",
  headquarters: "M2 21h20M5 21V4h7v17m0-13 7 5v8",
  overview: "M3 3h7v10H3zM14 3h7v6h-7zM3 17h7v4H3zM14 13h7v8h-7z",
  activity: "M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zM7 15l3-4 3 2 4-5",
  building: "M5 21V4h14v17H5zm5 0v-4h4v4M9 8h.01M15 8h.01M9 12h.01M15 12h.01",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4m-2-12a4 4 0 0 1 0 8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zm-10-5v5l3 2",
  meal: "M3 12h18a9 9 0 0 1-5 7.8V22H8v-2.2A9 9 0 0 1 3 12Zm4-3c-2-2 2-3 0-5m5 5c-2-2 2-3 0-5m5 5c-2-2 2-3 0-5",
  cup: "M3 9h13v9a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Zm13 0h2a3 3 0 0 1 0 6h-2M6 6V3m4 3V3m4 3V3",
  wallet: "M20 8V6H6a3 3 0 0 0 0 6h14v8H6a3 3 0 0 1-3-3V9m17 4h-4a2 2 0 1 0 0 4h4",
  box: "m12 2 9 5v10l-9 5-9-5V7l9-5zm0 20V12M3 7l9 5 9-5M8 4.2l9 5",
  files: "M8 3h7l5 5v13H8zm7 0v6h5M4 7v14M11 13h6m-6 4h6",
  megaphone: "M3 9v6h5l11 4V5L8 9H3zm5 6 2 6h3l-2-5m8-6a2 2 0 0 1 0 4",
  chart: "M4 20v-6m5 6V9m6 11V4m5 16V8",
  card: "M3 5h18v14H3zm0 5h18m-14 5h3",
  shield: "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11zm-3-10 2 2 4-4",
  chevron: "m6 9 6 6 6-6",
  chevrons: "m8 9 4-4 4 4m-8 6 4 4 4-4",
  right: "m10 8 4 4-4 4",
  arrow: "M4 12h15m-6-6 6 6-6 6",
  back: "M20 12H5m6-6-6 6 6 6",
  plus: "M12 5v14M5 12h14",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  close: "m6 6 12 12M18 6 6 18",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v5m0-8h.01",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 20a2 2 0 0 0 4 0",
  external: "M7 17 17 7M8 7h9v9",
  search: "m21 21-4.3-4.3M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0z",
  mail: "M3 5h18v14H3zm0 2 9 6 9-6",
  globe: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM2 12h20m-10-10a15 15 0 0 1 0 20 15 15 0 0 1 0-20z",
  plug: "M8 3v6m8-6v6M6 9h12v3a6 6 0 0 1-12 0zm6 9v3",
  import: "M6 3h8l4 4v14H6zm8 0v5h4m-6 9v-6m-3 3 3-3 3 3",
} as const;

export type WorkspaceIconName = keyof typeof icons;

export function WorkspaceIcon({ name, className = "size-4" }: { name: WorkspaceIconName; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={icons[name]} />
    </svg>
  );
}
