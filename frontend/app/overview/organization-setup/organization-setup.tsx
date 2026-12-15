"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { focusClass } from "@/components/account-ui";
import { useOverviewProfile } from "../overview-profile";
import { WorkspaceIcon } from "../workspace-icon";
import { WorkspaceShell } from "../workspace-shell";
import { AddWorkLocation, type WorkLocation } from "./add-work-location";

const classifications = [
  { id: "departments", title: "Departments", description: "Review the suggested departments.", options: ["Operations", "Human Resources", "Finance", "Sales", "Marketing"] },
  { id: "designations", title: "Designations", description: "Review the suggested job titles.", options: ["Manager", "Team Lead", "Executive", "Associate"] },
  { id: "employmentTypes", title: "Employment types", description: "Review the available employment types.", options: ["Full-time", "Part-time", "Contract", "Internship"] },
] as const;

const industrySuggestions: Record<string, { departments: string[]; designations: string[] }> = {
  "IT & Software": { departments: ["Engineering", "Quality Assurance"], designations: ["Software Engineer", "QA Analyst"] },
  Manufacturing: { departments: ["Production", "Quality Control"], designations: ["Production Supervisor", "Machine Operator"] },
  "Retail & Wholesale": { departments: ["Inventory", "Customer Service"], designations: ["Store Manager", "Sales Associate"] },
};

type Classification = (typeof classifications)[number];
type Setup = {
  locations: WorkLocation[];
  branches: string[];
  reviewed: Partial<Record<Classification["id"], string[]>>;
};

const emptySetup: Setup = { locations: [], branches: [], reviewed: {} };
const buttonClass = `inline-flex min-h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-3 text-[13px] leading-5 font-medium ${focusClass}`;
const secondaryButton = `${buttonClass} border-[#dfdfdf] bg-[#f5f5f5] hover:bg-[#ededed]`;
const primaryButton = `${buttonClass} border-[#2e2e2e] bg-[#2e2e2e] text-white hover:bg-[#454545]`;
const fieldClass = `min-h-10 w-full rounded-md border border-[#dedede] px-3 text-sm ${focusClass}`;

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
      {({ query }) => <SetupContent key={storageKey} query={query} storageKey={storageKey} industry={organization.industry} />}
    </WorkspaceShell>
  );
}

function SetupContent({ query, storageKey, industry }: { query: string; storageKey: string; industry: string | null }) {
  const [setup, setSetup] = useState(() => readSetup(storageKey));
  const [editor, setEditor] = useState<"location" | "branch" | Classification | null>(null);
  const [saveStatus, setSaveStatus] = useState<"saved" | "error" | null>(null);
  const filter = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(filter);
  const showLocations = matches("Work locations Add offices and other workplaces");
  const showBranches = matches("Branches Group work locations by branch");
  const visibleClassifications = classifications.filter(({ title, description }) => matches(`${title} ${description}`));

  function updateSetup(next: Setup) {
    setSetup(next);
    setSaveStatus(null);
  }

  function saveSetup() {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(setup));
      setSaveStatus("saved");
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
          <button type="button" className={primaryButton} onClick={saveSetup}>Save</button>
        </div>
      </div>
      {saveStatus === "saved" && <p role="status" className="mt-2 text-sm text-[#006b55]">Organization setup saved in this browser.</p>}
      {saveStatus === "error" && <p role="alert" className="mt-2 text-sm text-[#9e2a29]">Couldn’t save organization setup in this browser.</p>}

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
              <SetupRow title="Work locations" description="Add offices and other workplaces."
                action={<button type="button" className={primaryButton} onClick={() => setEditor("location")}><WorkspaceIcon name="plus" /> Add location</button>}
              >
                {setup.locations.map((location) => <li key={location.name}>{location.name}{location.branch && ` (${location.branch})`}</li>)}
              </SetupRow>
            )}
            {showBranches && (
              <SetupRow title="Branches" description="Group work locations by branch." optional
                action={<button type="button" className={secondaryButton} onClick={() => setEditor("branch")}><WorkspaceIcon name="plus" /> Add branch</button>}
              >
                {setup.branches.map((branch) => <li key={branch}>{branch}</li>)}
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
              const selected = setup.reviewed[classification.id];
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
        <AddWorkLocation locations={setup.locations} branches={setup.branches}
          onSave={(location) => updateSetup({ ...setup, locations: [...setup.locations, location] })}
          onClose={() => setEditor(null)}
        />
      ) : editor && <SetupDialog editor={editor} setup={setup} industry={industry} onUpdate={updateSetup} onClose={() => setEditor(null)} />}
    </>
  );
}

function SetupRow({ title, description, optional = false, action, children }: {
  title: string;
  description: string;
  optional?: boolean;
  action: ReactNode;
  children?: ReactNode[];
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
      {Boolean(children?.length) && <ul className="mt-3 list-disc space-y-1 border-t border-[#ededed] pt-3 pl-4 text-sm text-[#656565]">{children}</ul>}
    </article>
  );
}

function SetupDialog({ editor, setup, industry, onUpdate, onClose }: {
  editor: "branch" | Classification;
  setup: Setup;
  industry: string | null;
  onUpdate: (setup: Setup) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const classification = typeof editor === "object" ? editor : null;
  const title = classification ? `Review ${classification.title.toLowerCase()}` : "Add branch";
  const suggestions = industry ? industrySuggestions[industry] : undefined;
  const options = classification
    ? [...classification.options, ...(classification.id === "employmentTypes" ? [] : suggestions?.[classification.id] ?? [])]
    : [];

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function applyChanges(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (classification) {
      const selected = options.filter((option) => data.getAll("option").includes(option));
      if (!selected.length) {
        setError("Select at least one option.");
        return;
      }
      onUpdate({ ...setup, reviewed: { ...setup.reviewed, [classification.id]: selected } });
    } else {
      const name = String(data.get("name") ?? "").trim();
      if (!name || setup.branches.some((branch) => branch.toLowerCase() === name.toLowerCase())) {
        setError(name ? "That name is already in use." : "Enter a branch name.");
        return;
      }
      onUpdate({ ...setup, branches: [...setup.branches, name] });
    }
    dialog.current?.close();
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="setup-dialog-title" className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-md rounded-xl border border-[#ededed] bg-white p-6 text-[#292929] shadow-lg backdrop:bg-black/40">
      <h2 id="setup-dialog-title" className="text-lg leading-6 font-semibold">{title}</h2>
      <form onSubmit={applyChanges} className="mt-4">
        {classification ? (
          <fieldset className="space-y-2">
            <legend className="mb-3 text-sm text-[#656565]">Select the options your organization uses.</legend>
            {options.map((option) => (
              <label key={option} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="option" value={option} defaultChecked={setup.reviewed[classification.id]?.includes(option) ?? true} className={`size-4 accent-[#006b55] ${focusClass}`} />
                {option}
              </label>
            ))}
          </fieldset>
        ) : (
          <label className="block space-y-1 text-sm font-medium">
            <span>Branch name</span>
            <input name="name" required maxLength={120} className={fieldClass} />
          </label>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-[#9e2a29]">{error}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className={primaryButton}>{classification ? "Confirm review" : "Add"}</button>
        </div>
      </form>
    </dialog>
  );
}
