"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { focusClass } from "@/components/account-ui";
import { requestClassification } from "../../account-session";
import { WorkspaceIcon } from "../workspace-icon";

type ReviewItem = { id: string; name: string; description: string; suggested: boolean };
type Draft = { key: string; id?: string; name: string; description: string; suggestion?: { name: string; description: string } };
function isSuggested(row: Draft) {
  return row.suggestion?.name === row.name && row.suggestion.description === row.description;
}
const button = `inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-[#dedede] px-3 text-[13px] font-medium ${focusClass}`;

function Sparkle() {
  return <span role="img" aria-label="Suggested based on your industry" className="inline-flex shrink-0 text-violet-600"><WorkspaceIcon name="sparkles" /></span>;
}

export function ClassificationReview({ kind, onClose, onSaved, previousSelection }: {
  kind: "departments" | "designations" | "employmentTypes";
  onClose: () => void; onSaved: (reviewed: boolean) => void; previousSelection?: string[];
}) {
  const employment = kind === "employmentTypes";
  const singular = employment ? "employment type" : kind === "departments" ? "department" : "designation";
  const plural = employment ? "employment types" : kind;
  const title = plural.charAt(0).toUpperCase() + plural.slice(1);
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Draft[]>([]);
  const [version, setVersion] = useState<number>();
  const [editing, setEditing] = useState<Draft | "new">();
  const [menu, setMenu] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await requestClassification(kind, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const { data }: { data: Partial<Record<typeof kind, ReviewItem[]>> & { version: number } } = await response.json();
        const items = data[kind];
        if (!items) throw new Error();
        if (controller.signal.aborted) return;
        const departments = data.version === 0 && previousSelection?.length
          ? previousSelection.map((name) => items.find((item) => item.name === name) ?? { id: undefined, name, suggested: false, description: "" }) : items;
        setRows(departments.map(({ id, name, description = "", suggested }) => ({ key: id ?? crypto.randomUUID(), id, name, description, suggestion: suggested ? { name, description } : undefined })));
        setVersion(data.version);
      } catch {
        if (!controller.signal.aborted) setError(`Couldn’t load ${plural}.`);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, previousSelection, kind, plural]);

  function add() {
    setEditing("new");
    setMenu(undefined);
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || version === undefined) return;
    const departments = rows.map(({ id, name, description }) => ({ id, name, description }));
    if (!departments.length) { setError(`Add at least one ${singular}.`); return; }
    setSaving(true);
    setError("");
    try {
      const response = await requestClassification(kind, { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version, [kind]: departments }) });
      if (response.status === 409) { setError(`${title} changed in another session. Reopen the review to load the latest list.`); return; }
      if (!response.ok) throw new Error();
      const { data } = await response.json();
      onSaved(data.reviewed);
      dialog.current?.close();
    } catch { setError(`Couldn’t save ${plural}. Try again.`); }
    finally { setSaving(false); }
  }

  return (
    <>
    <dialog ref={dialog} onClose={onClose} aria-labelledby="department-review-title"
      onCancel={(event) => { if (saving || menu) event.preventDefault(); setMenu(undefined); }}
      onClick={(event) => { if (!(event.target as Element).closest("[data-department-actions]")) setMenu(undefined); }}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-[30rem] overflow-hidden bg-[#f7f7f7] text-[#303030] shadow-xl backdrop:bg-black/40 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out starting:open:translate-x-full">
      <form onSubmit={save} className="flex h-full flex-col text-[13px] leading-5">
        <header className="flex min-h-[53px] shrink-0 items-center justify-between border-b border-[#ededed] bg-white px-4">
          <h2 id="department-review-title" className="text-base font-semibold">Review {plural}</h2>
          <button type="button" disabled={saving} aria-label="Close" className={`grid size-7 place-items-center rounded hover:bg-[#f5f5f5] ${focusClass}`} onClick={() => dialog.current?.close()}><WorkspaceIcon name="close" /></button>
        </header>
        <fieldset disabled={saving} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <div className={`flex gap-2 rounded-lg border p-3 ${employment ? "border-[#ededed] bg-white" : "border-violet-200 bg-violet-50 text-violet-700"}`}>
            <WorkspaceIcon name={employment ? "info" : "sparkles"} className="size-5 shrink-0" /><div><h3 className="text-sm font-medium">{employment ? "Employment classification" : kind === "designations" ? "Suggested for your industry" : "Suggested departments"}</h3>
              <p className="mt-1">{employment ? "Review the available employment types and add any others used by your organization." : kind === "designations" ? "Review the suggested designations and make any changes before saving." : "Review the suggestions for your industry or add a department."}</p></div>
          </div>
          <section className="rounded-lg border border-[#ededed] bg-white">
            <div className="flex items-center justify-between gap-2 p-3"><h3 className="text-sm font-medium">{employment ? "Employment type" : title}</h3>
              <button type="button" disabled={version === undefined} onClick={add} className={button}><WorkspaceIcon name="plus" />Add {singular}</button>
            </div>
            {version === undefined && !error && <p role="status" className="p-3">Loading {plural}…</p>}
            <ul>{rows.map((row) => <li key={row.key} className="flex min-h-[49px] items-center gap-2 border-t border-[#ededed] px-3 py-2">
              <span className="min-w-0 break-words">{row.name}</span>
              {isSuggested(row) && <Sparkle />}
              <div data-department-actions className="relative ml-auto shrink-0" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(undefined); }}>
                <button type="button" aria-label={`Actions for ${row.name || "new department"}`} aria-expanded={menu === row.key}
                  onClick={() => setMenu(menu === row.key ? undefined : row.key)} className={`size-7 rounded text-[11px] text-[#656565] hover:bg-[#f5f5f5] ${focusClass}`}>•••</button>
                {menu === row.key && <div className="absolute right-0 top-full z-10 w-32 rounded-md border border-[#ededed] bg-white p-1 shadow-md">
                  <button type="button" onClick={() => { setMenu(undefined); setEditing(row); }}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-[#f5f5f5] ${focusClass}`}><WorkspaceIcon name="edit" />Edit</button>
                  <button type="button" onClick={() => { setMenu(undefined); setRows((current) => current.filter((item) => item.key !== row.key)); }}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-[#a32020] hover:bg-[#fff5f5] ${focusClass}`}><WorkspaceIcon name="trash" />Remove</button>
                </div>}
              </div>
            </li>)}</ul>
          </section>
          <p className="flex items-center gap-2 p-2 text-xs text-[#656565]"><WorkspaceIcon name="sparkles" className="size-4 text-violet-600" />Suggested based on your industry</p>
        </fieldset>
        <footer className="shrink-0 border-t border-[#ededed] bg-white px-4 py-3">
          {error && <p role="alert" className="mb-2 text-[#9e2a29]">{error} {version === undefined && <button type="button" className="underline" onClick={() => { setError(""); setAttempt(attempt + 1); }}>Retry</button>}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={saving} onClick={() => dialog.current?.close()} className={`${button} bg-[#f7f7f7]`}>Cancel</button>
            <button type="submit" disabled={saving || version === undefined} className={`${button} border-[#303030] bg-[#303030] text-white`}>{saving ? "Saving…" : "Save"}</button>
          </div>
        </footer>
      </form>
    </dialog>
    {editing && <ClassificationEditor singular={singular} initial={editing === "new" ? undefined : editing} rows={rows}
      onClose={() => setEditing(undefined)} onApply={(row) => {
        setRows((current) => editing === "new" ? [...current, row] : current.map((item) => item.key === row.key ? row : item));
        setError("");
      }} />}
    </>
  );
}

function ClassificationEditor({ singular, initial, rows, onClose, onApply }: {
  singular: "department" | "designation" | "employment type";
  initial?: Draft; rows: Draft[]; onClose: () => void; onApply: (row: Draft) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [error, setError] = useState("");
  const slug = name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  const suggestedDescription = initial?.suggestion?.description && initial.suggestion.description === description.trim();
  useEffect(() => { dialog.current?.showModal(); }, []);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || rows.some((row) => row.key !== initial?.key && row.name.toLowerCase() === trimmed.toLowerCase())) {
      setError(trimmed ? `Each ${singular} needs a different name.` : `Enter a ${singular} name.`);
      return;
    }
    onApply({ ...initial, key: initial?.key ?? crypto.randomUUID(), name: trimmed, description: description.trim() });
    dialog.current?.close();
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="department-editor-title"
      className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-[25rem] max-h-[calc(100dvh_-_2rem)] overflow-auto rounded-xl bg-white text-[#303030] shadow-xl backdrop:bg-black/40">
      <form onSubmit={apply} className="text-[13px] leading-5">
        <header className="flex min-h-[53px] items-center justify-between gap-2 border-b border-[#ededed] px-4">
          <h2 id="department-editor-title" className="text-base font-semibold">{initial ? "Edit" : "Add"} {singular}</h2>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className={`grid size-7 place-items-center rounded hover:bg-[#f5f5f5] ${focusClass}`}><WorkspaceIcon name="close" /></button>
        </header>
        <div className="space-y-3 p-4">
          <div><label htmlFor="department-name">{singular.charAt(0).toUpperCase() + singular.slice(1)} name</label>
            <input id="department-name" required maxLength={120} value={name} onChange={(event) => { setName(event.target.value); setError(""); }}
              className={`mt-1 block h-[34px] w-full rounded-md border border-[#a3a3a3] px-3 ${focusClass}`} />
            {slug && <p className="mt-1 break-words text-xs text-[#737373]">{slug}</p>}
            {error && <p role="alert" className="mt-1 text-[#9e2a29]">{error}</p>}
          </div>
          <div><div className="flex items-center justify-between"><label htmlFor="department-description">Description</label>{suggestedDescription && <Sparkle />}</div>
            <textarea id="department-description" rows={4} maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)}
              className={`mt-1 block min-h-24 w-full resize-y rounded-md border px-3 py-2 ${suggestedDescription ? "border-violet-200 bg-violet-50 text-violet-700" : "border-[#a3a3a3]"} ${focusClass}`} />
          </div>
        </div>
        <footer className="flex justify-end gap-2 border-t border-[#ededed] px-4 py-3">
          <button type="button" onClick={() => dialog.current?.close()} className={`${button} bg-[#f7f7f7]`}>Cancel</button>
          <button type="submit" className={`${button} border-[#303030] bg-[#303030] text-white`}>{initial ? "Update" : "Add"}</button>
        </footer>
      </form>
    </dialog>
  );
}
