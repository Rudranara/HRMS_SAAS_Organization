import type { Metadata } from "next";
import { Suspense } from "react";
import { OverviewGate } from "../../overview-profile";
import { WorkScheduleEditor } from "./work-schedule-editor";

export const metadata: Metadata = {
  title: "Work schedule editor | HRMS Cloud",
  description: "Set working days, hours and breaks for a work schedule.",
};

export default function AddWorkSchedulePage() {
  return (
    <OverviewGate>
      <Suspense fallback={<p role="status">Loading schedule editor…</p>}>
        <WorkScheduleEditor />
      </Suspense>
    </OverviewGate>
  );
}
