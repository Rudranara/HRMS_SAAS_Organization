"use client";

import Image from "next/image";
import { AccountOptionPicker } from "./account-option-picker";

type CountryOption = { id: string; name: string; code?: string };

function CountryFlag({ id }: { id: string }) {
  if (id === "other") return <span className="w-5 shrink-0" aria-hidden="true" />;

  return <Image unoptimized src={`/flags/${id.toLowerCase()}.png`} alt="" width={20} height={16} className="h-4 w-5 shrink-0 rounded-[2px] object-contain object-left" />;
}

export function CountryPicker<Option extends CountryOption>({ country, options, onChange, disabled, region = false, triggerId, maxMenuHeight }: {
  country: Option;
  options: readonly Option[];
  onChange: (country: Option) => void;
  disabled?: boolean;
  region?: boolean;
  triggerId?: string;
  maxMenuHeight?: number;
}) {
  return (
    <AccountOptionPicker selected={country} options={options} onChange={onChange} disabled={disabled} inline={!region} triggerId={triggerId}
      maxMenuHeight={maxMenuHeight}
      label={`${region ? "Country or region" : "Country calling code"}: ${country.name} ${country.code ?? ""}`.trim()}
      listLabel={region ? "Countries or regions" : "Country calling codes"}
      triggerContent={<>
        <CountryFlag id={country.id} />
        <span className={region ? "flex-1 truncate" : undefined}>{region ? country.name : country.code || "+"}</span>
        {region && <span className="shrink-0 tabular-nums text-[#5f5f5f]">{country.code}</span>}
      </>}
      optionContent={(option) => <>
        <CountryFlag id={option.id} />
        <span className="flex-1">{option.name}</span>
        <span className="shrink-0 tabular-nums">{option.code}</span>
      </>}
    />
  );
}
