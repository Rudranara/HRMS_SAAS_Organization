"use client";

import { useState } from "react";
import { focusClass } from "./account-ui";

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
