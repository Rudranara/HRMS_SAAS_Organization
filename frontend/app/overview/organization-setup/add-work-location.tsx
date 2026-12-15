"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode, type SelectHTMLAttributes } from "react";
import { AccountOptionPicker } from "@/components/account-option-picker";
import { focusClass } from "@/components/account-ui";
import { regions, timeZones } from "../../regional-options";
import { useOverviewProfile } from "../overview-profile";
import { WorkspaceIcon } from "../workspace-icon";
import { countries } from "./countries";

const india = "IN";
const locationTypes = [
  "Branch office", "Call centre", "Construction site", "Co-working space", "Distribution centre",
  "Educational facility", "Factory", "Head office", "Warehouse", "Other",
].map((name) => ({ id: name, name }));

const indianStates = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh",
  "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry",
  "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand",
  "West Bengal",
].map((name) => ({ id: name, name }));

function utcOffsetMinutes({ name }: { name: string }) {
  const [hours, minutes] = name.slice(4, 10).split(":");
  return Number(hours) * 60 + (hours.startsWith("-") ? -1 : 1) * Number(minutes);
}

const workLocationTimeZones = [
  ...timeZones,
  { id: "Asia/Karachi", name: "(UTC+05:00) Karachi" },
  { id: "Asia/Tashkent", name: "(UTC+05:00) Tashkent" },
  { id: "Asia/Colombo", name: "(UTC+05:30) Colombo" },
  { id: "Asia/Thimphu", name: "(UTC+06:00) Thimphu" },
].sort((first, second) => utcOffsetMinutes(first) - utcOffsetMinutes(second) || first.name.localeCompare(second.name, "en"));

export type WorkLocation = {
  name: string;
  branch: string;
  details?: {
    type: string;
    country: string;
    addressLine1: string;
    addressLine2: string;
    city: string;
    state: string;
    postalCode: string;
    timeZone: string;
  };
};

const cardClass = "rounded-lg border border-[#ededed] bg-white p-3";
const fieldClass = `block h-[34px] w-full min-w-0 rounded-lg border border-[#a3a3a3] bg-white px-3 text-[13px] leading-5 placeholder:text-[#737373] ${focusClass}`;
const buttonClass = `min-h-8 cursor-pointer rounded-md border px-3 text-[13px] leading-5 font-medium ${focusClass}`;

function LocationField({ name, label, optional, children }: { name: string; label: string; optional?: boolean; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5 text-[13px] leading-5">
      <div className="flex items-baseline justify-between gap-1">
        <label htmlFor={`work-location-${name}`}>{label}</label>
        {optional && <span className="text-xs text-[#737373]">Optional</span>}
      </div>
      {children}
    </div>
  );
}

