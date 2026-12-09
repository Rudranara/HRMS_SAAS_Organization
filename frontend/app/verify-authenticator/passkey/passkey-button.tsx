"use client";

import { useState } from "react";
import { primaryActionClass } from "@/components/account-ui";

export function PasskeyButton() {
  const [status, setStatus] = useState("");

  return (
    <>
      <button
        type="button"
        onClick={() => setStatus("Passkey sign-in is not available yet.")}
        className={`mt-6 gap-2 ${primaryActionClass}`}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-5 shrink-0">
          <path d="M2.5 10a9.7 9.7 0 0 1 18.2-2.7m.8 3.2c.4 2 .3 4.1 0 6.3M3.2 13.7c0 1.3-.2 2.4-.5 3.7m3.9-6.3a5.6 5.6 0 0 1 11.1 1c0 3-.2 5.9-1.1 8.6M6.4 14c-.1 2.1-.6 4.1-1.4 6m4.2-8a2.9 2.9 0 0 1 5.8 0c0 4-.6 7.5-1.5 10M12 12v2.7m-.4 3.1c-.2 1.5-.5 2.9-1 4.2" />
        </svg>
        Continue with passkey
      </button>
      <p role="status" className="text-center text-xs leading-4 text-[#565656] not-empty:mt-3">{status}</p>
    </>
  );
}
