import type { ComponentProps } from "react";

export const focusClass =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007861]";

export const textActionClass =
  `cursor-pointer rounded-sm text-[#006b56] hover:underline ${focusClass}`;

export const primaryActionClass =
  `flex h-11 w-full cursor-pointer items-center justify-center rounded-md bg-[#007f66] text-sm text-white hover:bg-[#006b56] ${focusClass}`;

export const fieldClass =
  "flex h-[2.625rem] items-center gap-2 rounded-[7px] border border-[#dedede] bg-[#f7f7f7] px-3 focus-within:border-[#008269] focus-within:ring-1 focus-within:ring-[#008269]";

export const inputClass =
  "h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[#6f6f6f] md:text-sm";

export function EmailIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0">
      <circle cx="12" cy="12" r="4" />
      <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
    </svg>
  );
}

export function AccountCheckbox(props: Pick<ComponentProps<"input">, "id" | "defaultChecked" | "required" | "aria-labelledby" | "onChange">) {
  return (
    <span className="relative flex size-4 shrink-0 items-center justify-center">
      <input {...props} type="checkbox" className={`peer size-full cursor-pointer appearance-none rounded-sm border border-[#737373] checked:border-[#008269] checked:bg-[#008269] forced-colors:appearance-auto ${focusClass}`} />
      <svg aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute hidden size-3 text-white peer-checked:block forced-colors:hidden">
        <path d="m2.5 6.3 2.1 2.1 4.9-5" />
      </svg>
    </span>
  );
}

export function SignInDivider({ className }: { className: string }) {
  return (
    <div className={`flex items-center gap-3 text-[0.625rem] leading-4 text-[#737373] before:h-px before:flex-1 before:bg-[#ececec] after:h-px after:flex-1 after:bg-[#ececec] ${className}`}>
      OR
    </div>
  );
}
