import type { ReactNode } from "react";
import { ScheduleDraftProvider } from "./schedule-draft";

export default function WorkSchedulesLayout({ children }: { children: ReactNode }) {
  return <ScheduleDraftProvider>{children}</ScheduleDraftProvider>;
}
