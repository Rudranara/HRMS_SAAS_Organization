import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="border-b border-neutral-200">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4 sm:px-8 lg:px-12">
        <span className="text-lg font-semibold tracking-tight">
          Organization HRMS
        </span>
        <Link
          href="/sign-in"
          prefetch={false}
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md bg-neutral-900 px-5 text-sm font-semibold text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neutral-900"
        >
          Sign in
        </Link>
      </div>
    </header>
  );
}
