import type { EffectiveAttendanceDay } from "@/server/lib/attendance-effective";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";

/**
 * Aturan eksklusi reminder absensi (D-07), dipisahkan sebagai fungsi murni agar
 * dapat diuji tanpa DB. Sumber data (cuti/izin lokal, jam efektif) dirakit oleh
 * `attendance-reminders.ts`.
 */

export const ATTENDANCE_REMINDER_STAGES = [
  "in_before",
  "in_followup",
  "out_after",
  "out_followup",
] as const;

export type AttendanceReminderStage =
  (typeof ATTENDANCE_REMINDER_STAGES)[number];

export type AttendanceReminderSide = "in" | "out";

export function getReminderStageSide(
  stage: AttendanceReminderStage,
): AttendanceReminderSide {
  return stage.startsWith("in") ? "in" : "out";
}

export type ReminderSuppressionReason =
  | "FEATURE_DISABLED"
  | "USER_INACTIVE"
  | "HOLIDAY"
  | "INVALID_OR_NONWORK"
  | "APPROVED_FULL_DAY_LEAVE"
  | "LOCAL_FULL_DAY_LEAVE"
  | "SIDE_CONFLICT"
  | "SIDE_ALREADY_RECORDED"
  | "PARTIAL_LEAVE_SIDE"
  | "STAGE_EXPIRED"
  | "STAGE_NOT_DUE";

export interface PartialLeaveWindow {
  start: Date;
  end: Date;
}

export interface LocalLeaveContext {
  /** Status izin/sakit/cuti pada row lokal tanpa jam (cuti/izin sehari penuh). */
  fullDayStatuses: Array<"izin" | "sakit" | "cuti">;
  /** Jendela izin sebagian hari, diturunkan dari jam pada row izin/sakit lokal. */
  partialWindows: PartialLeaveWindow[];
}

export interface ReminderEligibilityInput {
  stage: AttendanceReminderStage;
  featureEnabled: boolean;
  userActive: boolean;
  schedule: ResolvedAttendanceSchedule;
  effective: EffectiveAttendanceDay | null;
  approvedFullDayLeave: boolean;
  localLeave: LocalLeaveContext;
  dueAt: Date;
  expiresAt: Date;
  now: Date;
}

export type ReminderEligibilityResult =
  | { eligible: true }
  | { eligible: false; reason: ReminderSuppressionReason };

const FULL_DAY_LEAVE_STATUSES = new Set(["izin", "sakit", "cuti"]);

/**
 * Menurunkan konteks izin lokal dari row `absensi_karyawan` berstatus izin/sakit/cuti.
 * - Tanpa jam masuk & pulang -> izin/sakit/cuti sehari penuh.
 * - Dengan salah satu/kedua jam -> izin sebagian hari; jam yang kosong memakai
 *   batas awal/akhir hari kerja (`workDate` WIB).
 */
export function deriveLocalLeaveContext(
  rows: ReadonlyArray<{
    status: string;
    jamMasuk: Date | null;
    jamPulang: Date | null;
  }>,
  workDate: string,
): LocalLeaveContext {
  const fullDayStatuses: LocalLeaveContext["fullDayStatuses"] = [];
  const partialWindows: PartialLeaveWindow[] = [];

  const dayStart = new Date(`${workDate}T00:00:00+07:00`);
  const dayEnd = new Date(`${workDate}T23:59:00+07:00`);

  for (const row of rows) {
    if (!FULL_DAY_LEAVE_STATUSES.has(row.status)) continue;
    const status = row.status as "izin" | "sakit" | "cuti";
    if (!row.jamMasuk && !row.jamPulang) {
      if (!fullDayStatuses.includes(status)) fullDayStatuses.push(status);
      continue;
    }
    const start = row.jamMasuk ?? dayStart;
    const end = row.jamPulang ?? dayEnd;
    if (end.getTime() <= start.getTime()) continue;
    partialWindows.push({ start, end });
  }

  return { fullDayStatuses, partialWindows };
}

function isAnchorCovered(
  anchor: Date,
  windows: readonly PartialLeaveWindow[],
): boolean {
  return windows.some(
    (w) =>
      anchor.getTime() >= w.start.getTime() &&
      anchor.getTime() <= w.end.getTime(),
  );
}

/**
 * Evaluasi eligibility satu tahap reminder sesuai urutan eksklusi kontrak
 * (ARCHITECTURE F4 + D-07):
 * flag/cohort & user aktif -> nonwork/libur -> cuti/izin sehari penuh ->
 * konflik sisi -> sisi sudah tercatat -> izin sebagian hari -> due/expiry.
 */
export function evaluateReminderEligibility(
  input: ReminderEligibilityInput,
): ReminderEligibilityResult {
  const {
    stage,
    featureEnabled,
    userActive,
    schedule,
    effective,
    approvedFullDayLeave,
    localLeave,
    dueAt,
    expiresAt,
    now,
  } = input;

  if (!featureEnabled) return { eligible: false, reason: "FEATURE_DISABLED" };
  if (!userActive) return { eligible: false, reason: "USER_INACTIVE" };

  if (schedule.state === "holiday") {
    return { eligible: false, reason: "HOLIDAY" };
  }
  if (
    schedule.state !== "scheduled" ||
    !schedule.startsAt ||
    !schedule.endsAt
  ) {
    return { eligible: false, reason: "INVALID_OR_NONWORK" };
  }

  if (approvedFullDayLeave) {
    return { eligible: false, reason: "APPROVED_FULL_DAY_LEAVE" };
  }
  if (localLeave.fullDayStatuses.length > 0) {
    return { eligible: false, reason: "LOCAL_FULL_DAY_LEAVE" };
  }

  if (effective?.conflictReason) {
    return { eligible: false, reason: "SIDE_CONFLICT" };
  }

  const side = getReminderStageSide(stage);
  const recorded = side === "in" ? effective?.checkIn.at : effective?.checkOut.at;
  if (recorded) {
    return { eligible: false, reason: "SIDE_ALREADY_RECORDED" };
  }

  const anchor = side === "in" ? schedule.startsAt : schedule.endsAt;
  const retimedPartialLeave = (schedule.currentLeave ?? schedule.leave) === "partial"
    && (schedule.currentRequiredIntervals ?? schedule.requiredIntervals)?.length > 0;
  if (!retimedPartialLeave && isAnchorCovered(anchor, localLeave.partialWindows)) {
    return { eligible: false, reason: "PARTIAL_LEAVE_SIDE" };
  }

  if (now.getTime() >= expiresAt.getTime()) {
    return { eligible: false, reason: "STAGE_EXPIRED" };
  }
  if (now.getTime() < dueAt.getTime()) {
    return { eligible: false, reason: "STAGE_NOT_DUE" };
  }

  return { eligible: true };
}
