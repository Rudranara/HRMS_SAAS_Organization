import { SiteHeader } from "@/components/site-header";

export default function Home() {
  return (
    <>
      <SiteHeader />

      <main className="flex flex-1 items-center py-20 sm:py-24 lg:py-32">
        <div className="mx-auto w-full max-w-6xl px-6 sm:px-8 lg:px-12">
          <h1 className="max-w-3xl text-balance text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl">
            HR management for your organization
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-neutral-600 sm:text-lg">
            Organize employee information and manage everyday HR tasks in one
            workspace for your organization.
          </p>
        </div>
      </main>

      <footer className="border-t border-neutral-200">
        <div className="mx-auto max-w-6xl px-6 py-6 text-sm text-neutral-600 sm:px-8 lg:px-12">
          <p>© 2026 Organization HRMS. All rights reserved.</p>
        </div>
      </footer>
    </>
  );
}
