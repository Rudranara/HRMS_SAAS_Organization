"use client";

import { useState } from "react";
import { primaryActionClass } from "@/components/account-ui";

export function CreatePasskeyButton() {
  const [showStatus, setShowStatus] = useState(false);

  return (
    <>
      <button type="button" className={`mt-6 ${primaryActionClass}`} onClick={() => setShowStatus(true)}>
        Create passkey
      </button>
      <p role="status" className="text-center text-xs leading-4 text-[#5f5f5f] not-empty:mt-3">
        {showStatus && "Passkey registration is not available yet. Use an authenticator app to continue setup."}
      </p>
    </>
  );
}
