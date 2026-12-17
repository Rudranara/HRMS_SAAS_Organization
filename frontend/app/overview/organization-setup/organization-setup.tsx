"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { focusClass } from "@/components/account-ui";
import { useOverviewProfile, useSaveOrganizationSetup } from "../overview-profile";
import { WorkspaceIcon } from "../workspace-icon";
import { WorkspaceShell } from "../workspace-shell";
import { AddWorkLocation, type WorkLocation } from "./add-work-location";
import { AddBranch } from "./add-branch";
import { ClassificationReview } from "./classification-review";
import { countries } from "./countries";
import { requestBranches, requestWorkLocations } from "../../account-session";

const classifications = [
  { id: "departments", title: "Departments", description: "Review the suggested departments." },
  { id: "designations", title: "Designations", description: "Review the suggested job titles." },
  { id: "employmentTypes", title: "Employment types", description: "Review the available employment types." },
] as const;

type Classification = (typeof classifications)[number];
type Branch = { id?: string; name: string; code: string };
type Setup = {
  locations: WorkLocation[];
  branches: string[];
  branchDetails?: { name: string; code: string; locationKeys: string[] }[];
  reviewed: Partial<Record<Classification["id"], string[]>>;
};

const emptySetup: Setup = { locations: [], branches: [], reviewed: {} };
const buttonClass = `inline-flex min-h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-3 text-[13px] leading-5 font-medium ${focusClass}`;
const secondaryButton = `${buttonClass} border-[#dfdfdf] bg-[#f5f5f5] hover:bg-[#ededed]`;
const primaryButton = `${buttonClass} border-[#2e2e2e] bg-[#2e2e2e] text-white hover:bg-[#454545]`;
const locationKey = (location: WorkLocation) => location.id ?? `local:${location.name}`;

function readSetup(key: string): Setup {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as Setup;
  } catch {
    // The form can still be used when browser storage is unavailable.
  }
  return emptySetup;
}

export function OrganizationSetup() {
  const { email, organization } = useOverviewProfile();
  const storageKey = `hrms.organization-setup.v1:${JSON.stringify([email, organization.name])}`;

  return (
    <WorkspaceShell section="organization-setup">
      {({ query }) => <SetupContent key={storageKey} query={query} storageKey={storageKey} />}
    </WorkspaceShell>
  );
}

