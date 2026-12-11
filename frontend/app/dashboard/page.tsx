import type { Metadata } from "next";
import Link from "next/link";
import { focusClass } from "@/components/account-ui";
import { DashboardGate, DashboardProfile } from "./dashboard-profile";

export const metadata: Metadata = {
  title: "Dashboard | HRMS Cloud",
};

export default function DashboardPage() {
  return (
    <DashboardGate>
    <div className="flex min-h-dvh flex-col bg-[#f7f8f8] text-[#2d2e2e]">
      <header className="flex min-h-16 items-center justify-between gap-3 border-b border-[#e5e7e6] bg-white px-5 sm:px-8">
        <Link href="/dashboard" className={`rounded-sm text-xl font-semibold tracking-tight ${focusClass}`}>
          HRMS Cloud
        </Link>
        <DashboardProfile />
      </header>

      <div className="grid flex-1 grid-rows-[auto_1fr] md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-[1fr]">
        <aside className="border-b border-[#e5e7e6] bg-white px-3 py-3 md:border-r md:border-b-0 md:p-4">
          <nav aria-label="Dashboard navigation" className="flex md:flex-col">
            <Link
              href="/dashboard"
              aria-current="page"
              className={`block rounded-md bg-[#e7f4ef] px-3 py-2.5 text-sm font-semibold text-[#006b56] ${focusClass}`}
            >
              Dashboard
            </Link>
          </nav>
        </aside>

        <main className="min-w-0 p-5 sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        </main>
      </div>
    </div>
    </DashboardGate>
  );
}
