"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { SignupConsent } from "@/components/account-footer";
import { fieldClass, inputClass, primaryActionClass, textActionClass } from "@/components/account-ui";
import { emailVerificationError, postSignup } from "../email-verification";
import { CountryCodePicker, defaultDialingOption } from "./country-code-picker";

const namePattern = /^[^\p{Cc}]{1,100}$/u;

function normalizePhoneNumber(value: string, dialingCode: string) {
  const input = value.trim();
  if (!/^\+?[0-9 ().-]+$/.test(input)) return null;
  const compact = input.replace(/[ ().-]/g, "");
  const phoneNumber = compact.startsWith("+") ? compact : dialingCode + compact;
  return /^\+[1-9][0-9]{6,14}$/.test(phoneNumber) ? phoneNumber : null;
}

export function PersonalDetailsForm() {
  const router = useRouter();
  const [country, setCountry] = useState(defaultDialingOption);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [expired, setExpired] = useState(false);
  const [status, setStatus] = useState("");
  const requestInProgress = useRef(false);
  const [verifiedEmail, setVerifiedEmail] = useState<string>();
  const [requiresLegalConsent, setRequiresLegalConsent] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [profileStatus, setProfileStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [givenName, setGivenName] = useState("");
  const [familyName, setFamilyName] = useState("");
  const [phoneInput, setPhoneInput] = useState("");
  const editedGivenName = useRef(false);
  const editedFamilyName = useRef(false);

  const firstName = givenName.trim();
  const lastName = familyName.trim();
  const phoneNumber = normalizePhoneNumber(phoneInput, country.code);
  const canSubmit = profileStatus === "ready" && !pending && !expired &&
    namePattern.test(firstName) && namePattern.test(lastName) && Boolean(phoneNumber) &&
    (!requiresLegalConsent || termsAccepted);

  useEffect(() => {
    const api = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
    const controller = new AbortController();
    async function loadProfile() {
      if (!api) throw new Error("Account service unavailable");
      const response = await fetch(`${api}/signup/personal-details`, {
        credentials: "include",
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      });
      const profile = response.status === 200 ? await response.json() : null;
      if (response.status !== 200 && response.status !== 204) throw new Error("Account service unavailable");
      if (controller.signal.aborted) return;
      if (profile) {
        setVerifiedEmail(profile.email);
        setRequiresLegalConsent(profile.requiresLegalConsent === true);
        if (!editedGivenName.current) setGivenName(profile.firstName ?? "");
        if (!editedFamilyName.current) setFamilyName(profile.lastName ?? "");
      }
      setProfileStatus("ready");
    }
    void loadProfile().catch(() => {
      if (!controller.signal.aborted) setProfileStatus("failed");
    });
    return () => controller.abort();
  }, [profileAttempt]);

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !phoneNumber || requestInProgress.current) return;

    requestInProgress.current = true;
    setPending(true);
    setStatus("");
    try {
      const response = await postSignup("/personal-details", {
        firstName, lastName, phoneNumber,
        ...(requiresLegalConsent && { termsAccepted, marketingConsent }),
      });
      if (response.status === 204) {
        setSaved(true);
        router.replace("/sign-up/success");
        return;
      }
      const feedback = await emailVerificationError(response, "We couldn’t save your details. Check your entries and try again.");
      if (response.status === 401) setExpired(true);
      if (feedback.code === "SIGNUP_LEGAL_CONSENT_REQUIRED") setRequiresLegalConsent(true);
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
          {verifiedEmail && <p className="mt-2 break-all text-xs leading-5 text-[#5f5f5f]">Verified email {verifiedEmail}</p>}
          <form className="mt-6" method="post" onSubmit={saveDetails}>
            <div className="grid grid-cols-2 gap-2">
              <label className={fieldClass}>
                <span className="sr-only">First name</span>
                <input value={givenName} onChange={(event) => {
                  editedGivenName.current = true;
                  setGivenName(event.currentTarget.value);
                }} name="firstName" autoComplete="given-name" placeholder="First name" maxLength={100} required readOnly={pending} className={inputClass} />
              </label>
              <label className={fieldClass}>
                <span className="sr-only">Last name</span>
                <input value={familyName} onChange={(event) => {
                  editedFamilyName.current = true;
                  setFamilyName(event.currentTarget.value);
                }} name="lastName" autoComplete="family-name" placeholder="Last name" maxLength={100} required readOnly={pending} className={inputClass} />
              </label>
            </div>
            <div className={`relative mt-2 ${fieldClass}`}>
              <CountryCodePicker country={country} onChange={setCountry} disabled={pending} />
              <label className="h-full min-w-0 flex-1">
                <span className="sr-only">Phone number</span>
                <input value={phoneInput} onChange={(event) => setPhoneInput(event.currentTarget.value)} name="phoneNumber" type="tel" autoComplete="tel" placeholder={country.code ? "Phone number" : "+ Country code and number"} maxLength={32} required readOnly={pending} className={`w-full ${inputClass}`} />
              </label>
            </div>
            {requiresLegalConsent && (
              <SignupConsent onTermsChange={setTermsAccepted} onMarketingChange={setMarketingConsent} onStatus={setStatus} />
            )}
            <button type="submit" disabled={!canSubmit} className={`mt-3.5 ${primaryActionClass} disabled:cursor-not-allowed disabled:opacity-60`}>
              {pending ? "Saving…" : "Create account"}
            </button>
          </form>
          <p role="status" className="text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">
            {profileStatus === "failed" ? "Couldn’t check your signup details." : status}
          </p>
          {profileStatus === "failed" && (
            <button type="button" onClick={() => {
              setProfileStatus("loading");
              setProfileAttempt((attempt) => attempt + 1);
            }} className={`mt-2 text-xs font-bold ${textActionClass}`}>Try again</button>
          )}
          {expired && <Link href="/sign-up" className={`mt-2 inline-block text-xs font-bold ${textActionClass}`}>Return to sign up</Link>}
        </>
      )}
    </div>
  );
}