function SetupContent({ query, storageKey }: { query: string; storageKey: string }) {
  const router = useRouter();
  const persistProgress = useSaveOrganizationSetup();
  const { organization } = useOverviewProfile();
  const [savedReviews, setSavedReviews] = useState<Partial<Record<Classification["id"], boolean>>>({});
  const reviewed = {
    departments: organization.departmentsReviewed,
    designations: organization.designationReviewVersion > 0,
    employmentTypes: organization.employmentTypeReviewVersion > 0,
    ...savedReviews,
  };
  const [setup, setSetup] = useState(() => readSetup(storageKey));
  const [serverLocations, setServerLocations] = useState<WorkLocation[]>([]);
  const [serverBranches, setServerBranches] = useState<Branch[]>([]);
  const databaseBranchNames = new Set(serverBranches.map(({ name }) => name.toLowerCase()));
  const branches = [...setup.branches.filter((name) => !databaseBranchNames.has(name.toLowerCase())), ...serverBranches.map(({ name }) => name)];
  const [locationsStatus, setLocationsStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const savedNames = new Set(serverLocations.map(({ name }) => name.toLowerCase()));
  const branchByLocation = new Map(setup.branchDetails?.flatMap((branch) => branch.locationKeys.map((key) => [key, branch.name] as const)));
  const locations = [...setup.locations.filter(({ name }) => !savedNames.has(name.toLowerCase())), ...serverLocations].map((row) => ({
    ...row, branch: databaseBranchNames.has(row.branch.toLowerCase()) ? row.branch : branchByLocation.get(locationKey(row)) ?? row.branch,
  }));
  useEffect(() => {
    const controller = new AbortController();
    async function loadLocations() {
      try {
        const init = { signal: controller.signal };
        const [response, branchResponse] = await Promise.all([requestWorkLocations(init), requestBranches(init)]);
        if (!response.ok || !branchResponse.ok) throw new Error();
        const [{ data }, branchList] = await Promise.all([response.json(), branchResponse.json()]);
        if (!controller.signal.aborted) {
          setServerLocations(data);
          setServerBranches(branchList.data);
          setLocationsStatus("ready");
        }
      } catch {
        if (!controller.signal.aborted) setLocationsStatus("error");
      }
    }
    void loadLocations();
    return () => controller.abort();
  }, [attempt]);

  const [editing, setEditing] = useState<WorkLocation>();
  const [deleting, setDeleting] = useState<WorkLocation>();
  const [editingBranch, setEditingBranch] = useState<Branch>();
  const [deletingBranch, setDeletingBranch] = useState<Branch>();

  function branchRecord(name: string): Branch {
    return serverBranches.find((row) => row.name === name) ?? { name, code: setup.branchDetails?.find((row) => row.name === name)?.code ?? "" };
  }

  function changeBrowserBranch(previous: string, next?: Branch, selected: WorkLocation[] = []) {
    const keys = new Set(selected.map(locationKey));
    function change(value: Setup): Setup {
      const details = (value.branchDetails ?? []).filter((row) => row.name !== previous)
        .map((row) => ({ ...row, locationKeys: row.locationKeys.filter((key) => !keys.has(key)) }));
      if (next) details.push({ name: next.name, code: next.code, locationKeys: [...keys] });
      return { ...value, branches: value.branches.flatMap((name) => name !== previous ? [name] : next ? [next.name] : []),
        branchDetails: details, locations: value.locations.map((row) => row.branch === previous ? { ...row, branch: "" } : row) };
    }
    window.localStorage.setItem(storageKey, JSON.stringify(change(readSetup(storageKey))));
    setSetup(change);
  }

  async function saveBranch(name: string, code: string, selected: WorkLocation[]) {
    if (editingBranch && !editingBranch.id) {
      changeBrowserBranch(editingBranch.name, { name, code }, selected);
      return;
    }
    const locationIds = selected.map(({ id }) => id);
    const response = await requestBranches({ method: editingBranch ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, code, locationIds }) }, editingBranch?.id);
    if (!response.ok) {
      if (response.status === 409) throw new Error("That branch name is already in use.");
      throw new Error("Couldn’t save this branch. Refresh the location list and try again.");
    }
    const { data } = await response.json();
    setServerBranches((current) => editingBranch ? current.map((row) => row.id === data.id ? data : row) : [...current, data]);
    const ids = new Set(locationIds);
    setServerLocations((current) => current.map((row) => ids.has(row.id) ? { ...row, branch: data.name } : row.branch === editingBranch?.name ? { ...row, branch: "" } : row));
  }

  async function deleteBranch(branch: Branch) {
    if (branch.id) {
      const response = await requestBranches({ method: "DELETE" }, branch.id);
      if (!response.ok) throw new Error("Delete failed");
      setServerBranches((current) => current.filter((row) => row.id !== branch.id));
      setServerLocations((current) => current.map((row) => row.branch === branch.name ? { ...row, branch: "" } : row));
    }
    if (setup.branches.includes(branch.name)) changeBrowserBranch(branch.name);
    setDeletingBranch(undefined);
  }

  function removeBrowserCopy(location: WorkLocation) {
    const key = locationKey(location);
    const keep = (row: WorkLocation) => row.name.toLowerCase() !== location.name.toLowerCase();
    if (setup.locations.every(keep) && !branchByLocation.has(key)) return;
    const clean = (value: Setup): Setup => ({ ...value, locations: value.locations.filter(keep),
      branchDetails: value.branchDetails?.map((branch) => ({ ...branch, locationKeys: branch.locationKeys.filter((id) => id !== key) })),
    });
    const stored = readSetup(storageKey);
    window.localStorage.setItem(storageKey, JSON.stringify(clean(stored)));
    setSetup(clean);
  }

  async function saveLocation(location: WorkLocation) {
    const response = await requestWorkLocations({
      method: editing?.id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(location),
    }, editing?.id);
    if (!response.ok) throw new Error(response.status === 409 ? "That location name is already in use." : "Couldn’t save this location. Try again.");
    const { data } = await response.json();
    if (editing) removeBrowserCopy(editing);
    setServerLocations((current) => editing?.id ? current.map((row) => row.id === editing.id ? data : row) : [...current, data]);
  }

  async function deleteLocation(location: WorkLocation) {
    if (location.id) {
      const response = await requestWorkLocations({ method: "DELETE" }, location.id);
      if (!response.ok) throw new Error("Delete failed");
    }
    removeBrowserCopy(location);
    setServerLocations((current) => current.filter((row) => row.id !== location.id));
    setDeleting(undefined);
  }
  const [editor, setEditor] = useState<"location" | "branch" | Classification | null>(null);
  const [saveStatus, setSaveStatus] = useState<"saving" | "error" | null>(null);
  const filter = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(filter);
  const showLocations = matches("Work locations Add offices and other workplaces");
  const showBranches = matches("Branches Group work locations by branch");
  const visibleClassifications = classifications.filter(({ title, description }) => matches(`${title} ${description}`));

  async function saveSetup() {
    if (saveStatus === "saving") return;
    setSaveStatus("saving");
    try {
      await persistProgress();
      router.push("/overview");
      setSaveStatus(null);
    } catch {
      setSaveStatus("error");
    }
  }

  return (
    <>
      <Link href="/overview" className={`inline-flex min-h-7 items-center gap-2 rounded-full border border-[#ededed] bg-[#f8f8f8] px-2.5 text-xs text-[#656565] hover:bg-[#ededed] ${focusClass}`}>
        <WorkspaceIcon name="back" className="size-3 shrink-0" /> Getting started
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div>
          <h1 className="text-xl leading-7 font-semibold">Organization setup</h1>
          <p className="mt-1 text-[13px] leading-5 text-[#656565]">Review your organization structure and complete the required configurations.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/overview" className={secondaryButton}>Cancel</Link>
          <button type="button" className={primaryButton} onClick={saveSetup} disabled={saveStatus === "saving"}>{saveStatus === "saving" ? "Saving…" : "Save"}</button>
        </div>
      </div>
      {saveStatus === "error" && <p role="alert" className="mt-2 text-sm text-[#9e2a29]">Couldn’t save organization setup. Try again.</p>}

      <div className="mt-4 flex items-start gap-3 rounded-lg border border-[#ededed] bg-white px-4 py-3">
        <WorkspaceIcon name="info" className="size-5 shrink-0" />
        <div>
          <h2 className="text-sm leading-5 font-medium">Suggested departments and designations</h2>
          <p className="mt-1 text-[13px] leading-5 text-[#656565]">Review the suggestions for your industry before completing setup.</p>
        </div>
      </div>

      {(showLocations || showBranches) && (
        <section className="mt-4" aria-labelledby="organization-structure">
          <h2 id="organization-structure" className="text-base leading-6 font-semibold">Organization structure</h2>
          <div className="mt-3 space-y-2">
            {showLocations && (
              <SetupRow title="Work locations"
                description={locationsStatus === "loading" ? "Loading work locations…" : locationsStatus === "error" ? "Couldn’t load work locations." : locations.length ? `${locations.length} work location${locations.length === 1 ? "" : "s"} added` : "Add offices and other workplaces."}
                listClass="mt-4 divide-y divide-[#ededed] border-t border-[#ededed]"
                action={locationsStatus === "error"
                  ? <button type="button" className={secondaryButton} onClick={() => { setLocationsStatus("loading"); setAttempt(attempt + 1); }}>Retry</button>
                  : <button type="button" disabled={locationsStatus === "loading"} className={locations.length ? secondaryButton : primaryButton} onClick={() => setEditor("location")}><WorkspaceIcon name="plus" /> Add location</button>}
              >
                {(locationsStatus === "ready" ? locations : []).map((location) => <LocationRow key={location.id ?? location.name} location={location}
                  onEdit={() => { setEditing(location); setEditor("location"); }} onDelete={() => setDeleting(location)} />)}
              </SetupRow>
            )}
            {showBranches && (
              <SetupRow title="Branches" optional
                description={locationsStatus === "loading" ? "Loading branches…" : locationsStatus === "error" ? "Couldn’t load branches." : branches.length ? `${branches.length} ${branches.length === 1 ? "branch" : "branches"} added` : "Group work locations by branch."}
                listClass="mt-4 divide-y divide-[#ededed] border-t border-[#ededed]"
                action={locationsStatus === "error" ? <button type="button" className={secondaryButton} onClick={() => { setLocationsStatus("loading"); setAttempt(attempt + 1); }}>Retry</button>
                  : <button type="button" disabled={locationsStatus !== "ready"} className={secondaryButton} onClick={() => setEditor("branch")}><WorkspaceIcon name="plus" /> Add branch</button>}
              >
                {branches.map((branch) => <BranchRow key={branch} name={branch}
                  code={branchRecord(branch).code}
                  onEdit={() => { setEditingBranch(branchRecord(branch)); setEditor("branch"); }}
                  onDelete={() => setDeletingBranch(branchRecord(branch))}
                  locations={locations.filter((location) => location.branch === branch)} status={locationsStatus} />)}
              </SetupRow>
            )}
          </div>
        </section>
      )}

      {visibleClassifications.length > 0 && (
        <section className="mt-4" aria-labelledby="employee-classification">
          <h2 id="employee-classification" className="text-base leading-6 font-semibold">Employee classification</h2>
          <div className="mt-3 space-y-2">
            {visibleClassifications.map((classification) => {
              const selected = reviewed[classification.id];
              return (
                <SetupRow key={classification.id} title={classification.title} description={classification.description}
                  action={(
                    <>
                      <span className={`rounded px-2 py-0.5 text-xs leading-4 ${selected ? "bg-[#e7f4ef] text-[#006b55]" : "bg-[#fff1c2] text-[#923e12]"}`}>
                        {selected ? "Reviewed" : "Review required"}
                      </span>
                      <button type="button" aria-label={`Review ${classification.title.toLowerCase()}`} className={secondaryButton} onClick={() => setEditor(classification)}>Review</button>
                    </>
                  )}
                />
              );
            })}
          </div>
        </section>
      )}

      {!showBranches && !showLocations && visibleClassifications.length === 0 && <p role="status" className="mt-4 text-sm text-[#656565]">No organization setup options match your search.</p>}

      {editor === "location" ? (
        <AddWorkLocation initial={editing} locations={locations.filter((row) => row.name !== editing?.name)}
          branches={Array.from(new Set([...branches, ...(editing?.branch ? [editing.branch] : [])]))}
          onSave={saveLocation}
          onClose={() => { setEditing(undefined); setEditor(null); }}
        />
      ) : editor === "branch" ? <AddBranch initial={editingBranch} branches={branches.filter((name) => name !== editingBranch?.name)}
        locations={editingBranch && !editingBranch.id ? locations : serverLocations} onClose={() => { setEditingBranch(undefined); setEditor(null); }}
        onSave={saveBranch} /> : editor && <ClassificationReview key={editor.id} kind={editor.id} previousSelection={setup.reviewed[editor.id]}
          onSaved={(value) => setSavedReviews((current) => ({ ...current, [editor.id]: value }))} onClose={() => setEditor(null)} />}
      {deleting && <DeleteDialog kind="work location" description={`This will permanently remove ${deleting.name} from your organization’s work locations.`} onConfirm={() => deleteLocation(deleting)} onClose={() => setDeleting(undefined)} />}
      {deletingBranch && <DeleteDialog kind="branch" description={`This will permanently delete ${deletingBranch.name}. Its work locations will stay in your organization and can be assigned to another branch.`} onConfirm={() => deleteBranch(deletingBranch)} onClose={() => setDeletingBranch(undefined)} />}
    </>
  );
}

