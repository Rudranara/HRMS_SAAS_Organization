import type { ReactNode } from "react";
import { OverviewProfileProvider } from "./overview-profile";

export default function OverviewLayout({ children }: { children: ReactNode }) {
  return <OverviewProfileProvider>{children}</OverviewProfileProvider>;
}
