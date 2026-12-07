import type { Ref } from "react";

export const verificationCodeLength = 6;

export function VerificationCodeInput({ id, code, onChange, describedBy, disabled, readOnly, inputRef, invalid }: {
  id: string;
  code: string;
  onChange: (code: string) => void;
  describedBy: string;
  disabled: boolean;
  readOnly: boolean;
  inputRef?: Ref<HTMLInputElement>;
  invalid?: boolean;
}) {
  return (
    <>
      <label htmlFor={id} className="sr-only">Six-digit verification code</label>
      <div className="group relative grid grid-cols-6 gap-1.5">
        {Array.from({ length: verificationCodeLength }, (_, index) => (
          <span
            key={index}
            aria-hidden="true"
            className={`grid h-[3.375rem] min-w-0 place-items-center rounded-[7px] border border-[#dedede] bg-[#f7f7f7] text-lg font-semibold tabular-nums ${index === Math.min(code.length, verificationCodeLength - 1) ? "group-focus-within:border-[#008269] group-focus-within:ring-1 group-focus-within:ring-[#008269]" : ""}`}
          >
            {code[index]}
          </span>
        ))}
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          required
          disabled={disabled}
          readOnly={readOnly}
          value={code}
          onChange={(event) => onChange(event.currentTarget.value.replace(/\D/g, "").slice(0, verificationCodeLength))}
          className="absolute inset-0 size-full bg-transparent text-base text-transparent caret-transparent outline-none selection:bg-transparent selection:text-transparent"
        />
      </div>
    </>
  );
}