function LocationSelect(props: SelectHTMLAttributes<HTMLSelectElement> & { name: string }) {
  return (
    <span className="relative block">
      <select {...props} id={`work-location-${props.name}`} className={`${fieldClass} appearance-none pr-8`} />
      <WorkspaceIcon name="chevron" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-[#656565]" />
    </span>
  );
}

export function AddWorkLocation({ locations, branches, onSave, onClose }: {
  locations: WorkLocation[];
  branches: string[];
  onSave: (location: WorkLocation) => void;
  onClose: () => void;
}) {
  const { organization } = useOverviewProfile();
  const initialRegion = countries.find(({ id }) => id === organization.country?.toUpperCase()) ?? { id: india, name: "India" };
  const initialTimeZone = workLocationTimeZones.find(({ id }) => id === organization.timeZone)?.id
    ?? regions.find(({ value }) => value === initialRegion.id.toLowerCase())?.timeZone
    ?? timeZones[0].id;
  const [country, setCountry] = useState(initialRegion);
  const [selectedState, setSelectedState] = useState<(typeof indianStates)[number] | null>(null);
  const [timeZone, setTimeZone] = useState(initialTimeZone);
  const [locationType, setLocationType] = useState<(typeof locationTypes)[number] | null>(null);
  const [typeError, setTypeError] = useState(false);
  const [stateError, setStateError] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const isIndia = country.id === india;
  const selectedTimeZone = workLocationTimeZones.find(({ id }) => id === timeZone);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function selectCountry(nextCountry: (typeof countries)[number]) {
    if (nextCountry.id === country.id) return;
    setCountry(nextCountry);
    setSelectedState(null);
    setStateError(false);
    const region = regions.find(({ value }) => value === nextCountry.id.toLowerCase());
    if (region) setTimeZone(region.timeZone);
  }

  function saveLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const read = (field: string) => String(data.get(field) ?? "").trim();
    const name = read("name");
    if (locations.some((location) => location.name.toLowerCase() === name.toLowerCase())) {
      setError("That location name is already in use.");
      return;
    }
    if (!locationType) {
      setTypeError(true);
      event.currentTarget.querySelector<HTMLButtonElement>("#work-location-type")?.focus();
      return;
    }
    const state = isIndia ? selectedState?.id ?? "" : read("state");
    if (isIndia && !state) {
      setStateError(true);
      event.currentTarget.querySelector<HTMLButtonElement>("#work-location-state")?.focus();
      return;
    }

    onSave({
      name,
      branch: read("branch"),
      details: {
        type: locationType.id,
        country: country.id,
        addressLine1: read("addressLine1"),
        addressLine2: read("addressLine2"),
        city: read("city"),
        state,
        postalCode: read("postalCode"),
        timeZone,
      },
    });
    dialog.current?.close();
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="add-work-location-title"
      className="fixed inset-0 m-auto h-[calc(100dvh_-_2rem)] max-h-[56.25rem] w-[calc(100%_-_2rem)] max-w-[30rem] overflow-hidden rounded-xl bg-[#f5f5f5] text-[#2e2e2e] shadow-xl backdrop:bg-black/40"
    >
      <form onSubmit={saveLocation} className="flex h-full min-h-0 flex-col">
        <header className="flex min-h-[53px] shrink-0 items-center justify-between gap-3 border-b border-[#ededed] bg-white px-4">
          <h2 id="add-work-location-title" className="text-base leading-6 font-semibold">Add work location</h2>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}
            className={`grid size-7 cursor-pointer place-items-center rounded-md text-[#656565] hover:bg-[#f5f5f5] ${focusClass}`}
          >
            <WorkspaceIcon name="close" />
          </button>
        </header>

        <div data-option-picker-boundary className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
          <section className={cardClass} aria-labelledby="work-location-details">
            <h3 id="work-location-details" className="mb-3 text-sm leading-5 font-medium">Location details</h3>
            <div className="space-y-3">
              <LocationField name="name" label="Location name">
                <input id="work-location-name" name="name" required pattern={String.raw`.*\S.*`} maxLength={120}
                  className={fieldClass} aria-invalid={error ? true : undefined} aria-describedby={error ? "work-location-error" : undefined}
                  onChange={() => setError("")}
                />
              </LocationField>
              {error && <p id="work-location-error" role="alert" className="text-[13px] text-[#9e2a29]">{error}</p>}
              <LocationField name="type" label="Location type">
                <AccountOptionPicker
                  compact
                  triggerId="work-location-type"
                  label={`Location type: ${locationType?.name ?? "Select location type"}`}
                  listLabel="Location types"
                  selected={locationType}
                  options={locationTypes}
                  maxMenuHeight={246}
                  triggerContent={<span className={`flex-1 truncate ${locationType ? "" : "text-[#737373]"}`}>{locationType?.name ?? "Select location type"}</span>}
                  onChange={(option) => {
                    setLocationType(option);
                    setTypeError(false);
                  }}
                />
                {typeError && <p role="alert" className="text-[13px] text-[#9e2a29]">Select a location type.</p>}
              </LocationField>
              {branches.length > 0 && (
                <LocationField name="branch" label="Branch" optional>
                  <LocationSelect name="branch" defaultValue="">
                    <option value="">Choose a branch</option>
                    {branches.map((branch) => <option key={branch}>{branch}</option>)}
                  </LocationSelect>
                </LocationField>
              )}
            </div>
          </section>

          <section className={cardClass} aria-labelledby="work-location-address">
            <h3 id="work-location-address" className="mb-3 text-sm leading-5 font-medium">Address</h3>
            <div className="space-y-3">
              <LocationField name="country" label="Country / Region">
                <AccountOptionPicker
                  compact
                  triggerId="work-location-country"
                  label={`Country / Region: ${country.name}`}
                  listLabel="Countries and regions"
                  searchPlaceholder="Search countries"
                  selected={country}
                  options={countries}
                  maxMenuHeight={280}
                  onChange={selectCountry}
                />
              </LocationField>
              <LocationField name="addressLine1" label="Address line 1">
                <input id="work-location-addressLine1" name="addressLine1" autoComplete="address-line1" required pattern={String.raw`.*\S.*`} maxLength={160} className={fieldClass} />
              </LocationField>
              <LocationField name="addressLine2" label="Address line 2" optional>
                <input id="work-location-addressLine2" name="addressLine2" autoComplete="address-line2" maxLength={160} className={fieldClass} />
              </LocationField>
              <div className="grid grid-cols-2 gap-2.5">
                <LocationField name="city" label="City">
                  <input id="work-location-city" name="city" autoComplete="address-level2" required pattern={String.raw`.*\S.*`} maxLength={120} className={fieldClass} />
                </LocationField>
                <LocationField name="state" label="State">
                  {isIndia ? (
                    <>
                      <AccountOptionPicker
                        compact
                        placement="below"
                        triggerId="work-location-state"
                        label={`State: ${selectedState?.name ?? "Select a state"}`}
                        listLabel="States and union territories"
                        searchPlaceholder="Search states"
                        selected={selectedState}
                        options={indianStates}
                        maxMenuHeight={216}
                        triggerContent={<span className={`flex-1 truncate ${selectedState ? "" : "text-[#737373]"}`}>{selectedState?.name ?? "Select a state"}</span>}
                        onChange={(state) => {
                          setSelectedState(state);
                          setStateError(false);
                        }}
                      />
                      {stateError && <p role="alert" className="text-[13px] text-[#9e2a29]">Select a state.</p>}
                    </>
                  ) : (
                    <input key={country.id} id="work-location-state" name="state" autoComplete="address-level1" maxLength={120} className={fieldClass} />
                  )}
                </LocationField>
              </div>
              <LocationField name="postalCode" label={isIndia ? "PIN code" : "Postal code"}>
                <input key={country.id} id="work-location-postalCode" name="postalCode" autoComplete="postal-code" required={isIndia} maxLength={isIndia ? 6 : 20}
                  inputMode={isIndia ? "numeric" : "text"} pattern={isIndia ? "[1-9][0-9]{5}" : undefined}
                  className={fieldClass}
                />
              </LocationField>
            </div>
          </section>

          <section className={cardClass} aria-labelledby="work-location-regional">
            <h3 id="work-location-regional" className="mb-3 text-sm leading-5 font-medium">Regional settings</h3>
            <LocationField name="timeZone" label="Time zone">
              <AccountOptionPicker
                compact
                placement="above"
                triggerId="work-location-timeZone"
                label={`Time zone: ${selectedTimeZone?.name ?? timeZone}`}
                listLabel="Time zones"
                searchPlaceholder="Search time zones"
                selected={selectedTimeZone ?? null}
                options={workLocationTimeZones}
                maxMenuHeight={280}
                onChange={({ id }) => setTimeZone(id)}
              />
            </LocationField>
          </section>
        </div>

        <footer className="flex shrink-0 justify-end gap-2 border-t border-[#ededed] bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button type="button" className={`${buttonClass} border-[#dfdfdf] bg-[#f5f5f5] hover:bg-[#ededed]`} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className={`${buttonClass} border-[#2e2e2e] bg-[#2e2e2e] text-white hover:bg-[#454545]`}>Save</button>
        </footer>
      </form>
    </dialog>
  );
}
