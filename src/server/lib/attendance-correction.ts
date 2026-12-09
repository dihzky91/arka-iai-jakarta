import { addDaysToIsoDate } from "@/lib/utils";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";

/**
 * F3.2 — Aturan domain koreksi absensi (murni, dapat diuji tanpa DB).
 * Keputusan D-06: jendela 30 hari kalender inklusif dari work date WIB,
 * hanya work date yang berstatus kerja pada snapshot (termasuk
 * `working_override`), dan validasi usulan terhadap window shift.
 */

export const CORRECTION_WINDOW_DAYS = 30;

export function getCorrectionWindowStart(todayIso: string): string {
  return addDaysToIsoDate(todayIso, -(CORRECTION_WINDOW_DAYS - 1));
}

export function isWithinCorrectionWindow(
  workDate: string,
  todayIso: string,
): boolean {
  return (
    workDate >= getCorrectionWindowStart(todayIso) && workDate <= todayIso
  );
}

export function computeAttendanceCorrectionRequestHash(input: {
  workDate: string;
  proposedInAt: string | null | undefined;
  proposedOutAt: string | null | undefined;
  reason: string;
}): string {
  return JSON.stringify({
    workDate: input.workDate,
    proposedInAt: input.proposedInAt ?? null,
    proposedOutAt: input.proposedOutAt ?? null,
    reason: input.reason.trim(),
  });
}

export type CorrectionValidationCode =
  | "NOT_WORK_DAY"
  | "FUTURE_TIMESTAMP"
  | "IN_OUTSIDE_WINDOW"
  | "OUT_OUTSIDE_WINDOW"
  | "OUT_REQUIRES_IN"
  | "OUT_BEFORE_IN"
  | "IN_AFTER_EFFECTIVE_OUT"
  | "OUT_BEFORE_EFFECTIVE_IN";

export type CorrectionValidationResult =
  | { ok: true }
  | { ok: false; code: CorrectionValidationCode; error: string };

/**
 * Validasi usulan terhadap jadwal snapshot + nilai efektif saat ini.
 * Hanya menerima work day `scheduled` (termasuk working_override).
 */
export function validateCorrectionAgainstSchedule(params: {
  schedule: ResolvedAttendanceSchedule;
  now: Date;
  proposedInAt: Date | null;
  proposedOutAt: Date | null;
  effectiveCheckInAt: Date | null;
  effectiveCheckOutAt: Date | null;
}): CorrectionValidationResult {
  const {
    schedule,
    now,
    proposedInAt,
    proposedOutAt,
    effectiveCheckInAt,
    effectiveCheckOutAt,
  } = params;

  if (
    schedule.state !== "scheduled" ||
    !schedule.startsAt ||
    !schedule.endsAt ||
    !schedule.clockInWindowStart ||
    !schedule.clockInWindowEnd ||
    !schedule.clockOutWindowEnd
  ) {
    return {
      ok: false,
      code: "NOT_WORK_DAY",
      error:
        "Koreksi hanya untuk work date yang berstatus kerja pada snapshot (termasuk working override).",
    };
  }

  if (
    (proposedInAt && proposedInAt.getTime() > now.getTime()) ||
    (proposedOutAt && proposedOutAt.getTime() > now.getTime())
  ) {
    return {
      ok: false,
      code: "FUTURE_TIMESTAMP",
      error: "Waktu usulan tidak boleh berada di masa depan.",
    };
  }

  if (
    proposedInAt &&
    (proposedInAt.getTime() < schedule.clockInWindowStart.getTime() ||
      proposedInAt.getTime() >= schedule.clockInWindowEnd.getTime())
  ) {
    return {
      ok: false,
      code: "IN_OUTSIDE_WINDOW",
      error: "Waktu masuk usulan berada di luar window clock-in shift.",
    };
  }

  if (
    proposedOutAt &&
    (proposedOutAt.getTime() < schedule.startsAt.getTime() ||
      proposedOutAt.getTime() > schedule.clockOutWindowEnd.getTime())
  ) {
    return {
      ok: false,
      code: "OUT_OUTSIDE_WINDOW",
      error: "Waktu pulang usulan berada di luar window clock-out shift.",
    };
  }

  if (proposedOutAt && !proposedInAt && !effectiveCheckInAt) {
    return {
      ok: false,
      code: "OUT_REQUIRES_IN",
      error:
        "Pengajuan jam pulang membutuhkan jam masuk efektif atau usulan jam masuk pada pengajuan yang sama.",
    };
  }

  const resolvedIn = proposedInAt ?? effectiveCheckInAt;
  // F3.2-REV-03: bandingkan pasangan akhir — pakai usulan pada sisi yang
  // dikoreksi dan nilai efektif pada sisi lainnya (bukan checkout lama saat
  // kedua sisi dikoreksi). Aturan masuk <= pulang tetap berlaku.
  const resolvedOut = proposedOutAt ?? effectiveCheckOutAt;

  if (
    proposedInAt &&
    proposedOutAt &&
    proposedOutAt.getTime() < proposedInAt.getTime()
  ) {
    return {
      ok: false,
      code: "OUT_BEFORE_IN",
      error: "Waktu pulang tidak boleh sebelum waktu masuk.",
    };
  }

  if (
    proposedInAt &&
    resolvedOut &&
    proposedInAt.getTime() > resolvedOut.getTime()
  ) {
    return {
      ok: false,
      code: "IN_AFTER_EFFECTIVE_OUT",
      error: "Waktu masuk usulan tidak boleh setelah jam pulang efektif.",
    };
  }

  if (
    proposedOutAt &&
    resolvedIn &&
    proposedOutAt.getTime() < resolvedIn.getTime()
  ) {
    return {
      ok: false,
      code: "OUT_BEFORE_EFFECTIVE_IN",
      error: "Waktu pulang usulan tidak boleh sebelum jam masuk efektif.",
    };
  }

  return { ok: true };
}

export function toIsoOrNull(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

/**
 * Event key deterministik untuk Notification Engine berbasis ID event timeline
 * koreksi (satu event = satu identitas aksi) + penerima.
 */
export function buildCorrectionNotificationKey(
  eventId: string,
  recipientId: string,
): string {
  return `attendance-correction:${eventId}:${recipientId}`;
}
