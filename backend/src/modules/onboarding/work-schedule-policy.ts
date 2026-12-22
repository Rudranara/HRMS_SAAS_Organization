export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type Shift = { start: string; end: string };
export type BreakRules = {
  requirement: "mandatory" | "optional" | "conditional";
  minimumShiftHours?: number;
  frequency: "once" | "multiple" | "recurring";
  occurrences: number;
  interval: number;
  split: boolean;
  minimumSegmentMinutes?: number;
  limitDuration: boolean;
  minimum: number;
  maximum: number;
  days?: string[];
  recording: "employee" | "manager" | "automatic" | "none";
  corrections: boolean;
  flagMissed: boolean;
  flagExtended: boolean;
  remindStart: boolean;
  remindStartMinutes?: number;
  remindEnd: boolean;
  remindEndMinutes?: number;
  notifyManagers: boolean;
};

export type ScheduleBreak = {
  id: string;
  name: string;
  offset: number;
  startTime?: string;
  window?: Shift;
  duration: number;
  paid: boolean;
  timing?: "flexible" | "fixed" | "window" | "threshold";
  rules?: BreakRules;
  required?: boolean;
  record?: boolean;
};

export function breakRules(item: ScheduleBreak): BreakRules {
  return item.rules ?? {
    requirement: item.required === false ? "optional" : "mandatory", frequency: "once", occurrences: 2,
    interval: 120, split: false, limitDuration: false, minimum: item.duration, maximum: item.duration,
    recording: "employee", corrections: true, flagMissed: item.required !== false,
    flagExtended: false, remindStart: false, remindEnd: false, notifyManagers: false,
  };
}

export function breakRecordingOptions(rules: BreakRules, scheduledStart: boolean) {
  const usesBreakRecords = rules.recording === "employee" || rules.recording === "manager";
  const canFlagMissed = usesBreakRecords && rules.requirement !== "optional";
  const flagMissed = canFlagMissed && rules.flagMissed;
  const flagExtended = usesBreakRecords && rules.flagExtended;
  const canRemindEnd = usesBreakRecords || scheduledStart;
  const canNotifyManagers = flagMissed || flagExtended;
  return {
    usesBreakRecords, canFlagMissed, canRemindEnd, canNotifyManagers,
    values: {
      corrections: rules.recording === "automatic" || (usesBreakRecords && rules.corrections),
      flagMissed, flagExtended,
      remindEnd: canRemindEnd && rules.remindEnd,
      notifyManagers: canNotifyManagers && rules.notifyManagers,
    },
  };
}

export function permittedBreakDuration(duration: number, rules: BreakRules) {
  return rules.limitDuration ? rules.maximum : duration;
}

export type Schedule = {
  id: string;
  name: string;
  days: string[];
  start: string;
  end: string;
  hours: number;
  breakMinutes: number;
  description?: string;
  dailyHours?: Partial<Record<string, Shift>>;
  dailyPaidHours?: Partial<Record<string, number>>;
  breaks?: ScheduleBreak[];
  flexible?: boolean;
  suggested?: boolean;
  default?: boolean;
};

const standardHours = { days: weekdays.slice(0, 5), start: "09:00", end: "18:00", hours: 8, breakMinutes: 60 };
const standard = { ...standardHours, id: "standard", name: "Standard office schedule", default: true };
const sixDay = { ...standardHours, id: "six-day", name: "Six-day workweek", days: weekdays.slice(0, 6), suggested: true };
const flexible = { ...standardHours, id: "flexible", name: "Flexible work schedule", flexible: true, suggested: true };

const industrySchedules: Record<string, Schedule> = {
  Manufacturing: { ...sixDay, id: "production", name: "Production shift", start: "07:00", end: "16:00" },
  "Retail & Wholesale": { ...sixDay, id: "retail", name: "Retail weekend schedule", days: weekdays.slice(5), start: "10:00", end: "19:00" },
  Healthcare: { ...sixDay, id: "clinic", name: "Clinic day shift", start: "08:00", end: "17:00" },
};