function BranchRow({ name, code, locations, status, onEdit, onDelete }: {
  onEdit: () => void; onDelete: () => void;
  name: string; code?: string; locations: WorkLocation[]; status: "ready" | "loading" | "error";
}) {
  const summary = locations.length === 1 ? locations[0].name : `${locations.length} work locations`;
  return (
    <li className="py-4 last:pb-0">
      <div className="flex items-center gap-2 sm:gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-[#f7f7f7] text-[#656565]">
          <WorkspaceIcon name="branches" className="size-5" />
        </span>
        <div className="min-w-0 flex-1 break-words">
          <p className="text-sm font-medium">{name}</p>
          {code && <p className="mt-0.5 text-xs text-[#656565]">{code}</p>}
        </div>
        <span className="max-w-[35%] break-words text-right text-[13px] text-[#656565]">
          {status === "ready" ? summary : status === "loading" ? "Loading locations…" : "Locations unavailable"}
        </span>
        {status === "ready" && <RowActions name={name} onEdit={onEdit} onDelete={onDelete} />}
      </div>
    </li>
  );
}

function RowActions({ name, onEdit, onDelete }: { name: string; onEdit: () => void; onDelete: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!expanded) return;
    function dismiss(event: PointerEvent) {
      if (menu.current && !event.composedPath().includes(menu.current)) setExpanded(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [expanded]);
  return (
    <div ref={menu} className="relative" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
    }} onKeyDown={(event) => {
      if (event.key === "Escape") { setExpanded(false); trigger.current?.focus(); }
    }}>
      <button ref={trigger} type="button" aria-label={`Actions for ${name}`} aria-expanded={expanded}
        className={`size-7 shrink-0 cursor-pointer rounded text-[11px] leading-none text-[#656565] hover:bg-[#f5f5f5] ${focusClass}`}
        onClick={() => setExpanded(!expanded)}>•••</button>
      {expanded && <div className="absolute right-0 top-full z-20 mt-1 w-40 divide-y divide-[#ededed] rounded-lg border border-[#ededed] bg-white p-1 shadow-lg">
        <button type="button" className={`flex w-full items-center gap-2 rounded px-3 py-2 text-sm hover:bg-[#f5f5f5] ${focusClass}`}
          onClick={() => { trigger.current?.focus(); setExpanded(false); onEdit(); }}><WorkspaceIcon name="edit" />Edit</button>
        <button type="button" className={`flex w-full items-center gap-2 rounded px-3 py-2 text-sm text-[#a32020] hover:bg-[#fff5f5] ${focusClass}`}
          onClick={() => { trigger.current?.focus(); setExpanded(false); onDelete(); }}><WorkspaceIcon name="trash" />Delete</button>
      </div>}
    </div>
  );
}

