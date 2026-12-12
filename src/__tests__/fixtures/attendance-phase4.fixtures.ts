/**
 * Fixture sintetis F4.1 (Attendance Reminder) — tanpa PII, endpoint perangkat,
 * koordinat pegawai asli, atau secret. Dipakai untuk uji timing, eligibility,
 * dan rebuild lokal.
 */

import { computeShiftInstants } from "@/lib/absensi-utils";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";
import type {
  EffectiveAttendanceDay,
  EffectiveAttendanceSide,
} from "@/server/lib/attendance-effective";

export interface Phase4ShiftFixture {
  code: string;
  startTime: string;
  endTime: string;
  endDayOffset: 0 | 1;
  workDate: string;
}

export const PHASE4_SHIFTS = {
  regularDay: {
    code: "SHIFT_P4_REG",
    startTime: "09:00",
    endTime: "18:00",
    endDayOffset: 0,
    workDate: "2026-12-15",
  },
  overnight: {
    code: "SHIFT_P4_NIGHT",
    startTime: "22:00",
    endTime: "06:00",
    endDayOffset: 1,
    workDate: "2026-12-15",
  },
  midnight: {
    code: "SHIFT_P4_MID",
    startTime: "00:00",
    endTime: "08:00",
    endDayOffset: 0,
    workDate: "2026-12-15",
  },
} satisfies Record<string, Phase4ShiftFixture>;

export function buildPhase4Schedule(params?: {
  workDate?: string;
  shift?: Phase4ShiftFixture;
  state?: ResolvedAttendanceSchedule["state"];
  holidayLabel?: string | null;
  holidaySource?: ResolvedAttendanceSchedule["holidaySource"];
  overrides?: Partial<ResolvedAttendanceSchedule>;
}): ResolvedAttendanceSchedule {
  const shift = params?.shift ?? PHASE4_SHIFTS.regularDay;
  const workDate = params?.workDate ?? shift.workDate;
  const state = params?.state ?? "scheduled";
  const scheduled = state === "scheduled";
  const instants = computeShiftInstants(workDate, shift);

  return {
    workDate,
    state,
    fromSnapshot: state === "scheduled",
    snapshotId: null,
    groupMembershipId: "mem-p4",
    groupId: "grp-p4",
    groupCode: "GRP_P4",
    groupName: "Grup Sintetis F4",
    groupVersionId: "grpv-p4",
    scheduleType: "fixed",
    shiftVersionId: scheduled ? "sv-p4" : null,
    shiftCode: scheduled ? shift.code : null,
    shiftName: scheduled ? "Shift Sintetis F4" : null,
    startTime: scheduled ? shift.startTime : null,
    endTime: scheduled ? shift.endTime : null,
    endDayOffset: scheduled ? shift.endDayOffset : null,
    lateToleranceMinutes: 0,
    startsAt: scheduled ? instants.startsAt : null,
    endsAt: scheduled ? instants.endsAt : null,
    clockInWindowStart: scheduled ? instants.clockInWindowStart : null,
    clockInWindowEnd: scheduled ? instants.clockInWindowEnd : null,
    clockOutWindowEnd: scheduled ? instants.clockOutWindowEnd : null,
    freezeAt: instants.freezeAt,
    allowedModes: ["wfo", "wfh", "dinas_luar"],
    requireWfoGps: true,
    respectNationalHoliday: true,
    respectCollectiveLeave: true,
    locations: [],
    holidayLabel: params?.holidayLabel ?? null,
    holidaySource: params?.holidaySource ?? null,
    scheduleSource: "fixed",
    obligation: scheduled ? "required" : "none",
    leave: "none",
    requiredIntervals: [],
    ...params?.overrides,
  };
}

function buildSide(
  at: Date | null,
  source: EffectiveAttendanceSide["source"] = null,
  evidenceId: string | null = null,
): EffectiveAttendanceSide {
  return { at, source, evidenceId };
}

export function buildPhase4EffectiveDay(params: {
  schedule: ResolvedAttendanceSchedule;
  userId?: string;
  checkInAt?: Date | null;
  checkOutAt?: Date | null;
  checkInSource?: EffectiveAttendanceSide["source"];
  checkOutSource?: EffectiveAttendanceSide["source"];
  conflictReason?: EffectiveAttendanceDay["conflictReason"];
}): EffectiveAttendanceDay {
  const { schedule } = params;
  return {
    userId: params.userId ?? "u-p4",
    workDate: schedule.workDate,
    schedule,
    checkIn: buildSide(
      params.checkInAt ?? null,
      params.checkInSource ?? (params.checkInAt ? "arka" : null),
    ),
    checkOut: buildSide(
      params.checkOutAt ?? null,
      params.checkOutSource ?? (params.checkOutAt ? "arka" : null),
    ),
    penugasanId: null,
    outsideSchedule: false,
    status: null,
    modeKerja: "wfo",
    lateMinutes: 0,
    jarakMasukMeter: null,
    jarakPulangMeter: null,
    catatan: null,
    conflictReason: params.conflictReason ?? null,
    arkaRecordId: null,
  };
}

/** Row lokal sintetis untuk `deriveLocalLeaveContext`. */
export const PHASE4_LEAVE_ROWS = {
  fullDayIzin: [{ status: "izin", jamMasuk: null, jamPulang: null }],
  fullDaySakit: [{ status: "sakit", jamMasuk: null, jamPulang: null }],
  partialMorning: [
    {
      status: "izin",
      jamMasuk: new Date("2026-12-15T01:00:00.000Z"), // 08:00 WIB
      jamPulang: new Date("2026-12-15T05:00:00.000Z"), // 12:00 WIB
    },
  ],
  partialEvening: [
    {
      status: "sakit",
      jamMasuk: new Date("2026-12-15T05:00:00.000Z"), // 12:00 WIB
      jamPulang: new Date("2026-12-15T16:00:00.000Z"), // 23:00 WIB
    },
  ],
} as const;
