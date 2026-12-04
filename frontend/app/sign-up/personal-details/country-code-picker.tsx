"use client";

import { CountryPicker } from "@/components/country-picker";
import { countryDialingOptions } from "@/components/country-calling-codes";

export { defaultDialingOption } from "@/components/country-calling-codes";

const dialingOptions = [
  ...countryDialingOptions,
  { id: "other", name: "Other country code", code: "" },
];

type DialingOption = (typeof dialingOptions)[number];

export function CountryCodePicker({ country, onChange, disabled }: {
  country: DialingOption;
  onChange: (country: DialingOption) => void;
  disabled: boolean;
}) {
  return <CountryPicker country={country} options={dialingOptions} onChange={onChange} disabled={disabled} />;
}
