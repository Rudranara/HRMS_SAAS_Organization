import type { Metadata } from "next";
import { Overview } from "./overview";
import { OverviewGate } from "./overview-profile";

export const metadata: Metadata = {
  title: "Overview | HRMS Cloud",
  description: "Get started with your HRMS Cloud workspace.",
};

export default function OverviewPage() {
  return (
    <OverviewGate>
      <Overview />
    </OverviewGate>
  );
}
