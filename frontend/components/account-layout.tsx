import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import teamArtwork from "@/public/2151998086 1.png";

function Brand({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className={`inline-flex w-fit items-center gap-3.5 rounded-sm text-2xl leading-8 font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 ${className ?? ""}`}
    >
      <svg aria-hidden="true" viewBox="0 0 28 28" fill="currentColor" className="size-7">
        <path d="M14 0a14 14 0 0 1 14 14h-7a7 7 0 1 0-7 7v7A14 14 0 0 1 14 0Z" />
        <path d="M17.5 17.5H28V28H17.5z" />
      </svg>
      HRMS Cloud
    </Link>
  );
}

export function AccountLayout({ children, footer }: { children: ReactNode; footer: ReactNode }) {
  return (
    <main className="grid min-h-dvh flex-1 bg-[#fdfdfd] tracking-[0.01em] text-[#2d2e2e] md:grid-cols-2">
      <aside className="relative isolate hidden flex-col justify-between overflow-hidden bg-black p-8 text-white md:flex lg:p-12 xl:p-16">
        <Image
          src={teamArtwork}
          alt=""
          fill
          sizes="(min-width: 768px) 50vw, 1px"
          className="-z-20 object-cover"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[linear-gradient(to_bottom,transparent_30%,rgba(0,0,0,0.12)_44%,rgba(0,0,0,0.62)_65%,black_81%)]"
        />

        <Brand />

        <div className="mt-20">
          <p className="text-[clamp(1.75rem,2.8vw,2.5rem)] leading-[1.2] font-bold tracking-normal">
            Better teams.<br />
            Brighter days.<br />
            Bigger possibilities.
          </p>
          <p className="mt-4 text-base leading-6">
            Your people. Your workplace. One connected platform.
          </p>

          <footer className="mt-10 space-y-1 text-xs leading-5 text-neutral-100">
            <p className="flex items-center gap-2">
              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0">
                <path d="M8 1.2c1.5 1.2 3.2 2 5.5 2.3v4.2c0 3.4-2.2 5.7-5.5 7-3.3-1.3-5.5-3.6-5.5-7V3.5C4.8 3.2 6.5 2.4 8 1.2Z" />
                <path d="m5.8 7.9 1.5 1.5 2.9-3" />
              </svg>
              Secure access for your organization
            </p>
            <p className="flex items-center gap-2">
              <span aria-hidden="true" className="w-4 text-base leading-4">©</span>
              <span><span className="sr-only">Copyright </span>2026 My Attendance. All rights reserved.</span>
            </p>
          </footer>
        </div>
      </aside>

      <section aria-labelledby="account-heading" className="grid grid-rows-[auto_auto_1fr_auto] px-6 py-8 sm:px-8 md:grid-rows-[1fr_auto_1fr] md:py-12 lg:px-12 xl:p-16">
        <Brand className="row-start-1 mb-10 md:hidden" />
        {children}
        {footer}
      </section>
    </main>
  );
}
