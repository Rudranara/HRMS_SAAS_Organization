"use client";

import Link from "next/link";
import { useState } from "react";
import { focusClass } from "@/components/account-ui";

const methods = [
  {
    name: "Authenticator app",
    description: "Generate verification codes using an authenticator app.",
    recommended: true,
    href: "/onboarding/authenticator",
    icon: (
      <>
        <rect x="6" y="2" width="12" height="20" rx="2" />
        <path d="M12 18h.01" />
      </>
    ),
  },
  {
    name: "Passkey",
    description: "Use your fingerprint, face or device PIN to authenticate securely.",
    recommended: false,
    icon: (
      <path d="M2.5 10a9.7 9.7 0 0 1 18.2-2.7m.8 3.2c.4 2 .3 4.1 0 6.3M3.2 13.7c0 1.3-.2 2.6-.5 3.7m3.9-6.3a5.6 5.6 0 0 1 11.1 1c0 3-.2 5.6-1.1 8.1M6.4 14c-.1 2.1-.5 4.2-1.2 6.2m4-5.6c0-1.4.2-2.3.7-3a2.4 2.4 0 0 1 4.4 1.4c0 3.2-.5 6.2-1.5 9m-4.3-1.2c.6-1.3.8-2.8.8-3.9m2.8-3.5v2.8" />
    ),
  },
];

export function AuthenticationMethods() {
  const [status, setStatus] = useState("");
  const methodClassName = `flex w-full cursor-pointer items-center gap-3 rounded-lg border border-[#dedede] p-3 text-left hover:bg-[#f7f7f7] ${focusClass}`;

  return (
    <>
      <ul className="mt-6 space-y-3">
        {methods.map(({ name, description, recommended, icon, href }) => {
          const content = (
            <>
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded bg-[#f4f4f4]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-5">
                  {icon}
                </svg>
              </span>
              <span className="min-w-0 flex-1 text-xs leading-4">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                  {name}
                  {recommended && <span className="rounded-md bg-[#d9fae8] px-1.5 py-0.5 text-[0.6875rem] font-normal text-[#17623e]">Recommended</span>}
                </span>
                <span className="mt-1 block text-[#5f5f5f]">{description}</span>
              </span>
              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-[#656565]">
                <path d="m6 4 4 4-4 4" />
              </svg>
            </>
          );

          return (
            <li key={name}>
              {href ? (
                <Link href={href} className={methodClassName}>{content}</Link>
              ) : (
                <button type="button" onClick={() => setStatus(`${name} setup is not available yet.`)} className={methodClassName}>
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p role="status" className="text-xs leading-4 text-[#5f5f5f] not-empty:mt-3">{status}</p>
    </>
  );
}
