import { dayTotals, hasActiveDefault, scheduleError, type Schedule } from "../../../../backend/src/modules/onboarding/work-schedule-policy";

export * from "../../../../backend/src/modules/onboarding/work-schedule-policy";

export function scheduleStorageKey(email: string, organization: string) {
  return `hrms.work-schedules.v1:${JSON.stringify([email, organization])}`;
}

function isSavedScheduleValid(row: Schedule) {
  // Previously saved limits were validated against the configured duration only.
  if (!scheduleError(row, false)) return true;
  // Older flexible schedules stored working time before paid breaks. Keep those records editable.
  return row.flexible && !row.dailyPaidHours && row.days.length > 0 && row.days.every((day) => {
    const { paidBreaks } = dayTotals(row, day);
    return !scheduleError({ ...row, days: [day], hours: row.hours + paidBreaks / 60 }, false);
  });
}

export function readLegacySchedules(key: string): Schedule[] | undefined {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return;
    const rows: Schedule[] = JSON.parse(raw);
    if (Array.isArray(rows) && rows.every((row) => row && typeof row.id === "string"
      && typeof row.name === "string" && Array.isArray(row.days) && typeof row.start === "string"
      && typeof row.end === "string" && Number.isFinite(row.hours) && isSavedScheduleValid(row))
      && hasActiveDefault(rows)) return rows;
  } catch {
    // A workspace can still show the starter schedules when browser storage is unavailable.
  }
}
