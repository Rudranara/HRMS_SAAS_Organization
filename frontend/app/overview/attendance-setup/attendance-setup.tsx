"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { focusClass } from "@/components/account-ui";
import { loadWorkSchedules } from "../../account-session";
import { useOverviewProfile, useSaveAttendanceSetup } from "../overview-profile";
import { WorkspaceIcon } from "../workspace-icon";
import { WorkspaceShell, workspaceActionClass } from "../workspace-shell";

type WorkScheduleSnapshot = Awaited<ReturnType<typeof loadWorkSchedules>>;

export function AttendanceSetup() {
  const { organization } = useOverviewProfile();
  return (
    <WorkspaceShell section="attendance-setup">
      {() => <AttendanceForm key={organization.id} />}
    </WorkspaceShell>
  );
}

function AttendanceForm() {
  const { organization } = useOverviewProfile();
  const router = useRouter();
  const saveAttendance = useSaveAttendanceSetup();
  const [snapshot, setSnapshot] = useState<WorkScheduleSnapshot>();
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const ready = organization.setupStatus === "COMPLETE" && organization.workScheduleVersion > 0;
  const defaultSchedule = snapshot?.schedules?.find((schedule) => schedule.default && !schedule.suggested);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    void loadWorkSchedules(organization.id, controller.signal).then((saved) => {
      if (!controller.signal.aborted) setSnapshot(saved);
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError(true);
    });
    return () => controller.abort();
  }, [organization.id, ready, attempt]);

  function reloadSchedules() {
    setSnapshot(undefined);
    setLoadError(false);
    setSaveError("");
    setAttempt((current) => current + 1);
  }

  async function submit() {
    if (!ready || !snapshot || !defaultSchedule || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await saveAttendance(organization.id, snapshot.version);
      router.push("/overview");
    } catch (problem) {
      setSaveError(problem instanceof Error ? problem.message : "Couldn’t save attendance setup.");
      setSaving(false);
    }
  }

  return (
    <>
      <Link href="/overview" onNavigate={(event) => { if (saving) event.preventDefault(); }}
        className={`inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[#ededed] bg-[#fafafa] px-2 text-xs text-[#656565] hover:bg-[#ededed] ${focusClass}`}>
        <WorkspaceIcon name="back" /> Getting started
      </Link>
      <header className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl leading-7 font-semibold">Attendance setup</h1>
          <p className="mt-1 text-[13px] leading-5 text-[#656565]">Use your organization’s saved work schedules for attendance.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/overview" onNavigate={(event) => { if (saving) event.preventDefault(); }} className={workspaceActionClass}>Cancel</Link>
          <button type="button" disabled={!ready || !defaultSchedule || saving} onClick={() => void submit()}
            className={`min-h-8 rounded-md bg-[#2e2e2e] px-3 text-[13px] font-medium text-white hover:bg-[#454545] disabled:cursor-not-allowed disabled:opacity-55 ${focusClass}`}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </header>
      <section aria-labelledby="attendance-schedule" className="mt-4 rounded-lg border border-[#ededed] bg-white p-4 text-sm">
        <h2 id="attendance-schedule" className="font-medium">Default work schedule</h2>
        {!ready || (snapshot && !defaultSchedule) ? (
          <p className="mt-2 text-[#656565]">Complete organization setup and save your work schedules before setting up attendance.</p>
        ) : loadError ? (
          <p role="alert" className="mt-2 text-red-700">Couldn’t load work schedules.</p>
        ) : defaultSchedule ? (
          <p className="mt-2">{defaultSchedule.name}</p>
        ) : <p role="status" className="mt-2 text-[#656565]">Loading work schedules…</p>}
        {saveError && <p role="alert" className="mt-2 text-red-700">{saveError}</p>}
        {(loadError || saveError) && (
          <button type="button" className={`mt-3 ${workspaceActionClass}`} onClick={reloadSchedules}>Reload work schedules</button>
        )}
        <Link href="/overview/work-schedules" onNavigate={(event) => { if (saving) event.preventDefault(); }}
          className={`mt-3 ml-2 inline-block underline ${focusClass}`}>View work schedules</Link>
      </section>
    </>
  );
}
