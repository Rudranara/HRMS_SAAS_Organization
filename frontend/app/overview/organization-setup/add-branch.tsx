"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { focusClass } from "@/components/account-ui";
import { WorkspaceIcon } from "../workspace-icon";
import type { WorkLocation } from "./add-work-location";

const card = "space-y-3 rounded-lg border border-[#ededed] bg-white p-3";
const field = `h-[34px] w-full rounded-md border border-[#a3a3a3] bg-white px-3 ${focusClass}`;

export function AddBranch({ branches, locations, initial, onSave, onClose }: {
  initial?: { name: string; code: string };
  branches: string[];
  locations: WorkLocation[];
  onSave: (name: string, code: string, locations: WorkLocation[]) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const visibleLocations = locations.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()));
  const [selected, setSelected] = useState<WorkLocation[]>(() => locations.filter((row) => initial && row.branch === initial.name));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (open) search.current?.focus();
  }, [open]);

  function toggle(location: WorkLocation) {
    setSelected((current) => current.some((row) => row.name === location.name)
      ? current.filter((row) => row.name !== location.name) : [...current, location]);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    if (!name || branches.some((branch) => branch.toLowerCase() === name.toLowerCase())) {
      setError(name ? "That branch name is already in use." : "Enter a branch name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(name, String(data.get("code") ?? "").trim(), selected);
      dialog.current?.close();
    } catch (cause) {
      setError(cause instanceof Error && cause.message === "That branch name is already in use." ? cause.message : "Couldn’t save this branch. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="add-branch-title"
      onClick={(event) => {
        if (open && !picker.current?.contains(event.target as Node)) setOpen(false);
      }}
      onCancel={(event) => { if (saving || open) event.preventDefault(); if (open) { setOpen(false); trigger.current?.focus(); } }}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-[30rem] overflow-hidden bg-[#f7f7f7] text-[#303030] shadow-xl backdrop:bg-black/40 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out starting:open:translate-x-full">
      <form onSubmit={save} className="flex h-full min-h-0 flex-col text-[13px] leading-5">
        <header className="flex min-h-[53px] shrink-0 items-center justify-between border-b border-[#ededed] bg-white px-4">
          <h2 id="add-branch-title" className="text-base font-semibold">{initial ? "Edit branch" : "Add branch"}</h2>
          <button type="button" disabled={saving} aria-label="Close" className={`grid size-7 place-items-center rounded text-[#656565] hover:bg-[#f5f5f5] ${focusClass}`} onClick={() => dialog.current?.close()}><WorkspaceIcon name="close" /></button>
        </header>
        <fieldset disabled={saving} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <section className={card}>
            <h3 className="text-sm font-medium">Branch details</h3>
            <label className="block space-y-1"><span>Branch name</span>
              <input name="name" defaultValue={initial?.name} required maxLength={120} className={field} onChange={() => setError("")} />
            </label>
            {error && <p role="alert" className="text-[#9e2a29]">{error}</p>}
            <label className="block space-y-1"><span className="flex justify-between">Branch code <span className="text-xs text-[#737373]">Optional</span></span>
              <input name="code" defaultValue={initial?.code} maxLength={120} className={field} />
            </label>
          </section>
          <section className={card}>
            <div><h3 className="text-sm font-medium">Work locations</h3>
              <p className="mt-1">Select the work locations to associate with this branch.</p>
            </div>
            <div ref={picker} className="relative">
              <button type="button" ref={trigger} aria-expanded={open} disabled={!locations.length} onClick={() => { setQuery(""); setOpen(!open); }} className={`${field} flex items-center justify-between gap-2`}>
                {selected.length ? `${selected.length} work location${selected.length === 1 ? "" : "s"} selected` : locations.length ? "Select work locations" : "No work locations available"}
                <WorkspaceIcon name="chevron" />
              </button>
              {open && <div className="mt-1.5 space-y-1.5 rounded-lg border border-[#ededed] bg-white p-2 shadow-md">
                <div className="relative">
                  <WorkspaceIcon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#656565]" />
                  <input ref={search} type="search" aria-label="Search work locations" placeholder="Search work locations"
                    value={query} onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
                    className={`h-8 w-full rounded-md border border-[#cecece] pr-2 pl-9 ${focusClass}`} />
                </div>
                <div className="max-h-48 space-y-1 overflow-y-auto" role="group" aria-label="Work locations">
                  {visibleLocations.map((row) => <label key={row.name} className="flex min-h-8 cursor-pointer items-center gap-2 rounded px-2 hover:bg-[#f7f7f7] has-checked:bg-[#f0f0f0]">
                    <input type="checkbox" className="size-4 shrink-0 accent-[#303030]" checked={selected.some((item) => item.name === row.name)} onChange={() => toggle(row)} />{row.name}
                  </label>)}
                  {!visibleLocations.length && <p role="status" className="px-2 py-1.5 text-[#656565]">No matching work locations.</p>}
                </div>
              </div>}
            </div>
            {!!selected.length && <div className="flex flex-wrap gap-1">{selected.map((row) => <button type="button" key={row.name}
              aria-label={`Remove ${row.name}`} onClick={() => toggle(row)} className={`flex items-center gap-2 rounded bg-[#f7f7f7] px-2 py-1 ${focusClass}`}>
              {row.name}<WorkspaceIcon name="close" className="size-3" />
            </button>)}</div>}
          </section>
        </fieldset>
        <footer className="flex shrink-0 justify-end gap-2 border-t border-[#ededed] bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button type="button" disabled={saving} onClick={() => dialog.current?.close()} className={`rounded-md border border-[#dedede] bg-[#f7f7f7] px-3 py-1.5 ${focusClass}`}>Cancel</button>
          <button type="submit" disabled={saving} className={`rounded-md bg-[#303030] px-3 py-1.5 font-medium text-white ${focusClass}`}>
            {initial ? (saving ? "Updating…" : "Update") : (saving ? "Saving…" : "Save")}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
