"use client";

import { useState } from "react";
import { AccountCheckbox, focusClass } from "./account-ui";

type LegalDocument = "Terms of Service" | "Privacy Policy";

export function AccountLegalButton({ document, onStatus, underline = true }: {
  document: LegalDocument;
  onStatus: (message: string) => void;
  underline?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => onStatus(`${document} is not available yet.`)}
      className={`cursor-pointer rounded-sm text-[#333] underline-offset-2 ${underline ? "underline" : "hover:underline"} ${focusClass}`}
    >
      {document}
    </button>
  );
}

export function SignupConsent({ onTermsChange, onMarketingChange, onStatus }: {
  onTermsChange: (accepted: boolean) => void;
  onMarketingChange?: (accepted: boolean) => void;
  onStatus: (message: string) => void;
}) {
  return (
    <>
      <div className="mt-4 flex items-start gap-2.5 text-xs leading-5 text-[#5f5f5f]">
        <div className="pt-0.5"><AccountCheckbox id="accept-terms" aria-labelledby="terms-consent" required onChange={(event) => onTermsChange(event.currentTarget.checked)} /></div>
        <p id="terms-consent">
          <label htmlFor="accept-terms" className="cursor-pointer">I agree to the</label>{" "}
          <AccountLegalButton document="Terms of Service" onStatus={onStatus} />
          <label htmlFor="accept-terms" className="cursor-pointer"> and acknowledge that I have read and understood the </label>
          <AccountLegalButton document="Privacy Policy" onStatus={onStatus} />.
        </p>
      </div>
      <label className="mt-3.5 flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-[#5f5f5f]">
        <span className="pt-0.5"><AccountCheckbox onChange={(event) => onMarketingChange?.(event.currentTarget.checked)} /></span>
        <span>I agree to receive product updates, newsletters, event invitations, and promotional offers from My Attendance via email. I can unsubscribe at any time.</span>
      </label>
    </>
  );
}

export function AccountFooter({ compact = false }: { compact?: boolean }) {
  const [status, setStatus] = useState("");

  return (
    <footer className="row-start-4 mt-10 self-end text-center text-[0.6875rem] leading-4 text-[#5f5f5f] md:row-start-3 md:mt-6">
      {!compact && <p>By continuing, you agree to our</p>}
      <p>
        <AccountLegalButton document="Terms of Service" onStatus={setStatus} underline={!compact} />
        {compact ? " • " : " and acknowledge our "}
        <AccountLegalButton document="Privacy Policy" onStatus={setStatus} underline={!compact} />
      </p>
      <p role="status" className="not-empty:mt-2">{status}</p>
    </footer>
  );
}