export function initialSchedules(industry: string | null): Schedule[] {
  const suggested = industry && Object.hasOwn(industrySchedules, industry) ? industrySchedules[industry] : undefined;
  return [standard, sixDay, suggested ?? flexible];
}

function validTime(time: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

export function minutes(time: string) {
  const [hour = Number.NaN, minute = Number.NaN] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export function formatTime(time: string) {
  if (!validTime(time)) return "—";
  const [hour, minute] = time.split(":");
  return `${Number(hour) % 12 || 12}:${minute} ${Number(hour) < 12 ? "AM" : "PM"}`;
}

export function formatDuration(value: number) {
  const total = Number.isFinite(value) ? Math.max(0, value) : 0;
  const hours = Math.floor(total / 60);
  const remainder = total % 60;
  if (!hours) return `${remainder} min`;
  return `${hours} ${hours === 1 ? "hr" : "hrs"}${remainder ? ` ${remainder} min` : ""}`;
}

export function scheduleBreaks(row: Schedule): ScheduleBreak[] {
  return row.breaks ?? (row.breakMinutes ? [{ id: "legacy", name: "Break", offset: 0, duration: row.breakMinutes, paid: false }] : []);
}

export function shiftForDay(row: Schedule, day: string): Shift {
  return row.dailyHours?.[day] ?? row;
}

export function paidHoursForDay(row: Schedule, day: string) {
  return row.dailyPaidHours?.[day] ?? row.hours;
}

export function hasWorkingHours(row: Schedule, day: string) {
  if (row.flexible) {
    const hours = paidHoursForDay(row, day);
    return Number.isFinite(hours) && Math.round(hours * 60) > 0 && hours <= 24;
  }
  const { start, end } = shiftForDay(row, day);
  return validTime(start) && validTime(end) && minutes(end) > minutes(start);
}

function breakAppliesOnDay(item: ScheduleBreak, day: string) {
  return item.rules?.days?.includes(day) ?? true;
}

function breaksOnDay(row: Schedule, day: string) {
  return scheduleBreaks(row).filter((item) => breakAppliesOnDay(item, day));
}

function breakDuration(item: ScheduleBreak, recurringCount = 0) {
  const rules = breakRules(item);
  return item.duration * (rules.frequency === "recurring" ? recurringCount : rules.frequency === "multiple" ? rules.occurrences : 1);
}

function fixedBreakOffset(row: Schedule, day: string, item: ScheduleBreak) {
  return item.startTime !== undefined && !row.flexible
    ? minutes(item.startTime) - minutes(shiftForDay(row, day).start)
    : item.offset;
}

function breakStartReminderOffset(row: Schedule, day: string, item: ScheduleBreak) {
  if (item.timing === "threshold") return item.offset;
  if (item.timing === "window" && item.window) return minutes(item.window.start) - minutes(shiftForDay(row, day).start);
  return fixedBreakOffset(row, day, item);
}

function recurringBreakCounts(row: Schedule, day: string, breaks: ScheduleBreak[], shift: number, paid: number, unpaid: number) {
  const counts = new Map<string, number>();
  if (!Number.isFinite(shift)) return counts;
  const shiftStart = minutes(shiftForDay(row, day).start);
  const recurring = breaks.flatMap((item) => {
    const { frequency, interval } = breakRules(item);
    if (frequency !== "recurring" || item.timing === "fixed"
      || !Number.isInteger(interval) || interval <= 0 || !Number.isInteger(item.duration) || item.duration <= 0) return [];
    const window = item.timing === "window" ? item.window : undefined;
    if (item.timing === "window" && (!window || row.flexible)) return [];
    return [{
      item, interval,
      nextWork: item.timing === "threshold" ? Math.max(interval, item.offset) : interval,
      opens: window ? minutes(window.start) - shiftStart : 0,
      closes: window ? minutes(window.end) - shiftStart : Infinity,
    }];
  });
  if (!recurring.length) return counts;

  const fixed = breaks.flatMap((item) => {
    if (item.timing && item.timing !== "fixed") return [];
    const { frequency, occurrences, interval } = breakRules(item);
    const count = frequency === "multiple" ? occurrences : 1;
    const start = fixedBreakOffset(row, day, item);
    if (!Number.isInteger(count) || count < 1 || count > 1439 || !Number.isFinite(start) || start < 0) return [];
    return Array.from({ length: count }, (_, index) => {
      const offset = start + (frequency === "multiple" ? index * interval : 0);
      return { start: offset, end: offset + item.duration };
    });
  }).sort((a, b) => a.start - b.start);

  // Reserve the other breaks first. Advance the work clock only through time spent working.
  let available = shift - paid - (row.flexible ? 0 : unpaid);
  let availableUnpaid = row.flexible ? 1440 - shift - unpaid : 0;
  let elapsed = 0;
  let worked = 0;
  let fixedIndex = 0;
  for (;;) {
    let next: (typeof recurring)[number] | undefined;
    let wait = Infinity;
    for (const candidate of recurring) {
      const delay = Math.max(0, candidate.nextWork - worked, candidate.opens - elapsed);
      const unpaidFlexible = row.flexible && !candidate.item.paid;
      if (delay < wait && delay + (unpaidFlexible ? 0 : candidate.item.duration) <= available
        && (!unpaidFlexible || candidate.item.duration <= availableUnpaid)
        && elapsed + delay + candidate.item.duration <= candidate.closes) {
        next = candidate;
        wait = delay;
      }
    }
    if (!next) break;

    const interruption = fixed[fixedIndex];
    if (interruption && interruption.start < elapsed + wait + next.item.duration) {
      const workBeforeBreak = Math.max(0, interruption.start - elapsed);
      available -= workBeforeBreak;
      worked += workBeforeBreak;
      elapsed = Math.max(elapsed, interruption.end);
      fixedIndex++;
      continue;
    }

    const unpaidFlexible = row.flexible && !next.item.paid;
    available -= wait + (unpaidFlexible ? 0 : next.item.duration);
    if (unpaidFlexible) availableUnpaid -= next.item.duration;
    worked += wait;
    elapsed += wait + next.item.duration;
    counts.set(next.item.id, (counts.get(next.item.id) ?? 0) + 1);
    next.nextWork = worked + next.interval;
  }
  return counts;
}

export function dayTotals(row: Schedule, day: string) {
  const breaks = breaksOnDay(row, day);
  let paidBreaks = breaks.reduce((total, item) => total + (item.paid ? breakDuration(item) : 0), 0);
  let unpaidBreaks = breaks.reduce((total, item) => total + (item.paid ? 0 : breakDuration(item)), 0);
  const { start, end } = shiftForDay(row, day);
  const baseShift = row.flexible ? Math.round(paidHoursForDay(row, day) * 60) : minutes(end) - minutes(start);
  const recurringCounts = recurringBreakCounts(row, day, breaks, baseShift, paidBreaks, unpaidBreaks);
  for (const item of breaks) {
    const count = recurringCounts.get(item.id);
    if (count === undefined) continue;
    if (item.paid) paidBreaks += breakDuration(item, count);
    else unpaidBreaks += breakDuration(item, count);
  }
  const shift = baseShift + (row.flexible ? unpaidBreaks : 0);
  const totalBreaks = paidBreaks + unpaidBreaks;
  return { shift, paidBreaks, unpaidBreaks, totalBreaks, working: shift - totalBreaks, paid: shift - unpaidBreaks, recurringCounts };
}

export function breakRequiredOnDay(row: Schedule, item: ScheduleBreak, day: string) {
  if (!row.days.includes(day) || !breakAppliesOnDay(item, day)) return false;
  const rules = breakRules(item);
  if (rules.requirement !== "conditional") return rules.requirement === "mandatory";
  const minimum = rules.minimumShiftHours ?? 0;
  return Number.isFinite(minimum) && minimum > 0 && hasWorkingHours(row, day) && dayTotals(row, day).shift / 60 >= minimum;
}

export function breakError(row: Schedule, checkMaximums = true) {
  const breaks = scheduleBreaks(row);
  if (!breaks.length) return;
  for (const item of breaks) {
    const rules = breakRules(item);
    if (!item.name?.trim() || !Number.isInteger(item.duration) || item.duration <= 0) {
      return "Enter a name and a positive duration for each break.";
    }
    if (rules.days !== undefined && (!rules.days.length || rules.days.some((day) => !weekdays.includes(day)))) {
      return "Select at least one applicable working day for the break.";
    }
    const minimumShift = rules.minimumShiftHours ?? 0;
    if (rules.requirement === "conditional" && (!Number.isFinite(minimumShift) || minimumShift <= 0)) {
      return "Enter a minimum shift duration greater than zero for conditional breaks.";
    }
    if (rules.limitDuration) {
      if (!Number.isInteger(rules.minimum) || !Number.isInteger(rules.maximum)
        || rules.minimum <= 0 || rules.maximum <= 0 || rules.maximum > 1439) {
        return "Enter positive whole minutes for both duration limits.";
      }
      if (rules.minimum > item.duration || rules.maximum < item.duration) {
        return "The break duration must be between its minimum and maximum limits.";
      }
    }
    // Previously saved split breaks did not have a minimum segment duration.
    const segment = rules.minimumSegmentMinutes;
    if (rules.split && segment !== undefined) {
      if (!Number.isInteger(segment) || segment <= 0) return "Enter a minimum interval greater than zero.";
      const permittedDuration = permittedBreakDuration(item.duration, rules);
      if (segment * 2 > permittedDuration) return "At least two minimum-length segments must fit within the permitted break duration.";
    }
    if (rules.frequency === "multiple") {
      if (!Number.isInteger(rules.occurrences) || rules.occurrences < 2 || rules.occurrences > 1439) {
        return "Breaks per shift must be a whole number from 2 to 1439.";
      }
      if (item.timing !== "flexible" && (!Number.isInteger(rules.interval) || rules.interval <= 0)) {
        return "Enter a positive repeat interval for timed breaks.";
      }
    }
    if (rules.frequency === "recurring") {
      if (!item.timing || item.timing === "fixed") return "Fixed timing supports one break per shift.";
      if (!Number.isInteger(rules.interval) || rules.interval <= 0) return "Enter a repeat interval greater than zero.";
    }
    if (item.timing === "threshold" && (!Number.isInteger(item.offset) || item.offset <= 0)) {
      return "Enter a work threshold greater than zero.";
    }
    if (item.timing === "window") {
      if (row.flexible) return "Time-window breaks need a schedule with fixed shift times.";
      const timeWindow = item.window;
      if (!timeWindow || !validTime(timeWindow.start) || !validTime(timeWindow.end) || minutes(timeWindow.end) <= minutes(timeWindow.start)) {
        return "The time window must end after it starts.";
      }
    }
    // Older saved reminders can have a checkbox without a lead time.
    const startLead = rules.remindStartMinutes;
    if (rules.remindStart && startLead !== undefined) {
      if (!Number.isInteger(startLead) || startLead <= 0) return "Enter a start reminder lead time greater than zero.";
      if (row.days.some((day) => breakAppliesOnDay(item, day) && startLead > breakStartReminderOffset(row, day, item))) {
        return "The start reminder cannot fall before the shift starts on any applicable day.";
      }
    }
    const endLead = rules.remindEndMinutes;
    if (rules.remindEnd && endLead !== undefined) {
      if (!Number.isInteger(endLead) || endLead <= 0) return "Enter an end reminder lead time greater than zero.";
      if (endLead >= item.duration) return "The end reminder lead time must be less than the break duration.";
    }
  }

  const error = breakTimingError(row, breaks);
  if (error || !checkMaximums || !breaks.some((item) => item.rules?.limitDuration && item.rules.maximum > item.duration)) return error;

  const maximumBreaks = breaks.map((item) => item.rules?.limitDuration ? { ...item, duration: item.rules.maximum } : item);
  const maximumError = breakTimingError({ ...row, breaks: maximumBreaks }, maximumBreaks);
  if (maximumError) return `The maximum break durations must fit the shift and timing rules. ${maximumError}`;
}

function breakTimingError(row: Schedule, breaks: ScheduleBreak[]) {
  for (const item of breaks) {
    if (item.timing !== "window" || !item.window) continue;
    const rules = breakRules(item);
    const span = rules.frequency === "multiple" ? (rules.occurrences - 1) * rules.interval + item.duration : item.duration;
    if (span > minutes(item.window.end) - minutes(item.window.start)) return "The full break duration must fit within the time window, including any repeats.";
    if (rules.frequency === "multiple" && rules.interval < item.duration) return "The repeat interval must be at least as long as the break.";
  }

  for (const day of row.days) {
    const { shift, totalBreaks, working, recurringCounts } = dayTotals(row, day);
    const timed: { start: number; end: number }[] = [];
    for (const item of breaksOnDay(row, day)) {
      const rules = breakRules(item);
      if (rules.frequency === "recurring" && !recurringCounts.has(item.id)) {
        return "A recurring break must fit after its work interval on every applicable day.";
      }
      if (item.timing === "flexible") continue;
      if (item.timing === "window" && item.window) {
        const { start, end } = shiftForDay(row, day);
        if (minutes(item.window.start) < minutes(start) || minutes(item.window.end) > minutes(end)) {
          return "The time window must fall within the shift on every applicable day.";
        }
        continue;
      }
      if (rules.frequency === "recurring") continue;
      const offset = item.timing === "threshold" ? item.offset : fixedBreakOffset(row, day, item);
      const count = rules.frequency === "multiple" ? rules.occurrences : 1;
      const interval = rules.frequency === "multiple" ? rules.interval : 0;
      const lastStart = offset + (count - 1) * interval;
      if (item.timing === "threshold") {
        if (lastStart > working) return "The work threshold and break duration must fit within the shift on every applicable day.";
        continue;
      }
      if (!Number.isInteger(offset) || offset < 0 || lastStart + item.duration > shift) {
        return "Each break must fit within the working hours for every applicable day.";
      }
      for (let index = 0; index < count; index++) {
        const start = offset + index * interval;
        timed.push({ start, end: start + item.duration });
      }
    }
    if (!Number.isFinite(shift) || totalBreaks >= shift) return "Each break must fit within the working hours for every applicable day.";
    if (shift > 1440) return "Working hours and breaks must fit within one day.";
    timed.sort((a, b) => a.start - b.start);
    if (timed.some((item, index) => (timed[index - 1]?.end ?? 0) > item.start)) return "Breaks cannot overlap.";
  }
}

export function scheduleError(row: Schedule, checkMaximums = true) {
  if (!row.name.trim() || !row.days.length || row.days.some((day) => !weekdays.includes(day))) {
    return "Enter a schedule name and select at least one working day.";
  }
  if (row.days.some((day) => !hasWorkingHours(row, day))) {
    return row.flexible ? "Enter required paid hours greater than zero and no more than 24 hours for each working day."
      : "End time must be after start time on each working day.";
  }
  const problem = breakError(row, checkMaximums);
  if (problem) return problem;
  if (row.days.some((day) => {
    const { shift, working } = dayTotals(row, day);
    return !Number.isFinite(shift) || shift > 1440 || working <= 0;
  })) {
    return "Working hours and breaks must fit within one day, with time left for work.";
  }
}

export function hasActiveDefault(rows: Schedule[]) {
  const defaults = rows.filter((row) => row.default);
  return defaults.length === 1 && !defaults[0]?.suggested;
}
