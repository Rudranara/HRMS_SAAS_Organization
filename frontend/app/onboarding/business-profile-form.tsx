"use client";

import { useState, type FormEvent } from "react";
import { focusClass, primaryActionClass, textActionClass } from "@/components/account-ui";
import { onboardingDraftKeys, useOnboardingDraft } from "./onboarding-draft";

const draftKey = onboardingDraftKeys.business;
const mainIndustries = [
  "IT & Software", "Digital Marketing & Advertising", "Manufacturing", "Retail & Wholesale", "Real Estate",
  "Business Consulting", "Healthcare", "Tourism", "Education & Training", "Automotive", "Others",
];
const moreIndustries = [
  "Agriculture", "Construction", "Finance & Banking", "Food & Beverage", "Logistics & Transportation", "Nonprofit", "Telecommunications",
];
const teamSizes = ["1–10", "11–25", "26–50", "51–100", "101–250", "251–500", "501–1,000", "1,001–5,000", "5,001+"];
const defaultProfile = { industry: "", teamSize: "51–100" };
type BusinessProfile = typeof defaultProfile;

function decodeProfile(raw: string): BusinessProfile {
  if (!raw) return defaultProfile;
  try {
    const draft = JSON.parse(raw);
    if ((mainIndustries.includes(draft?.industry) || moreIndustries.includes(draft?.industry)) && teamSizes.includes(draft?.teamSize)) {
      return { industry: draft.industry, teamSize: draft.teamSize };
    }
  } catch {
    // A malformed draft leaves the form at its defaults.
  }
  return defaultProfile;
}

export function BusinessProfileForm({ onContinue }: { onContinue: () => void }) {
  const raw = useOnboardingDraft(draftKey);
  const [editedProfile, setEditedProfile] = useState<BusinessProfile | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState("");
  const profile = editedProfile ?? decodeProfile(raw);
  const industryOptions = expanded ? moreIndustries : moreIndustries.filter((industry) => industry === profile.industry);
  const sizeIndex = teamSizes.indexOf(profile.teamSize);
  const sliderFill = (sizeIndex / (teamSizes.length - 1)) * 100;

  function edit(changes: Partial<BusinessProfile>) {
    setEditedProfile({ ...profile, ...changes });
    setStatus("");
  }

  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile.industry) return;
    try {
      window.sessionStorage.setItem(draftKey, JSON.stringify(profile));
    } catch {
      setStatus("Your browser couldn’t save these details. Please try again.");
      return;
    }
    onContinue();
  }

  return (
    <form method="post" onSubmit={saveProfile} className="mt-6">
      <fieldset>
        <legend className="text-sm leading-5 font-medium">Which industry best describes your business?</legend>
        <div id="business-industries" className="mt-3 flex flex-wrap gap-2">
          {[...mainIndustries, ...industryOptions].map((industry) => (
            <label key={industry} className="relative inline-flex">
              <input type="radio" name="industry" value={industry} checked={profile.industry === industry} required
                onChange={() => edit({ industry })} className="peer sr-only" />
              <span className="inline-flex min-h-[1.875rem] cursor-pointer items-center gap-2 rounded-lg border border-[#ededed] bg-[#f8f8f8] px-3 text-xs leading-4 text-[#5f5f5f] hover:bg-[#eee] peer-checked:border-[#007f66] peer-checked:bg-[#007f66] peer-checked:font-medium peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#007861]">
                {industry}
                {profile.industry === industry && (
                  <svg aria-hidden="true" className="size-3.5 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m3 8 3 3 7-7" />
                  </svg>
                )}
              </span>
            </label>
          ))}
        </div>
        <button type="button" aria-expanded={expanded} aria-controls="business-industries" onClick={() => setExpanded(!expanded)}
          className={`mt-2.5 inline-flex items-center gap-1.5 text-xs leading-5 font-medium ${textActionClass}`}>
          {expanded ? "Show fewer industries" : "View all industries"}
          <svg aria-hidden="true" className={`size-3.5 ${expanded ? "rotate-180" : ""}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
            <path d="m4 6 4 4 4-4" />
          </svg>
        </button>
      </fieldset>

      <div className="mt-6">
        <label htmlFor="organization-team-size" className="block text-sm leading-5 font-medium">How many people work at your organization?</label>
        <p aria-hidden="true" className="mt-3.5 flex items-center gap-2 text-xs leading-6 text-[#5f5f5f]">
          <strong className="text-lg font-semibold text-[#2d2e2e]">{profile.teamSize}</strong> employees
        </p>
        <div className="relative mt-0.5 flex h-7 items-center">
          <div aria-hidden="true" className="absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-[#f3f3f3]">
            <div className="h-full rounded-full bg-[#007f66]" style={{ width: `${sliderFill}%` }} />
          </div>
          <input id="organization-team-size" type="range" min={0} max={teamSizes.length - 1} step={1} value={sizeIndex}
            aria-valuetext={`${profile.teamSize} employees`} onChange={(event) => edit({ teamSize: teamSizes[event.currentTarget.valueAsNumber] })}
            className={`relative h-full w-full cursor-pointer appearance-none rounded-full bg-transparent [&::-webkit-slider-thumb]:size-[18px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-[#dedede] [&::-webkit-slider-thumb]:bg-[#f7f7f7] [&::-webkit-slider-thumb]:shadow-sm [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-[#dedede] [&::-moz-range-thumb]:bg-[#f7f7f7] [&::-moz-range-thumb]:shadow-sm ${focusClass}`} />
        </div>
      </div>

      <button type="submit" className={`mt-3.5 ${primaryActionClass}`}>Continue</button>
      <p role="status" className="text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">{status}</p>
    </form>
  );
}
