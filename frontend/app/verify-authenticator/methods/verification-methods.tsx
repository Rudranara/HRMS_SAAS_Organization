"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { focusClass, textActionClass } from "@/components/account-ui";
import { passkeyFeedback, passkeyRequest, type SignInMethodAvailability } from "../../passkey-request";

const methods = [
  {
    name: "Authenticator app",
    description: "Use a code from your authenticator app.",
    href: "/verify-authenticator",
    icon: <><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M12 18h.01" /></>,
  },
  {
    name: "Passkey",
    description: "Use your fingerprint, face or device PIN.",
    href: "/verify-authenticator/passkey",
    icon: <path d="M2.5 10a9.7 9.7 0 0 1 18.2-2.7m.8 3.2c.4 2 .3 4.1 0 6.3M3.2 13.7c0 1.3-.2 2.4-.5 3.7m3.9-6.3a5.6 5.6 0 0 1 11.1 1c0 3-.2 5.9-1.1 8.6M6.4 14c-.1 2.1-.6 4.1-1.4 6m4.2-8a2.9 2.9 0 0 1 5.8 0c0 4-.6 7.5-1.5 10M12 12v2.7m-.4 3.1c-.2 1.5-.5 2.9-1 4.2" />,
  },
  {
    name: "Email verification",
    description: "Receive a code by email.",
    href: "/verify-authenticator/email",
    icon: <><rect x="2" y="4" width="20" height="16" rx="4" /><path d="m3 7 6.3 4.3a4.8 4.8 0 0 0 5.4 0L21 7" /></>,
  },
  {
    name: "SMS verification",
    description: "Receive a code by text message.",
    href: "/verify-authenticator/sms",
    icon: <path d="M3.5 16.5a10 10 0 1 1 4 4L2 22z" />,
  },
  {
    name: "Recovery code",
    description: "Use one of your saved recovery codes.",
    href: "/verify-authenticator/recovery-code",
    icon: <path d="M14.5 3a6.5 6.5 0 0 0-6.1 8.8L2 18v4h4v-2h3v-3l2.2-2.2A6.5 6.5 0 1 0 14.5 3Zm2 5h.01" />,
  },
];

export function VerificationMethods() {
  const [availability, setAvailability] = useState<SignInMethodAvailability["data"] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const request = new AbortController();
    void passkeyRequest<SignInMethodAvailability>("/sign-in/totp", request.signal).then(({ data }) => {
      if (!request.signal.aborted) setAvailability(data);
    }).catch((problem: unknown) => {
      if (!request.signal.aborted) setError(passkeyFeedback(problem));
    });
    return () => request.abort();
  }, []);

  if (!availability) {
    return <p className="mt-6 text-sm" role="status">{error || "Checking available methods…"}</p>;
  }
  const availableMethods = methods.filter(({ href }) => {
    if (href === "/verify-authenticator/passkey") return availability.hasPasskey;
    if (href === "/verify-authenticator/email" && availability.emailUnavailable) return false;
    return !availability.passkeyOnly;
  });
  if (availableMethods.length === 0) {
    return <p className="mt-6 text-sm" role="status">This sign-in has no available verification methods.</p>;
  }
  const methodClass = `flex w-full cursor-pointer items-center gap-3 rounded-lg border border-[#dedede] p-3 text-left hover:bg-[#f7f7f7] ${focusClass}`;

  return (
    <>
    <ul className="mt-6 space-y-3">
      {availableMethods.map(({ name, description, href, icon }) => (
        <li key={name}>
          <Link href={href} className={methodClass}>
            <span className="grid size-10 shrink-0 place-items-center rounded bg-[#f4f4f4]">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-5">
                {icon}
              </svg>
            </span>
            <span className="min-w-0 flex-1 text-xs leading-4">
              <span className="block font-medium">{name}</span>
              <span className="mt-1 block text-[#5f5f5f]">{description}</span>
            </span>
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-[#656565]">
              <path d="m6 4 4 4-4 4" />
            </svg>
          </Link>
        </li>
      ))}
    </ul>
    <p className="mt-6 text-center text-xs leading-4 text-[#5f5f5f]">
      {availability.passkeyOnly ? "If your usual passkey is unavailable, use another passkey registered to this account." : !availability.emailUnavailable && (
        <>Can&apos;t access any of these methods?{" "}
          <Link href="/forgot-password" className={`font-medium ${textActionClass}`}>Recover your account</Link>
        </>
      )}
    </p>
    </>
  );
}
