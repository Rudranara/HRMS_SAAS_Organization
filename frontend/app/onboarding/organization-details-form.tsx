"use client";

import { useState, type FormEvent } from "react";
import { fieldClass, inputClass, primaryActionClass } from "@/components/account-ui";
import { onboardingDraftKeys, useOnboardingDraft } from "./onboarding-draft";

const draftKey = onboardingDraftKeys.organization;
const emptyDetails = { name: "", website: "" };
type OrganizationDetails = typeof emptyDetails;

function decodeDraft(raw: string): OrganizationDetails {
  if (!raw) return emptyDetails;
  try {
    const draft = JSON.parse(raw);
    if (typeof draft?.name === "string" && typeof draft?.website === "string") return draft;
  } catch {
    // A missing or malformed draft leaves the form blank.
  }
  return emptyDetails;
}

function isValidWebsite(website: string) {
  try {
    const url = new URL(`https://${website}`);
    return url.hostname.includes(".") && !url.username && !url.password && !/\s/.test(website);
  } catch {
    return false;
  }
}

export function OrganizationDetailsForm({ onContinue }: { onContinue: () => void }) {
  const raw = useOnboardingDraft(draftKey);
  const [editedDetails, setEditedDetails] = useState<OrganizationDetails | null>(null);
  const [invalidField, setInvalidField] = useState<keyof OrganizationDetails | null>(null);
  const [status, setStatus] = useState("");
  const details = editedDetails ?? decodeDraft(raw);

  function edit(field: keyof OrganizationDetails, value: string) {
    setEditedDetails({ ...details, [field]: value });
    setInvalidField(null);
    setStatus("");
  }

  function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = details.name.trim();
    const websiteInput = details.website.trim();
    const website = websiteInput.replace(/^https?:\/\//i, "");
    if (!name) {
      setInvalidField("name");
      setStatus("Enter your organization name.");
      return;
    }
    if (websiteInput && !isValidWebsite(website)) {
      setInvalidField("website");
      setStatus("Enter a valid website address, such as example.com.");
      return;
    }

    try {
      window.sessionStorage.setItem(draftKey, JSON.stringify({ name, website }));
    } catch {
      setStatus("Your browser couldn’t save these details. Please try again.");
      return;
    }
    setEditedDetails({ name, website });
    onContinue();
  }

  return (
    <form method="post" onSubmit={saveDetails} className="mt-6">
      <label htmlFor="organization-name" className="block text-sm leading-5 font-medium">What&apos;s your organization name?</label>
      <div className={`mt-1.5 ${fieldClass}`}>
        <input
          id="organization-name"
          autoComplete="organization"
          placeholder="Acme Technology Pvt. Ltd."
          maxLength={150}
          required
          aria-invalid={invalidField === "name" || undefined}
          aria-describedby={invalidField === "name" ? "organization-details-status" : undefined}
          value={details.name}
          onChange={(event) => edit("name", event.currentTarget.value)}
          className={inputClass}
        />
      </div>

      <label htmlFor="organization-website" className="mt-2.5 block text-sm leading-5 font-medium">Do you have a company website?</label>
      <div className={`mt-1.5 ${fieldClass} overflow-hidden pl-0`}>
        <span aria-hidden="true" className="flex h-full shrink-0 items-center border-r border-[#dedede] bg-[#efefef] px-3 text-sm">https://</span>
        <input
          id="organization-website"
          type="text"
          inputMode="url"
          autoComplete="url"
          spellCheck={false}
          placeholder="acmetechnology.com"
          maxLength={2048}
          aria-invalid={invalidField === "website" || undefined}
          aria-describedby={invalidField === "website" ? "organization-details-status" : undefined}
          value={details.website}
          onChange={(event) => edit("website", event.currentTarget.value)}
          className={inputClass}
        />
      </div>
      <button type="submit" className={`mt-6 ${primaryActionClass}`}>Continue</button>
      <p id="organization-details-status" role="status" className={`text-xs leading-5 not-empty:mt-2 ${invalidField ? "text-[#9e2a29]" : "text-[#5f5f5f]"}`}>
        {status}
      </p>
    </form>
  );
}
