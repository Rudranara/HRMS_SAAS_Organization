"use client";

import { createContext, useContext, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { loadWorkSchedules, saveWorkSchedules } from "../../account-session";
import { useLoadedOverviewProfile, useUpdateScheduleProgress } from "../overview-profile";
import { initialSchedules, readLegacySchedules, scheduleStorageKey, type Schedule } from "./schedule-storage";

type DraftState =
  | { status: "loading" | "failed" }
  | { status: "ready"; schedules: Schedule[]; baseline: Schedule[]; version: number; legacy: boolean };

const DraftContext = createContext<{
  schedules: Schedule[];
  setSchedules: Dispatch<SetStateAction<Schedule[]>>;
  status: DraftState["status"];
  legacy: boolean;
  saving: boolean;
  save: (edited?: Schedule) => Promise<void>;
  retry: () => void;
  resetDraft: () => void;
} | null>(null);

export function ScheduleDraftProvider({ children }: { children: ReactNode }) {
  const profile = useLoadedOverviewProfile();
  if (!profile) return children;
  const { email, organization } = profile;
  const storageKey = scheduleStorageKey(email, organization.name);
  return (
    <ScheduleDraft key={`${organization.id}:${storageKey}`} organizationId={organization.id} storageKey={storageKey} industry={organization.industry}>
      {children}
    </ScheduleDraft>
  );
}

function replaceSchedule(rows: Schedule[], next: Schedule) {
  const schedules = next.default ? rows.map((row) => ({ ...row, default: false })) : rows;
  return schedules.some((row) => row.id === next.id)
    ? schedules.map((row) => row.id === next.id ? next : row)
    : [...schedules, next];
}

function ScheduleDraft({ children, organizationId, storageKey, industry }: {
  children: ReactNode;
  organizationId: string;
  storageKey: string;
  industry: string | null;
}) {
  const updateProgress = useUpdateScheduleProgress();
  const [state, setState] = useState<DraftState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    const request = new AbortController();
    void loadWorkSchedules(organizationId, request.signal).then(({ schedules, version }) => {
      if (request.signal.aborted) return;
      const legacy = schedules === null && version === 0 ? readLegacySchedules(storageKey) : undefined;
      const baseline = schedules ?? legacy ?? initialSchedules(industry);
      setState({ status: "ready", schedules: baseline, baseline, version, legacy: Boolean(legacy) });
      updateProgress(organizationId, version);
    }).catch(() => {
      if (!request.signal.aborted) setState({ status: "failed" });
    });
    return () => request.abort();
  }, [organizationId, storageKey, industry, attempt, updateProgress]);

  const setSchedules: Dispatch<SetStateAction<Schedule[]>> = (next) => {
    setState((current) => current.status === "ready" ? {
      ...current, schedules: typeof next === "function" ? next(current.schedules) : next,
    } : current);
  };
  const resetDraft = () => setState((current) => current.status === "ready" ? { ...current, schedules: current.baseline } : current);
  const retry = () => {
    setState({ status: "loading" });
    setAttempt((current) => current + 1);
  };

  async function save(edited?: Schedule) {
    if (state.status !== "ready" || savingRef.current) throw new Error("Work schedules are not ready to save.");
    // The editor commits its own row. Other list changes stay in the review draft.
    const rows = edited ? replaceSchedule(state.baseline, {
      ...edited, default: edited.default || state.baseline.find((row) => row.id === edited.id)?.default,
    }) : state.schedules;
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = await saveWorkSchedules(organizationId, state.version, rows);
      setState((current) => ({
        status: "ready", baseline: saved.schedules, version: saved.version, legacy: false,
        schedules: edited && current.status === "ready" ? replaceSchedule(current.schedules, edited) : saved.schedules,
      }));
      updateProgress(organizationId, saved.version);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return <DraftContext.Provider value={{
    schedules: state.status === "ready" ? state.schedules : [],
    status: state.status, legacy: state.status === "ready" && state.legacy,
    setSchedules, saving, save, resetDraft, retry,
  }}>{children}</DraftContext.Provider>;
}

export function useScheduleDraft() {
  const draft = useContext(DraftContext);
  if (!draft) throw new Error("Work schedules require a schedule draft.");
  return draft;
}

export function ScheduleLoadFeedback() {
  const { status, retry } = useScheduleDraft();
  return status === "failed" ? (
    <div>
      <p role="alert">Couldn’t load work schedules.</p>
      <button type="button" className="mt-2 cursor-pointer underline" onClick={retry}>Try again</button>
    </div>
  ) : <p role="status">Loading work schedules…</p>;
}
