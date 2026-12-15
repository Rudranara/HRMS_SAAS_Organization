import type { Metadata } from "next";
import { OverviewGate } from "../overview-profile";
import { OrganizationSetup } from "./organization-setup";

export const metadata: Metadata = {
  title: "Organization setup | HRMS Cloud",
  description: "Configure your organization structure and employee classifications.",
};

export default function OrganizationSetupPage() {
  return (
    <OverviewGate>
      <OrganizationSetup />
    </OverviewGate>
  );
}
