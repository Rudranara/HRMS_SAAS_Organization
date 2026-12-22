import type { Metadata } from "next";
import { OverviewGate } from "../overview-profile";
import { WorkSchedules } from "./work-schedules";

export const metadata: Metadata = {
  title: "Work schedule setup | HRMS Cloud",
  description: "Review work schedules and set working days, hours and breaks.",
};

export default function WorkSchedulesPage() {
  return <OverviewGate><WorkSchedules /></OverviewGate>;
}
