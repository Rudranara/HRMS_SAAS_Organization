"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { fieldClass, inputClass, primaryActionClass, textActionClass } from "@/components/account-ui";
import { emailVerificationError, postAccountRequest } from "@/app/sign-up/email-verification";
import { markPasswordResetComplete } from "@/app/forgot-password/reset-challenge";

const passwordRequirements = [
  { label: "At least 12 characters", meets: (value: string) => [...value].length >= 12 },
  { label: "At least one uppercase letter (A–Z)", meets: (value: string) => /[A-Z]/.test(value) },
  { label: "At least one lowercase letter (a–z)", meets: (value: string) => /[a-z]/.test(value) },
  { label: "At least one number (0–9)", meets: (value: string) => /[0-9]/.test(value) },
  { label: "At least one special character (e.g. !@#$%)", meets: (value: string) => /[\p{P}\p{S}]/u.test(value) },
];

function PasswordField({ id, label, value, onChange, readOnly, describedBy }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  readOnly: boolean;
  describedBy?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className={`${fieldClass} pr-0`}>
      <label htmlFor={id} className="sr-only">{label}</label>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-[#575757]">
        <rect x="4" y="10" width="16" height="11" rx="2" />
        <path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2" />
      </svg>
      <input
        id={id}
        type={visible ? "text" : "password"}
        autoComplete="new-password"
        placeholder={label}
        aria-describedby={describedBy}
        maxLength={128}
        required
        readOnly={readOnly}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        className={inputClass}
      />
      <button
        type="button"
        aria-label={`${visible ? "Hide" : "Show"} ${id === "new-password" ? "new password" : "password confirmation"}`}
        onClick={() => setVisible(!visible)}
        className="grid h-full w-10 shrink-0 cursor-pointer place-items-center rounded-r-md text-[#575757] hover:text-black focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#007861]"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
          <circle cx="12" cy="12" r="3" />
          {visible && <path d="m3 3 18 18" />}
        </svg>
      </button>
    </div>
  );
}

export function AccountPasswordForm({ mode }: { mode: "signup" | "reset" }) {
  const router = useRouter();
  const reset = mode === "reset";
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [status, setStatus] = useState("");
  const requestInProgress = useRef(false);

  const requirements = passwordRequirements.map(({ label, meets }) => ({ label, met: meets(password) }));
  const metCount = requirements.filter(({ met }) => met).length;
  const segments = reset ? Math.min(metCount, 4) : Math.floor(metCount * 4 / requirements.length);
  const strong = metCount === requirements.length;
  const strength = !password ? "" : strong ? "Strong" : segments >= (reset ? 3 : 2) ? "Fair" : "Weak";
  const strengthBarClass = !reset || strong ? "bg-[#18a34a]" : strength === "Weak" ? "bg-[#a31919]" : "bg-[#a46a14]";
  const strengthTextClass = strong ? "text-[#087b3d]" : reset && strength === "Weak" ? "text-[#a31919]" : undefined;
  const mismatch = Boolean(confirmation) && password !== confirmation;
  const canSave = strong && confirmation === password && !pending && !needsVerification;

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || requestInProgress.current) return;

    requestInProgress.current = true;
    setPending(true);
    setStatus("");
    const fallback = "We couldn’t save your password. Check the requirements and try again.";
    try {
      const response = await postAccountRequest(reset ? "/password-reset/password" : "/signup/password", { password, confirmation });
      if (response.status === 204) {
        setPassword("");
        setConfirmation("");
        setSaved(true);
        if (reset) markPasswordResetComplete();
        router.replace(reset ? "/forgot-password/success" : "/sign-up/personal-details");
        return;
      }
      const feedback = await emailVerificationError(response, fallback);
      if (response.status === 401) setNeedsVerification(true);
      setStatus(feedback.message);
    } catch {
      setStatus(reset ? "Couldn’t reach the password reset service. Check your connection and try again."
        : "Couldn’t reach the signup service. Check your connection and try again.");
    } finally {
      requestInProgress.current = false;
      setPending(false);
    }
  }

  return (
    <div className="row-start-3 w-full max-w-[22rem] self-center justify-self-center md:row-start-2">
      <h1 id="account-heading" className="text-[1.5625rem] leading-[1.875rem] font-semibold tracking-normal">
        {saved ? (reset ? "Password updated" : "Password created") : (reset ? "Create a new password" : "Create your password")}
      </h1>
      {saved ? (
        <p role="status" className="mt-2 text-sm leading-5 text-[#006b56]">
          {reset ? "Opening your confirmation…" : "Opening personal details…"}
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">
            {reset ? "Choose a strong password to secure your account and regain access." : "Choose a strong password to keep your account secure."}
          </p>
          <form className="mt-6" method="post" onSubmit={savePassword}>
            <PasswordField id="new-password" label="Enter new password" value={password} onChange={setPassword} readOnly={pending} describedBy="password-requirements" />

            <div className="mt-2.5 grid grid-cols-4 gap-1" aria-hidden="true">
              {[0, 1, 2, 3].map((index) => (
                <span key={index} className={`h-1 rounded-full ${index < segments ? strengthBarClass : reset ? "bg-[#eee]" : "bg-[#dedede]"}`} />
              ))}
            </div>
            <div className="mt-2 flex justify-between text-[0.625rem] leading-4 text-[#696969]" aria-live="polite">
              <span>Password strength</span>
              <span className={strengthTextClass}>{strength}</span>
            </div>

            <div id="password-requirements" className="mt-2 rounded-md border border-[#dedede] bg-[#f7f7f7] p-3">
              <p className="text-[0.8125rem] leading-5 font-medium">Your password must contain</p>
              <ul className="mt-1.5 space-y-1 text-xs leading-5">
                {requirements.map(({ label, met }) => (
                  <li key={label} className={`flex items-center gap-2 ${reset ? (met ? "text-[#146536]" : "text-[#5f5f5f]") : ""}`}>
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className={`size-4 shrink-0 ${met ? "text-[#146536]" : "text-[#737373]"}`}>
                      <circle cx="8" cy="8" r="6.5" />
                      {met && <path d="m5 8 2 2 4-4" />}
                    </svg>
                    <span className="sr-only">{met ? "Met: " : "Required: "}</span>{label}
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-2">
              <PasswordField id="confirm-password" label="Confirm new password" value={confirmation} onChange={setConfirmation} readOnly={pending} describedBy={mismatch ? "password-mismatch" : undefined} />
              {mismatch && <p id="password-mismatch" className="mt-1 text-xs text-[#9e2a29]">Passwords do not match.</p>}
            </div>
            <button type="submit" disabled={!canSave} className={`mt-3.5 ${primaryActionClass} disabled:cursor-not-allowed disabled:bg-[#e1e1e1] disabled:text-[#696969]`}>
              {pending ? "Saving…" : reset ? "Reset password" : "Continue"}
            </button>
          </form>
          <p role="status" className="text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">{status}</p>
          {needsVerification && <Link href={reset ? "/forgot-password" : "/sign-up"} className={`mt-2 inline-block text-xs font-bold ${textActionClass}`}>
            {reset ? "Request a new verification code" : "Return to sign up"}
          </Link>}
        </>
      )}
    </div>
  );
}
