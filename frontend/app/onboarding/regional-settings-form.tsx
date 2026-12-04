"use client";

import { useState, type FormEvent } from "react";
import { AccountOptionPicker } from "@/components/account-option-picker";
import { primaryActionClass } from "@/components/account-ui";
import { countryDialingOptions, defaultDialingOption } from "@/components/country-calling-codes";
import { CountryPicker } from "@/components/country-picker";
import { onboardingDraftKeys, useOnboardingDraft } from "./onboarding-draft";

const draftKey = onboardingDraftKeys.regional;
const dropdownMaxHeight = 206;
const currencyDropdownMaxHeight = 142;
const regions = [
  { value: "au", timeZone: "Australia/Sydney", currency: "AUD" },
  { value: "bd", timeZone: "Asia/Dhaka", currency: "BDT" },
  { value: "ca", timeZone: "America/Toronto", currency: "CAD" },
  { value: "fr", timeZone: "Europe/Paris", currency: "EUR" },
  { value: "de", timeZone: "Europe/Berlin", currency: "EUR" },
  { value: "in", timeZone: "Asia/Kolkata", currency: "INR" },
  { value: "id", timeZone: "Asia/Jakarta", currency: "IDR" },
  { value: "jp", timeZone: "Asia/Tokyo", currency: "JPY" },
  { value: "np", timeZone: "Asia/Kathmandu", currency: "NPR" },
  { value: "sg", timeZone: "Asia/Singapore", currency: "SGD" },
  { value: "gb", timeZone: "Europe/London", currency: "GBP" },
  { value: "us", timeZone: "America/New_York", currency: "USD" },
  { value: "ae", timeZone: "Asia/Dubai", currency: "AED" },
];
const regionOptions = countryDialingOptions.map((option) => ({ ...option, id: option.id.toLowerCase() }));
const defaultRegion = { ...defaultDialingOption, id: defaultDialingOption.id.toLowerCase() };
const timeZones = [
  { id: "Asia/Kolkata", name: "(UTC+05:30) Kolkata" },
  { id: "Asia/Dubai", name: "(UTC+04:00) Dubai" },
  { id: "Europe/London", name: "(UTC+00:00) London" },
  { id: "America/New_York", name: "(UTC-05:00) New York" },
  { id: "America/Los_Angeles", name: "(UTC-08:00) Los Angeles" },
  { id: "Asia/Singapore", name: "(UTC+08:00) Singapore" },
  { id: "Europe/Berlin", name: "(UTC+01:00) Berlin" },
  { id: "Asia/Dhaka", name: "(UTC+06:00) Dhaka" },
  { id: "Asia/Jakarta", name: "(UTC+07:00) Jakarta" },
  { id: "Asia/Kathmandu", name: "(UTC+05:45) Kathmandu" },
  { id: "Europe/Paris", name: "(UTC+01:00) Paris" },
  { id: "Australia/Sydney", name: "(UTC+10:00) Sydney" },
  { id: "Asia/Tokyo", name: "(UTC+09:00) Tokyo" },
  { id: "America/Toronto", name: "(UTC-05:00) Toronto" },
];
const currencies = [
  { id: "INR", name: "INR - Indian Rupee (₹)" },
  { id: "USD", name: "USD - US Dollar ($)" },
  { id: "EUR", name: "EUR - Euro (€)" },
  { id: "GBP", name: "GBP - British Pound (£)" },
  { id: "AUD", name: "AUD - Australian Dollar" }, { id: "BDT", name: "BDT - Bangladeshi Taka" },
  { id: "CAD", name: "CAD - Canadian Dollar" }, { id: "IDR", name: "IDR - Indonesian Rupiah" },
  { id: "JPY", name: "JPY - Japanese Yen (¥)" }, { id: "NPR", name: "NPR - Nepalese Rupee" },
  { id: "SGD", name: "SGD - Singapore Dollar" }, { id: "AED", name: "AED - UAE Dirham" },
];

