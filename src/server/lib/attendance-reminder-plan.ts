import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";
import type { AttendanceReminderStage } from "@/server/lib/attendance-eligibility";

/**
 * Perhitungan murni tahap, proyeksi, dan rebuild reminder absensi (D-07).
 * Dipisahkan dari akses DB agar dapat diuji dengan fake clock tanpa server.
 */

export const ATTENDANCE_REMINDER_HORIZON_DAYS = 7;

const MINUTE_MS = 60 * 1000;
export const REMINDER_IN_BEFORE_OFFSET_MS = 15 * MINUTE_MS;
export const REMINDER_FOLLOWUP_OFFSET_MS = 30 * MINUTE_MS;
export const REMINDER_OUT_OFFSET_MS = 5 * MINUTE_MS;
export const REMINDER_EXPIRY_AFTER_DUE_MS = 10 * MINUTE_MS;

const TERMINAL_REMINDER_STATES: ReadonlySet<string> = new Set([
  "emitted",
  "suppressed",
  "expired",
]);

export function isTerminalReminderState(state: string): boolean {
  return TERMINAL_REMINDER_STATES.has(state);
}

export interface ReminderStagePlan {
  stage: AttendanceReminderStage;
  side: "in" | "out";
  dueAt: Date;
  expiresAt: Date;
}

export interface PlannedReminderJob {
  userId: string;
  workDate: string;
  stage: AttendanceReminderStage;
  dueAt: Date;
  expiresAt: Date;
}

/**
 * Empat tahap reminder dari jadwal efektif (D-07):
 * - `in_before`:  due = startsAt − 15m, expiry = startsAt
 * - `in_followup`: due = startsAt + 30m, expiry = due + 10m
 * - `out_after`:  due = endsAt + 5m, expiry = due + 10m
 * - `out_followup`: due = endsAt + 30m, expiry = due + 10m
 * `endsAt` mengikuti `endDayOffset` sehingga shift lintas tengah malam benar.
 */
export function computeReminderStagePlans(
  schedule: ResolvedAttendanceSchedule,
): ReminderStagePlan[] {
  if (schedule.state !== "scheduled" || !schedule.startsAt || !schedule.endsAt) {
    return [];
  }
  const intervals = schedule.currentRequiredIntervals ?? schedule.requiredIntervals;
  const partial = (schedule.currentLeave ?? schedule.leave) === "partial";
  const first = intervals?.[0];
  const last = intervals?.at(-1);
  if (partial && (!first || !last)) return [];
  const startsAt = (partial && first ? first.start : schedule.startsAt).getTime();
  const endsAt = (partial && last ? last.end : schedule.endsAt).getTime();

  const inBeforeDue = startsAt - REMINDER_IN_BEFORE_OFFSET_MS;
  const inFollowupDue = startsAt + REMINDER_FOLLOWUP_OFFSET_MS;
  const outAfterDue = endsAt + REMINDER_OUT_OFFSET_MS;
  const outFollowupDue = endsAt + REMINDER_FOLLOWUP_OFFSET_MS;

  const plans: ReminderStagePlan[] = [
    {
      stage: "in_before",
      side: "in",
      dueAt: new Date(inBeforeDue),
      expiresAt: new Date(startsAt),
    },
    {
      stage: "in_followup",
      side: "in",
      dueAt: new Date(inFollowupDue),
      expiresAt: new Date(inFollowupDue + REMINDER_EXPIRY_AFTER_DUE_MS),
    },
    {
      stage: "out_after",
      side: "out",
      dueAt: new Date(outAfterDue),
      expiresAt: new Date(outAfterDue + REMINDER_EXPIRY_AFTER_DUE_MS),
    },
    {
      stage: "out_followup",
      side: "out",
      dueAt: new Date(outFollowupDue),
      expiresAt: new Date(outFollowupDue + REMINDER_EXPIRY_AFTER_DUE_MS),
    },
  ];
  return plans.flatMap((plan) => {
    const windowEnd = plan.side === "in"
      ? schedule.clockInWindowEnd?.getTime()
      : schedule.clockOutWindowEnd
        ? schedule.clockOutWindowEnd.getTime() + 1
        : undefined;
    const expiry = Math.min(plan.expiresAt.getTime(), windowEnd ?? Infinity);
    return plan.dueAt.getTime() < expiry
      ? [{ ...plan, expiresAt: new Date(expiry) }]
      : [];
  });
}

function parseScheduleMapKey(
  key: string,
): { userId: string; workDate: string } | null {
  const idx = key.indexOf(":");
  if (idx <= 0) return null;
  return { userId: key.slice(0, idx), workDate: key.slice(idx + 1) };
}