function LocationRow({ location: { name, details, branch }, onEdit, onDelete }: { location: WorkLocation; onEdit: () => void; onDelete: () => void }) {
  const country = countries.find(({ id }) => id === details?.country)?.name ?? details?.country;
  const address = [details?.city, details?.state, country].filter(Boolean).join(", ");
  const icon = details?.type === "Warehouse" ? "warehouse" : details?.type === "Head office" ? "headquarters" : "building";

  return (
    <li className="py-4 last:pb-0">
      <div className="flex items-center gap-2 sm:gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-[#f7f7f7] text-[#656565]">
          <WorkspaceIcon name={icon} className="size-5" />
        </span>
        <div className="min-w-0 flex-1 break-words">
          <p className="text-sm font-medium">{name}</p>
          {(address || branch) && <p className="mt-0.5 text-xs text-[#656565]">{address || branch}</p>}
        </div>
        {details && <span className="max-w-[30%] text-right text-[13px] text-[#656565]">{details.type}</span>}
        <RowActions name={name} onEdit={onEdit} onDelete={onDelete} />
      </div>
    </li>
  );
}

function DeleteDialog({ kind, description, onConfirm, onClose }: { kind: string; description: string; onConfirm: () => Promise<void>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError(false);
    try { await onConfirm(); } catch { setBusy(false); setError(true); }
  }
  return (
    <dialog ref={dialog} onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault(); }}
      aria-labelledby="delete-location-title" aria-describedby="delete-location-description"
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-xl bg-white p-6 shadow-lg backdrop:bg-black/40">
      <h2 id="delete-location-title" className="text-lg font-semibold">Delete {kind}?</h2>
      <p id="delete-location-description" className="mt-2 break-words text-sm text-[#656565]">{description}</p>
      {error && <p role="alert" className="mt-3 text-sm text-[#a32020]">Couldn’t delete this {kind}. Try again.</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" disabled={busy} className={secondaryButton} onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" disabled={busy} className={`${buttonClass} border-[#a32020] bg-[#a32020] text-white`} onClick={confirm}>{busy ? "Deleting…" : "Yes, delete"}</button>
      </div>
    </dialog>
  );
}

function SetupRow({ title, description, optional = false, action, children, listClass = "mt-3 list-disc space-y-1 border-t border-[#ededed] pt-3 pl-4 text-sm text-[#656565]" }: {
  title: string;
  description: string;
  optional?: boolean;
  action: ReactNode;
  children?: ReactNode[];
  listClass?: string;
}) {
  return (
    <article className="rounded-lg border border-[#ededed] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm leading-5 font-medium">
            {title} {optional && <span className="text-xs font-normal text-[#737373]">Optional</span>}
          </h3>
          <p className="mt-1 text-[13px] leading-5 text-[#656565]">{description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">{action}</div>
      </div>
      {Boolean(children?.length) && <ul className={listClass}>{children}</ul>}
    </article>
  );
}