const defaultSettings = { country: "in", timeZone: "Asia/Kolkata", currency: "INR" };
type RegionalSettings = typeof defaultSettings;

function decodeSettings(raw: string): RegionalSettings {
  if (!raw) return defaultSettings;
  try {
    const draft = JSON.parse(raw);
    if (regions.some(({ value }) => value === draft?.country)
      && timeZones.some(({ id }) => id === draft?.timeZone)
      && currencies.some(({ id }) => id === draft?.currency)) {
      return { country: draft.country, timeZone: draft.timeZone, currency: draft.currency };
    }
  } catch {
    // A malformed draft leaves the form at its defaults.
  }
  return defaultSettings;
}

export function RegionalSettingsForm({ onContinue }: { onContinue: () => void }) {
  const raw = useOnboardingDraft(draftKey);
  const [editedSettings, setEditedSettings] = useState<RegionalSettings | null>(null);
  const [status, setStatus] = useState("");
  const settings = editedSettings ?? decodeSettings(raw);
  const selectedTimeZone = timeZones.find(({ id }) => id === settings.timeZone) ?? timeZones[0];
  const selectedCurrency = currencies.find(({ id }) => id === settings.currency) ?? currencies[0];

  function edit(changes: Partial<RegionalSettings>) {
    setEditedSettings((previous) => ({ ...(previous ?? settings), ...changes }));
    setStatus("");
  }

  function selectCountry(country: string) {
    const region = regions.find(({ value }) => value === country);
    if (region) edit({ country, timeZone: region.timeZone, currency: region.currency });
  }

  function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      window.sessionStorage.setItem(draftKey, JSON.stringify(settings));
    } catch {
      setStatus("Your browser couldn’t save these details. Please try again.");
      return;
    }
    onContinue();
  }

  return (
    <form method="post" onSubmit={saveSettings} className="mt-6">
      <div className="space-y-2.5">
        <div>
          <label htmlFor="onboarding-country" className="block text-sm leading-5 font-medium">Country or region</label>
          <CountryPicker region triggerId="onboarding-country" options={regionOptions} maxMenuHeight={dropdownMaxHeight}
            country={regionOptions.find(({ id }) => id === settings.country) ?? defaultRegion}
            onChange={({ id }) => selectCountry(id)} />
        </div>
        <div>
          <label htmlFor="onboarding-time-zone" className="block text-sm leading-5 font-medium">Time zone</label>
          <AccountOptionPicker triggerId="onboarding-time-zone" label={`Time zone: ${selectedTimeZone.name}`} listLabel="Time zones"
            selected={selectedTimeZone} options={timeZones} maxMenuHeight={dropdownMaxHeight} onChange={({ id }) => edit({ timeZone: id })} />
        </div>
        <div>
          <label htmlFor="onboarding-currency" className="block text-sm leading-5 font-medium">Default currency</label>
          <AccountOptionPicker triggerId="onboarding-currency" label={`Default currency: ${selectedCurrency.name}`} listLabel="Currencies"
            selected={selectedCurrency} options={currencies} maxMenuHeight={currencyDropdownMaxHeight} onChange={({ id }) => edit({ currency: id })} />
        </div>
      </div>

      <p className="mt-3.5 flex items-start gap-2 text-xs leading-4 text-[#5f5f5f]">
        <svg aria-hidden="true" className="-mt-px size-[18px] shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <circle cx="8" cy="8" r="6.5" />
          <path d="M8 7.5v3.5" />
          <circle cx="8" cy="5" r="0.85" fill="currentColor" stroke="none" />
        </svg>
        You can update these preferences later in your organization settings.
      </p>
      <button type="submit" className={`mt-6 ${primaryActionClass}`}>Create workspace</button>
      <p role="status" className="text-xs leading-5 text-[#5f5f5f] not-empty:mt-2">{status}</p>
    </form>
  );
}
