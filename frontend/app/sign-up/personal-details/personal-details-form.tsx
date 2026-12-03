"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { fieldClass, inputClass, primaryActionClass, textActionClass } from "@/components/account-ui";
import { emailVerificationError, postSignup } from "../email-verification";
import { CountryCodePicker, defaultDialingOption } from "./country-code-picker";

export function PersonalDetailsForm() {
  const router = useRouter();
  const [country, setCountry] = useState(defaultDialingOption);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [expired, setExpired] = useState(false);
  const [status, setStatus] = useState("");
  const requestInProgress = useRef(false);

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestInProgress.current || expired) return;

    const fields = new FormData(event.currentTarget);
    const firstName = String(fields.get("firstName") ?? "").trim();
    const lastName = String(fields.get("lastName") ?? "").trim();
    const input = String(fields.get("phoneNumber") ?? "").trim();
    const compact = input.replace(/[ ().-]/g, "");
    const phoneNumber = compact.startsWith("+") ? compact : country.code + compact;

    if (!firstName || !lastName) {
      setStatus("Enter your first and last name.");
      return;
    }
    if (!/^\+?[0-9 ().-]+$/.test(input) || !/^\+[1-9][0-9]{6,14}$/.test(phoneNumber)) {
      setStatus("Enter a valid phone number, including the country code if you selected Other.");
      return;
    }

    requestInProgress.current = true;
    setPending(true);
    setStatus("");
    try {
      const response = await postSignup("/personal-details", { firstName, lastName, phoneNumber });
      if (response.status === 204) {
        setSaved(true);
        router.replace("/sign-up/success");
        return;
      }
      const feedback = await emailVerificationError(response, "We couldn’t save your details. Check your entries and try again.");
      if (response.status === 401) setExpired(true);
      setStatus(feedback.message);
    } catch {
      setStatus("Couldn’t reach the signup service. Check your connection and try again.");
    } finally {
      requestInProgress.current = false;
      setPending(false);
    }
  }

  return (
    <div className="row-start-3 w-full max-w-[22rem] self-center justify-self-center md:row-start-2">
      <h1 id="account-heading" className="text-[1.5625rem] leading-[1.875rem] font-semibold tracking-normal">
        {saved ? "Account created" : "Tell us about yourself"}
      </h1>
      {saved ? (
        <p role="status" className="mt-2 text-sm leading-5 text-[#006b56]">Opening your welcome page…</p>
      ) : (
        <>
          <p className="mt-2 text-sm leading-5 text-[#5f5f5f]">Enter your name and contact details to personalize your experience.</p>
          <form className="mt-6" method="post" onSubmit={saveDetails}>
            <div className="grid grid-cols-2 gap-2">
              <label className={fieldClass}>
                <span className="sr-only">First name</span>
                <input name="firstName" autoComplete="given-name" placeholder="First name" maxLength={100} required readOnly={pending} className={inputClass} />
              </label>
              <label className={fieldClass}>
                <span className="sr-only">Last name</span>
                <input name="lastName" autoComplete="family-name" placeholder="Last name" maxLength={100} required readOnly={pending} className={inputClass} />
              </label>
            </div>
            <div className={`relative mt-2 ${fieldClass}`}>
              <CountryCodePicker country={country} onChange={setCountry} disabled={pending} />
              <label className="h-full min-w-0 flex-1">
                <span className="sr-only">Phone number</span>
                <input name="phoneNumber" type="tel" autoComplete="tel" placeholder={country.code ? "Phone number" : "+ Country code and number"} maxLength={32} required readOnly={pending} className={`w-full ${inputClass}`} />
              </label>
            </div>
            <button type="submit" disabled={pending || expired} className={`mt-3.5 ${primaryActionClass} disabled:cursor-not-allowed disabled:opacity-60`}>
              {pending ? "Saving…" : "Create account"}
            </button>
          </form>
          <p role="status" className="text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">{status}</p>
          {expired && <Link href="/sign-up" className={`mt-2 inline-block text-xs font-bold ${textActionClass}`}>Return to sign up</Link>}
        </>
      )}
    </div>
  );
}
