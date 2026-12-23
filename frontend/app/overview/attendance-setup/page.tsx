import type { Metadata } from "next";
import { OverviewGate } from "../overview-profile";
import { AttendanceSetup } from "./attendance-setup";

export const metadata: Metadata = {
  title: "Attendance setup | HRMS Cloud",
  description: "Set up attendance using your organization’s work schedules.",
};

export default function AttendanceSetupPage() {
  return <OverviewGate><AttendanceSetup /></OverviewGate>;
}