/**
 * Rencana job dari hasil resolver batch. Hanya tanggal berstatus `scheduled`
 * yang menghasilkan job (working override tetap dianggap `scheduled`).
 */
export function planReminderJobsFromSchedules(
  schedules: ReadonlyMap<string, ResolvedAttendanceSchedule>,
): PlannedReminderJob[] {
  const planned: PlannedReminderJob[] = [];
  for (const [key, schedule] of schedules) {
    const identity = parseScheduleMapKey(key);
    if (!identity) continue;
    for (const stagePlan of computeReminderStagePlans(schedule)) {
      planned.push({
        userId: identity.userId,
        workDate: identity.workDate,
        stage: stagePlan.stage,
        dueAt: stagePlan.dueAt,
        expiresAt: stagePlan.expiresAt,
      });
    }
  }
  return planned;
}

/**
 * Alasan suppress yang berasal dari rencana kalender (rebuild), bukan hasil
 * evaluasi eligibility. Job `suppressed` dengan alasan ini boleh dipulihkan
 * bila tanggal kembali dijadwalkan sebelum expiry. Hasil evaluasi terminal
 * (alasan lain, emitted, expired) tidak dibuka kembali.
 */
export const CALENDAR_REBUILD_SUPPRESSION_REASON =
  "NONWORK_OR_HOLIDAY_OR_REBUILD";

export interface ExistingReminderJob {
  id: string;
  userId: string;
  workDate: string;
  stage: string;
  state: string;
  dueAt: Date;
  expiresAt: Date;
  lastReason?: string | null;
}

export type ReminderRebuildAction =
  | { type: "insert"; planned: PlannedReminderJob }
  | { type: "update"; id: string; planned: PlannedReminderJob }
  | { type: "reactivate"; id: string; planned: PlannedReminderJob }
  | { type: "suppress"; id: string; reason: string }
  | { type: "keep"; id: string };

function reminderJobKey(
  userId: string,
  workDate: string,
  stage: string,
): string {
  return `${userId}:${workDate}:${stage}`;
}

/**
 * Rencana rebuild:
 * - job terminal hasil evaluasi (emitted/expired/suppressed non-kalender) dan
 *   `leased` dipertahankan;
 * - job `suppressed` yang hanya dinonaktifkan rencana kalender sebelum evaluasi
 *   dipulihkan ke `pending` bila tanggal kembali dijadwalkan dan belum expiry;
 * - job `pending` yang masih dijadwalkan diperbarui bila due/expiry berubah;
 * - job `pending` yang tidak lagi dijadwalkan ditandai suppressed kalender.
 */
export function planReminderRebuildActions(
  existing: readonly ExistingReminderJob[],
  planned: readonly PlannedReminderJob[],
  now: Date = new Date(),
): ReminderRebuildAction[] {
  const existingByKey = new Map(
    existing.map((job) => [
      reminderJobKey(job.userId, job.workDate, job.stage),
      job,
    ]),
  );
  const plannedKeys = new Set<string>();
  const actions: ReminderRebuildAction[] = [];

  for (const item of planned) {
    const key = reminderJobKey(item.userId, item.workDate, item.stage);
    plannedKeys.add(key);
    const current = existingByKey.get(key);
    if (!current) {
      actions.push({ type: "insert", planned: item });
      continue;
    }
    if (current.state === "leased") {
      actions.push({ type: "keep", id: current.id });
      continue;
    }
    if (current.state === "suppressed") {
      const calendarSuppressed =
        current.lastReason === CALENDAR_REBUILD_SUPPRESSION_REASON;
      if (
        calendarSuppressed &&
        now.getTime() < current.expiresAt.getTime()
      ) {
        actions.push({ type: "reactivate", id: current.id, planned: item });
      } else {
        actions.push({ type: "keep", id: current.id });
      }
      continue;
    }
    if (isTerminalReminderState(current.state)) {
      actions.push({ type: "keep", id: current.id });
      continue;
    }
    const dueChanged =
      current.dueAt.getTime() !== item.dueAt.getTime() ||
      current.expiresAt.getTime() !== item.expiresAt.getTime();
    if (dueChanged) {
      actions.push({ type: "update", id: current.id, planned: item });
    } else {
      actions.push({ type: "keep", id: current.id });
    }
  }

  for (const job of existing) {
    const key = reminderJobKey(job.userId, job.workDate, job.stage);
    if (plannedKeys.has(key)) continue;
    if (job.state === "pending") {
      actions.push({
        type: "suppress",
        id: job.id,
        reason: CALENDAR_REBUILD_SUPPRESSION_REASON,
      });
    } else {
      actions.push({ type: "keep", id: job.id });
    }
  }

  return actions;
}
