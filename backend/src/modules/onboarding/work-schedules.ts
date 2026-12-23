import { z } from "zod";
import { prisma } from "../../database/prisma.js";
import { ApiError } from "../../utils/api-error.js";
import { breakRecordingOptions, hasActiveDefault, scheduleError, weekdays } from "./work-schedule-policy.js";

const identifier = z.string().regex(/^[a-zA-Z0-9-]{1,64}$/);
const day = z.enum(weekdays);
const days = z.array(day).min(1).max(7).refine((values) => new Set(values).size === values.length, "Select each day once.");
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const clockField = z.union([clockTime, z.literal("")]);
const shift = z.strictObject({ start: clockField, end: clockField });
const bool = z.boolean();
const minutes = z.int().min(0).max(1440);
const breakRules = z.strictObject({
  requirement: z.enum(["mandatory", "optional", "conditional"]),
  minimumShiftHours: z.number().optional(),
  frequency: z.enum(["once", "multiple", "recurring"]),
  occurrences: z.number(),
  interval: z.number(),
  split: bool,
  minimumSegmentMinutes: minutes.optional(),
  limitDuration: bool,
  minimum: z.number(),
  maximum: z.number(),
  days: days.optional(),
  recording: z.enum(["employee", "manager", "automatic", "none"]),
  corrections: bool,
  flagMissed: bool,
  flagExtended: bool,
  remindStart: bool,
  remindStartMinutes: minutes.optional(),
  remindEnd: bool,
  remindEndMinutes: minutes.optional(),
  notifyManagers: bool,
});
const scheduleBreak = z.strictObject({
  id: identifier,
  name: z.string().trim().min(1).max(100),
  offset: minutes,
  startTime: clockTime.optional(),
  window: shift.optional(),
  duration: minutes,
  paid: bool,
  timing: z.enum(["flexible", "fixed", "window", "threshold"]).optional(),
  rules: breakRules.optional(),
  required: bool.optional(),
  record: bool.optional(),
});
const schedulesSchema = z.array(z.strictObject({
  id: identifier,
  name: z.string().trim().min(1).max(100),
  days,
  start: clockField,
  end: clockField,
  hours: z.number().min(0).max(24),
  breakMinutes: z.int().nonnegative(),
  description: z.string().trim().max(500).optional(),
  dailyHours: z.partialRecord(day, shift).optional(),
  dailyPaidHours: z.partialRecord(day, z.number().min(0).max(24)).optional(),
  breaks: z.array(scheduleBreak).max(32).optional(),
  flexible: bool.optional(),
  suggested: bool.optional(),
  default: bool.optional(),
})).min(1).max(128);

const requestSchema = z.strictObject({
  organizationId: z.uuid(),
  version: z.int().min(0).max(2147483646),
  schedules: schedulesSchema,
});

export async function loadWorkSchedules(organizationId: string, ownerEmail: string) {
  const row = await prisma.organization.findUnique({
    where: { id: organizationId, ownerEmail },
    select: { workSchedules: true, workScheduleVersion: true },
  });
  if (!row) throw new ApiError("Your workspace changed. Open the schedule list again.", 409);
  return {
    organizationId,
    version: row.workScheduleVersion,
    schedules: row.workSchedules === null ? null : schedulesSchema.parse(row.workSchedules),
  };
}

export async function completeAttendanceSetup(organizationId: string, ownerEmail: string, input: unknown) {
  const request = requestSchema.pick({ organizationId: true, version: true }).parse(input);
  if (request.organizationId !== organizationId) throw new ApiError("Your workspace changed. Reopen attendance setup.", 409);
  const { schedules, version } = await loadWorkSchedules(organizationId, ownerEmail);
  if (request.version !== version) throw new ApiError("Work schedules changed. Reopen attendance setup.", 409);
  if (!schedules || version < 1 || !hasActiveDefault(schedules)) {
    throw new ApiError("Save your work schedules before completing attendance setup.", 422);
  }
  const result = await prisma.organization.updateMany({
    where: { id: organizationId, ownerEmail, setupStatus: "COMPLETE", workScheduleVersion: version },
    data: { attendanceSetupCompleted: true },
  });
  if (!result.count) throw new ApiError("Complete organization setup and reload attendance setup before saving.", 409);
  return { organizationId, attendanceSetupCompleted: true };
}

export async function saveWorkSchedules(organizationId: string, ownerEmail: string, input: unknown) {
  const request = requestSchema.parse(input);
  if (request.organizationId !== organizationId) throw new ApiError("Your workspace changed. Open the schedule list again.", 409);
  const { version } = request;
  const schedules = request.schedules.map((schedule) => ({
    ...schedule,
    breaks: schedule.breaks?.map((item) => {
      if (!item.rules) return item;
      const fixed = !item.timing || item.timing === "fixed";
      const recording = breakRecordingOptions(item.rules, fixed && !schedule.flexible).values;
      const remindStart = item.timing !== "flexible" && item.rules.remindStart;
      return { ...item, rules: {
        ...item.rules, ...recording, remindStart,
        remindStartMinutes: remindStart ? item.rules.remindStartMinutes : undefined,
        remindEndMinutes: recording.remindEnd ? item.rules.remindEndMinutes : undefined,
      } };
    }),
  }));

  if (!hasActiveDefault(schedules)) throw new ApiError("Choose one confirmed schedule as the default.", 422);
  if (new Set(schedules.map(({ id }) => id)).size !== schedules.length) throw new ApiError("Each schedule must have a unique ID.", 422);
  for (const schedule of schedules) {
    const breaks = schedule.breaks ?? [];
    if (new Set(breaks.map(({ id }) => id)).size !== breaks.length) throw new ApiError("Each break in a schedule must have a unique ID.", 422);
    const error = scheduleError(schedule);
    if (error) throw new ApiError(`${schedule.name}. ${error}`, 422);
  }

  const result = await prisma.organization.updateMany({
    where: { id: organizationId, ownerEmail, workScheduleVersion: version },
    data: { workSchedules: schedules, workScheduleVersion: { increment: 1 } },
  });
  if (!result.count) throw new ApiError("The saved work schedules changed. Reload before saving again.", 409);
  return { organizationId, version: version + 1, schedules };
}
