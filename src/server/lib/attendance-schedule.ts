import "server-only";

import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  attendanceDaySnapshots,
  attendanceFixedWeekdays,
  attendanceGroupHolidays,
  attendanceGroupLocations,
  attendanceGroupMemberships,
  attendanceGroups,
  attendanceGroupVersions,
  attendanceRosterDays,
  attendanceShifts,
  attendanceShiftVersions,
  type AttendanceDaySnapshotPayload,
  type AttendanceMode,
  type AttendanceScheduleState,
  type AttendanceScheduleType,
  type AttendanceSnapshotLocation,
} from "@/server/db/schema";
import {
  computeShiftInstants,
  doMembershipRangesOverlap,
  doShiftIntervalsOverlap,
  findOverlappingMembership,
  getIsoWeekdayForJakartaDate,
  normalizeTimeToHHmm,
  type MembershipRangeLike,
} from "@/lib/absensi-utils";

export {
  doMembershipRangesOverlap,
  findOverlappingMembership,
  type MembershipRangeLike,
};
import {
  addDaysToIsoDate,
  getTodayIsoInJakarta,
  parseIsoDateTimeInJakarta,
} from "@/lib/utils";
import {
  filterUsersEnabledForFeature,
  isFeatureEnabledForUser,
} from "@/server/lib/attendance-notification-rollout";
import {
  evaluateSharedHolidayFromLoaded,
  loadSharedHolidayMapForDates,
  resolveSharedHolidayForDate,
} from "@/server/lib/attendance-holidays";

export type ScheduleExecutor = DB | DBTransaction;

export interface ResolvedAttendanceSchedule {
  workDate: string;
  state: AttendanceScheduleState;
  fromSnapshot: boolean;
  snapshotId: string | null;
  groupMembershipId: string | null;
  groupId: string | null;
  groupCode: string | null;
  groupName: string | null;
  groupVersionId: string | null;
  scheduleType: AttendanceScheduleType | null;
  shiftVersionId: string | null;
  shiftCode: string | null;
  shiftName: string | null;
  startTime: string | null;
  endTime: string | null;
  endDayOffset: 0 | 1 | null;
  lateToleranceMinutes: number;
  startsAt: Date | null;
  endsAt: Date | null;
  clockInWindowStart: Date | null;
  clockInWindowEnd: Date | null;
  clockOutWindowEnd: Date | null;
  freezeAt: Date | null;
  allowedModes: AttendanceMode[];
  requireWfoGps: boolean;
  respectNationalHoliday: boolean;
  respectCollectiveLeave: boolean;
  locations: AttendanceSnapshotLocation[];
  holidayLabel: string | null;
  holidaySource:
    | "national_holiday"
    | "cuti_bersama"
    | "group_off"
    | "working_override"
    | null;
}

const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
const EIGHT_HOURS_MS = 8 * 60 * 60 * 1000;

/**
 * Lock hari kerja per `(userId, workDate)` yang dipakai bersama oleh jalur
 * clock, koreksi (F3), dan reminder (F4) dengan namespace konstan.
 */
export async function acquireAttendanceDayLock(
  tx: DBTransaction,
  userId: string,
  workDate: string,
): Promise<void> {
  const lockKey = `${userId}:${workDate}`;
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('arka-attendance-day'), hashtext(${lockKey}))`,
  );
}

/**
 * Mengambil lock multi-hari selalu dalam urutan tanggal menaik agar
 * mencegah deadlock antar transaksi yang menyentuh rentang tanggal sama.
 */
export async function acquireAttendanceDaysLock(
  tx: DBTransaction,
  userId: string,
  workDates: readonly string[],
): Promise<void> {
  const sorted = Array.from(new Set(workDates.filter(Boolean))).sort();
  for (const workDate of sorted) {
    await acquireAttendanceDayLock(tx, userId, workDate);
  }
}

/**
 * Memeriksa apakah `effectiveFrom` sah untuk perubahan jadwal mendatang (D-05):
 * - Paling cepat besok WIB (`effectiveFrom >= tomorrowJakarta`)
 * - Dan jika `earliestShiftStartTime` diberikan, window clock-in (`shiftStart - 4 jam`)
 *   pada `effectiveFrom` belum terbuka pada `now`.
 */
export function validateFutureEffectiveDate(
  effectiveFrom: string,
  now: Date = new Date(),
  earliestShiftStartTime?: string | null,
): { ok: true } | { ok: false; error: string } {
  const todayWib = getTodayIsoInJakarta(now);
  const tomorrowWib = addDaysToIsoDate(todayWib, 1);

  if (effectiveFrom < tomorrowWib) {
    return {
      ok: false,
      error: `Perubahan jadwal berlaku paling cepat besok WIB (${tomorrowWib}).`,
    };
  }

  if (earliestShiftStartTime) {
    const startInstant = parseIsoDateTimeInJakarta(
      effectiveFrom,
      normalizeTimeToHHmm(earliestShiftStartTime),
    );
    const windowOpen = new Date(startInstant.getTime() - FOUR_HOURS_MS);
    if (now.getTime() >= windowOpen.getTime()) {
      return {
        ok: false,
        error: `Window shift tanggal ${effectiveFrom} sudah terbuka; pilih tanggal efektif berikutnya.`,
      };
    }
  }

  return { ok: true };
}

/**
 * Memeriksa apakah `workDate` memenuhi batas minimal besok WIB DAN belum
 * membuka window clock-in (`shiftStart - 4 jam`) untuk satu atau lebih kandidat jam mulai shift.
 */
export function validateShiftWindowNotOpen(
  workDate: string,
  now: Date,
  candidateStartTimes: readonly (string | null | undefined)[],
): { ok: true } | { ok: false; error: string } {
  const baseCheck = validateFutureEffectiveDate(workDate, now);
  if (!baseCheck.ok) return baseCheck;

  for (const rawStart of candidateStartTimes) {
    if (!rawStart) continue;
    const check = validateFutureEffectiveDate(workDate, now, rawStart);
    if (!check.ok) return check;
  }

  return { ok: true };
}

/**
 * Mengambil seluruh jam mulai shift (`HH:mm`) yang berlaku pada `workDate`
 * untuk suatu `groupId` (baik pola `fixed` maupun `roster` terbit), dipakai untuk
 * menegakkan cutoff pembekuan sebelum & sesudah mutasi jadwal (F2-REV-03).
 */
export async function getGroupShiftStartTimesForDateInTx(
  executor: ScheduleExecutor,
  params: {
    groupId: string;
    workDate: string;
    userId?: string;
  },
): Promise<string[]> {
  const { groupId, workDate, userId } = params;

  const [groupVersion] = await executor
    .select({
      id: attendanceGroupVersions.id,
      scheduleType: attendanceGroupVersions.scheduleType,
    })
    .from(attendanceGroupVersions)
    .where(
      and(
        eq(attendanceGroupVersions.groupId, groupId),
        eq(attendanceGroupVersions.state, "published"),
        lte(attendanceGroupVersions.effectiveFrom, workDate),
      ),
    )
    .orderBy(desc(attendanceGroupVersions.effectiveFrom))
    .limit(1);

  if (!groupVersion) return [];

  if (groupVersion.scheduleType === "fixed") {
    const isoWeekday = getIsoWeekdayForJakartaDate(workDate);
    const [fixedRow] = await executor
      .select({ startTime: attendanceShiftVersions.startTime })
      .from(attendanceFixedWeekdays)
      .innerJoin(
        attendanceShiftVersions,
        eq(attendanceShiftVersions.id, attendanceFixedWeekdays.shiftVersionId),
      )
      .where(
        and(
          eq(attendanceFixedWeekdays.groupVersionId, groupVersion.id),
          eq(attendanceFixedWeekdays.isoWeekday, isoWeekday),
        ),
      )
      .limit(1);

    return fixedRow ? [normalizeTimeToHHmm(fixedRow.startTime)] : [];
  }

  // scheduleType === "roster"
  const conditions = [
    eq(attendanceRosterDays.groupId, groupId),
    eq(attendanceRosterDays.workDate, workDate),
    eq(attendanceRosterDays.state, "published"),
  ];
  if (userId) {
    conditions.push(eq(attendanceRosterDays.userId, userId));
  }

  const rosterRows = await executor
    .select({ startTime: attendanceShiftVersions.startTime })
    .from(attendanceRosterDays)
    .innerJoin(
      attendanceShiftVersions,
      eq(attendanceShiftVersions.id, attendanceRosterDays.shiftVersionId),
    )
    .where(and(...conditions));

  return Array.from(
    new Set(rosterRows.map((r) => normalizeTimeToHHmm(r.startTime))),
  );
}

/**
 * Validasi tidak ada shift bertumpuk antar hari bersebelahan pada pola Fixed 7 hari
 * (termasuk Minggu -> Senin).
 */
export function validateFixedWeekdaysNoOverlap(
  dayShifts: ReadonlyMap<
    number,
    { startTime: string; endTime: string; endDayOffset: 0 | 1; shiftName: string }
  >,
): { ok: true } | { ok: false; error: string } {
  // Referensi 2026-12-07 adalah hari Senin (ISO weekday 1)
  const refMonday = "2026-12-07";

  for (let day = 1; day <= 7; day += 1) {
    const currentShift = dayShifts.get(day);
    const nextDay = (day % 7) + 1;
    const nextShift = dayShifts.get(nextDay);
    if (!currentShift || !nextShift) continue;

    const currentDate = addDaysToIsoDate(refMonday, day - 1);
    const nextDate = addDaysToIsoDate(refMonday, day);
    const currentInstants = computeShiftInstants(currentDate, currentShift);
    const nextInstants = computeShiftInstants(nextDate, nextShift);

    if (doShiftIntervalsOverlap(currentInstants, nextInstants)) {
      return {
        ok: false,
        error: `Shift hari ke-${day} (${currentShift.shiftName}) bertumpuk dengan shift hari ke-${nextDay} (${nextShift.shiftName}).`,
      };
    }
  }

  return { ok: true };
}

function buildLegacySchedule(workDate: string): ResolvedAttendanceSchedule {
  return {
    workDate,
    state: "legacy",
    fromSnapshot: false,
    snapshotId: null,
    groupMembershipId: null,
    groupId: null,
    groupCode: null,
    groupName: null,
    groupVersionId: null,
    scheduleType: null,
    shiftVersionId: null,
    shiftCode: null,
    shiftName: null,
    startTime: null,
    endTime: null,
    endDayOffset: null,
    lateToleranceMinutes: 0,
    startsAt: null,
    endsAt: null,
    clockInWindowStart: null,
    clockInWindowEnd: null,
    clockOutWindowEnd: null,
    freezeAt: null,
    allowedModes: ["wfo", "wfh", "dinas_luar"],
    requireWfoGps: true,
    respectNationalHoliday: false,
    respectCollectiveLeave: false,
    locations: [],
    holidayLabel: null,
    holidaySource: null,
  };
}

function hydrateFromSnapshotRow(row: {
  id: string;
  workDate: string;
  groupMembershipId: string | null;
  groupVersionId: string | null;
  shiftVersionId: string | null;
  state: string;
  startsAt: Date | null;
  endsAt: Date | null;
  snapshot: AttendanceDaySnapshotPayload;
}): ResolvedAttendanceSchedule {
  const payload = row.snapshot;
  const startsAt = row.startsAt ?? null;
  const endsAt = row.endsAt ?? null;
  return {
    workDate: row.workDate,
    state: row.state as AttendanceScheduleState,
    fromSnapshot: true,
    snapshotId: row.id,
    groupMembershipId: row.groupMembershipId,
    groupId: payload.groupId,
    groupCode: payload.groupCode,
    groupName: payload.groupName,
    groupVersionId: row.groupVersionId,
    scheduleType: payload.scheduleType,
    shiftVersionId: row.shiftVersionId,
    shiftCode: payload.shiftCode,
    shiftName: payload.shiftName,
    startTime: payload.startTime,
    endTime: payload.endTime,
    endDayOffset: payload.endDayOffset,
    lateToleranceMinutes: payload.lateToleranceMinutes ?? 0,
    startsAt,
    endsAt,
    clockInWindowStart: startsAt
      ? new Date(startsAt.getTime() - FOUR_HOURS_MS)
      : null,
    clockInWindowEnd: endsAt,
    clockOutWindowEnd: endsAt
      ? new Date(endsAt.getTime() + EIGHT_HOURS_MS)
      : null,
    freezeAt: payload.freezeAt ? new Date(payload.freezeAt) : null,
    allowedModes: payload.allowedModes,
    requireWfoGps: payload.requireWfoGps,
    respectNationalHoliday: payload.respectNationalHoliday,
    respectCollectiveLeave: payload.respectCollectiveLeave,
    locations: payload.locations ?? [],
    holidayLabel: payload.holidayLabel ?? null,
    holidaySource: payload.holidaySource ?? null,
  };
}

function applyHolidayRules(params: {
  workDate: string;
  baseState: "scheduled" | "off" | "unresolved_roster";
  groupHoliday: { kind: string; label: string } | null;
  sharedHoliday: {
    nationalHoliday: { label: string } | null;
    cutiBersama: { label: string } | null;
  };
  respectNationalHoliday: boolean;
  respectCollectiveLeave: boolean;
}): {
  finalState: "scheduled" | "off" | "holiday" | "unresolved_roster";
  holidayLabel: string | null;
  holidaySource:
    | "national_holiday"
    | "cuti_bersama"
    | "group_off"
    | "working_override"
    | null;
} {
  const {
    baseState,
    groupHoliday,
    sharedHoliday,
    respectNationalHoliday,
    respectCollectiveLeave,
  } = params;

  if (groupHoliday?.kind === "off") {
    return {
      finalState: "holiday",
      holidayLabel: groupHoliday.label,
      holidaySource: "group_off",
    };
  }

  if (groupHoliday?.kind === "working_override") {
    // working_override membuka tanggal libur hanya jika jadwal dasarnya mengizinkan kerja & shift terbit.
    if (baseState === "scheduled") {
      return {
        finalState: "scheduled",
        holidayLabel: groupHoliday.label,
        holidaySource: "working_override",
      };
    }
    return {
      finalState: baseState,
      holidayLabel: null,
      holidaySource: null,
    };
  }

  if (respectNationalHoliday && sharedHoliday.nationalHoliday) {
    return {
      finalState: "holiday",
      holidayLabel: sharedHoliday.nationalHoliday.label,
      holidaySource: "national_holiday",
    };
  }

  if (respectCollectiveLeave && sharedHoliday.cutiBersama) {
    return {
      finalState: "holiday",
      holidayLabel: sharedHoliday.cutiBersama.label,
      holidaySource: "cuti_bersama",
    };
  }

  return {
    finalState: baseState,
    holidayLabel: null,
    holidaySource: null,
  };
}

/**
 * Resolver jadwal absensi tunggal (`resolveAttendanceSchedule`).
 * Mengembalikan `scheduled`, `off`, `holiday`, `unresolved_roster`, atau `legacy`.
 * Preview tidak mengunci maupun menyimpan snapshot.
 */
export async function resolveAttendanceSchedule(
  userId: string,
  workDate: string,
  options?: {
    now?: Date;
    executor?: ScheduleExecutor;
  },
): Promise<ResolvedAttendanceSchedule> {
  const executor = options?.executor ?? db;
  const now = options?.now ?? new Date();

  // 1. Cek snapshot immutable terlebih dahulu
  const [existingSnapshot] = await executor
    .select()
    .from(attendanceDaySnapshots)
    .where(
      and(
        eq(attendanceDaySnapshots.userId, userId),
        eq(attendanceDaySnapshots.workDate, workDate),
      ),
    )
    .limit(1);

  if (existingSnapshot) {
    return hydrateFromSnapshotRow(existingSnapshot);
  }

  // 2. Cek feature flag rollout `attendance_management`
  const featureEnabled = await isFeatureEnabledForUser(
    "attendance_management",
    userId,
    executor,
  );
  if (!featureEnabled) {
    return buildLegacySchedule(workDate);
  }

  // 3. Cek membership aktif pada workDate: effectiveFrom <= workDate < effectiveTo (atau null)
  const [membership] = await executor
    .select({
      id: attendanceGroupMemberships.id,
      groupId: attendanceGroupMemberships.groupId,
      groupCode: attendanceGroups.code,
      groupName: attendanceGroups.name,
    })
    .from(attendanceGroupMemberships)
    .innerJoin(
      attendanceGroups,
      eq(attendanceGroups.id, attendanceGroupMemberships.groupId),
    )
    .where(
      and(
        eq(attendanceGroupMemberships.userId, userId),
        lte(attendanceGroupMemberships.effectiveFrom, workDate),
        or(
          isNull(attendanceGroupMemberships.effectiveTo),
          sql`${attendanceGroupMemberships.effectiveTo} > ${workDate}`,
        ),
      ),
    )
    .orderBy(desc(attendanceGroupMemberships.effectiveFrom))
    .limit(1);

  if (!membership) {
    return buildLegacySchedule(workDate);
  }

  // 4. Cari versi group published terbaru dengan effectiveFrom <= workDate
  const [groupVersion] = await executor
    .select()
    .from(attendanceGroupVersions)
    .where(
      and(
        eq(attendanceGroupVersions.groupId, membership.groupId),
        eq(attendanceGroupVersions.state, "published"),
        lte(attendanceGroupVersions.effectiveFrom, workDate),
      ),
    )
    .orderBy(desc(attendanceGroupVersions.effectiveFrom))
    .limit(1);

  if (!groupVersion) {
    return buildLegacySchedule(workDate);
  }

  const scheduleType = groupVersion.scheduleType as AttendanceScheduleType;

  // 5. Resolve jadwal dasar (fixed atau roster) & lokasi versi grup
  const [locationsRows, groupHolidayRows] = await Promise.all([
    executor
      .select()
      .from(attendanceGroupLocations)
      .where(eq(attendanceGroupLocations.groupVersionId, groupVersion.id)),
    executor
      .select({
        kind: attendanceGroupHolidays.kind,
        label: attendanceGroupHolidays.label,
      })
      .from(attendanceGroupHolidays)
      .where(
        and(
          eq(attendanceGroupHolidays.groupId, membership.groupId),
          eq(attendanceGroupHolidays.workDate, workDate),
        ),
      )
      .limit(1),
  ]);

  let baseState: "scheduled" | "off" | "unresolved_roster" = "off";
  let shiftVersionId: string | null = null;

  if (scheduleType === "fixed") {
    const isoWeekday = getIsoWeekdayForJakartaDate(workDate);
    const [fixedRow] = await executor
      .select({ shiftVersionId: attendanceFixedWeekdays.shiftVersionId })
      .from(attendanceFixedWeekdays)
      .where(
        and(
          eq(attendanceFixedWeekdays.groupVersionId, groupVersion.id),
          eq(attendanceFixedWeekdays.isoWeekday, isoWeekday),
        ),
      )
      .limit(1);

    if (fixedRow?.shiftVersionId) {
      baseState = "scheduled";
      shiftVersionId = fixedRow.shiftVersionId;
    } else {
      baseState = "off";
    }
  } else {
    const [rosterRow] = await executor
      .select({ shiftVersionId: attendanceRosterDays.shiftVersionId })
      .from(attendanceRosterDays)
      .where(
        and(
          eq(attendanceRosterDays.groupId, membership.groupId),
          eq(attendanceRosterDays.userId, userId),
          eq(attendanceRosterDays.workDate, workDate),
          eq(attendanceRosterDays.state, "published"),
        ),
      )
      .limit(1);

    if (!rosterRow) {
      baseState = "unresolved_roster";
    } else if (rosterRow.shiftVersionId) {
      baseState = "scheduled";
      shiftVersionId = rosterRow.shiftVersionId;
    } else {
      baseState = "off";
    }
  }

  let shiftDetail: {
    id: string;
    code: string;
    name: string;
    startTime: string;
    endTime: string;
    endDayOffset: 0 | 1;
    lateToleranceMinutes: number;
  } | null = null;

  if (shiftVersionId) {
    const [sv] = await executor
      .select({
        id: attendanceShiftVersions.id,
        code: attendanceShifts.code,
        name: attendanceShifts.name,
        startTime: attendanceShiftVersions.startTime,
        endTime: attendanceShiftVersions.endTime,
        endDayOffset: attendanceShiftVersions.endDayOffset,
        lateToleranceMinutes: attendanceShiftVersions.lateToleranceMinutes,
      })
      .from(attendanceShiftVersions)
      .innerJoin(
        attendanceShifts,
        eq(attendanceShifts.id, attendanceShiftVersions.shiftId),
      )
      .where(eq(attendanceShiftVersions.id, shiftVersionId))
      .limit(1);

    if (sv) {
      shiftDetail = {
        id: sv.id,
        code: sv.code,
        name: sv.name,
        startTime: normalizeTimeToHHmm(sv.startTime),
        endTime: normalizeTimeToHHmm(sv.endTime),
        endDayOffset: (sv.endDayOffset === 1 ? 1 : 0) as 0 | 1,
        lateToleranceMinutes: sv.lateToleranceMinutes,
      };
    }
  }

  const shiftInstants = shiftDetail
    ? computeShiftInstants(workDate, shiftDetail)
    : null;
  const freezeAt =
    shiftInstants?.freezeAt ?? parseIsoDateTimeInJakarta(workDate, "00:00");

  // 6. Baca kalender libur shared (as-of freezeAt jika hari sudah mulai/beku; latest jika preview)
  const sharedHoliday = await resolveSharedHolidayForDate(workDate, {
    asOf: now.getTime() >= freezeAt.getTime() ? freezeAt : null,
    executor,
  });

  const holidayDecision = applyHolidayRules({
    workDate,
    baseState: shiftDetail ? baseState : baseState === "scheduled" ? "off" : baseState,
    groupHoliday: groupHolidayRows[0] ?? null,
    sharedHoliday,
    respectNationalHoliday: groupVersion.respectNationalHoliday,
    respectCollectiveLeave: groupVersion.respectCollectiveLeave,
  });

  const isScheduled = holidayDecision.finalState === "scheduled" && shiftDetail !== null;

  return {
    workDate,
    state: holidayDecision.finalState,
    fromSnapshot: false,
    snapshotId: null,
    groupMembershipId: membership.id,
    groupId: membership.groupId,
    groupCode: membership.groupCode,
    groupName: membership.groupName,
    groupVersionId: groupVersion.id,
    scheduleType,
    shiftVersionId: isScheduled ? shiftDetail!.id : null,
    shiftCode: isScheduled ? shiftDetail!.code : null,
    shiftName: isScheduled ? shiftDetail!.name : null,
    startTime: isScheduled ? shiftDetail!.startTime : null,
    endTime: isScheduled ? shiftDetail!.endTime : null,
    endDayOffset: isScheduled ? shiftDetail!.endDayOffset : null,
    lateToleranceMinutes: isScheduled ? shiftDetail!.lateToleranceMinutes : 0,
    startsAt: isScheduled ? shiftInstants!.startsAt : null,
    endsAt: isScheduled ? shiftInstants!.endsAt : null,
    clockInWindowStart: isScheduled ? shiftInstants!.clockInWindowStart : null,
    clockInWindowEnd: isScheduled ? shiftInstants!.clockInWindowEnd : null,
    clockOutWindowEnd: isScheduled ? shiftInstants!.clockOutWindowEnd : null,
    freezeAt,
    allowedModes: (groupVersion.allowedModes ?? ["wfo", "wfh", "dinas_luar"]) as AttendanceMode[],
    requireWfoGps: groupVersion.requireWfoGps,
    respectNationalHoliday: groupVersion.respectNationalHoliday,
    respectCollectiveLeave: groupVersion.respectCollectiveLeave,
    locations: locationsRows.map((l) => ({
      locationId: l.locationId,
      label: l.label,
      lat: l.lat,
      lng: l.lng,
      radiusMeter: l.radiusMeter,
    })),
    holidayLabel: holidayDecision.holidayLabel,
    holidaySource: holidayDecision.holidaySource,
  };
}

/**
 * Memastikan snapshot immutable untuk `(userId, workDate)` sudah dibuat di bawah lock transaksi.
 * Harus dipanggil di dalam `db.transaction` setelah/bersama `acquireAttendanceDayLock`.
 */
export async function ensureAttendanceDaySnapshot(
  userId: string,
  workDate: string,
  tx: DBTransaction,
  now: Date = new Date(),
  options?: { resolved?: ResolvedAttendanceSchedule },
): Promise<{ snapshotId: string; schedule: ResolvedAttendanceSchedule }> {
  await acquireAttendanceDayLock(tx, userId, workDate);

  // Jika pemanggil sudah meresolusi jadwal untuk validasi/penetapan approver di
  // transaksi yang sama, pakai objek yang sama agar snapshot yang disimpan
  // konsisten dengan jadwal yang divalidasi (tanpa pembacaan ulang).
  const resolved =
    options?.resolved ??
    (await resolveAttendanceSchedule(userId, workDate, {
      now,
      executor: tx,
    }));

  if (resolved.fromSnapshot && resolved.snapshotId) {
    return { snapshotId: resolved.snapshotId, schedule: resolved };
  }

  const candidateId = `snap_${nanoid(22)}`;
  const payload: AttendanceDaySnapshotPayload = {
    version: 1,
    workDate: resolved.workDate,
    state: resolved.state,
    groupId: resolved.groupId,
    groupCode: resolved.groupCode,
    groupName: resolved.groupName,
    scheduleType: resolved.scheduleType,
    shiftCode: resolved.shiftCode,
    shiftName: resolved.shiftName,
    startTime: resolved.startTime,
    endTime: resolved.endTime,
    endDayOffset: resolved.endDayOffset,
    lateToleranceMinutes: resolved.lateToleranceMinutes,
    allowedModes: resolved.allowedModes,
    requireWfoGps: resolved.requireWfoGps,
    respectNationalHoliday: resolved.respectNationalHoliday,
    respectCollectiveLeave: resolved.respectCollectiveLeave,
    locations: resolved.locations,
    holidayLabel: resolved.holidayLabel,
    holidaySource: resolved.holidaySource,
    freezeAt: resolved.freezeAt ? resolved.freezeAt.toISOString() : null,
  };

  const inserted = await tx
    .insert(attendanceDaySnapshots)
    .values({
      id: candidateId,
      userId,
      workDate,
      groupMembershipId: resolved.groupMembershipId,
      groupVersionId: resolved.groupVersionId,
      shiftVersionId: resolved.shiftVersionId,
      state: resolved.state,
      startsAt: resolved.startsAt,
      endsAt: resolved.endsAt,
      snapshot: payload,
      createdAt: now,
    })
    .onConflictDoNothing({
      target: [attendanceDaySnapshots.userId, attendanceDaySnapshots.workDate],
    })
    .returning({ id: attendanceDaySnapshots.id });

  const finalId = inserted[0]?.id;
  if (finalId) {
    return {
      snapshotId: finalId,
      schedule: { ...resolved, fromSnapshot: true, snapshotId: finalId },
    };
  }

  // Bila pemanggil memasok jadwal hasil validasi, konflik berarti snapshot lain
  // sudah muncul lebih dulu. Gagalkan transaksi agar request tidak tersimpan
  // dengan snapshot yang berbeda dari jadwal yang divalidasi.
  if (options?.resolved) {
    throw new Error(
      "Jadwal absensi berubah sebelum snapshot tersimpan; ulangi pengajuan koreksi.",
    );
  }

  const [existing] = await tx
    .select()
    .from(attendanceDaySnapshots)
    .where(
      and(
        eq(attendanceDaySnapshots.userId, userId),
        eq(attendanceDaySnapshots.workDate, workDate),
      ),
    )
    .limit(1);

  if (!existing) {
    throw new Error("Gagal membuat snapshot jadwal absensi.");
  }
  return {
    snapshotId: existing.id,
    schedule: hydrateFromSnapshotRow(existing),
  };
}

/**
 * Resolver jadwal set-based untuk batch `(userIds x dates)` — mencegah N+1 query pada rekap efektif.
 */
export async function resolveAttendanceScheduleBatch(params: {
  userIds: readonly string[];
  dates: readonly string[];
  now?: Date;
  executor?: ScheduleExecutor;
}): Promise<Map<string, ResolvedAttendanceSchedule>> {
  const executor = params.executor ?? db;
  const now = params.now ?? new Date();
  const uniqueUsers = Array.from(new Set(params.userIds.filter(Boolean)));
  const uniqueDates = Array.from(new Set(params.dates.filter(Boolean))).sort();
  const result = new Map<string, ResolvedAttendanceSchedule>();

  if (uniqueUsers.length === 0 || uniqueDates.length === 0) return result;

  const minDate = uniqueDates[0]!;
  const maxDate = uniqueDates[uniqueDates.length - 1]!;

  // 1. Load existing snapshots + rollout eligibility + memberships + shared holidays secara set-based
  const [snapshotRows, enabledUsers, membershipRows, loadedHolidays] =
    await Promise.all([
      executor
        .select()
        .from(attendanceDaySnapshots)
        .where(
          and(
            inArray(attendanceDaySnapshots.userId, uniqueUsers),
            inArray(attendanceDaySnapshots.workDate, uniqueDates),
          ),
        ),
      filterUsersEnabledForFeature("attendance_management", uniqueUsers, executor),
      executor
        .select({
          id: attendanceGroupMemberships.id,
          userId: attendanceGroupMemberships.userId,
          groupId: attendanceGroupMemberships.groupId,
          effectiveFrom: attendanceGroupMemberships.effectiveFrom,
          effectiveTo: attendanceGroupMemberships.effectiveTo,
          groupCode: attendanceGroups.code,
          groupName: attendanceGroups.name,
        })
        .from(attendanceGroupMemberships)
        .innerJoin(
          attendanceGroups,
          eq(attendanceGroups.id, attendanceGroupMemberships.groupId),
        )
        .where(
          and(
            inArray(attendanceGroupMemberships.userId, uniqueUsers),
            lte(attendanceGroupMemberships.effectiveFrom, maxDate),
            or(
              isNull(attendanceGroupMemberships.effectiveTo),
              gte(attendanceGroupMemberships.effectiveTo, minDate),
            ),
          ),
        )
        .orderBy(desc(attendanceGroupMemberships.effectiveFrom)),
      loadSharedHolidayMapForDates(uniqueDates, executor),
    ]);

  for (const snap of snapshotRows) {
    result.set(`${snap.userId}:${snap.workDate}`, hydrateFromSnapshotRow(snap));
  }

  const groupIds = Array.from(new Set(membershipRows.map((m) => m.groupId)));
  if (groupIds.length === 0) {
    for (const userId of uniqueUsers) {
      for (const workDate of uniqueDates) {
        const key = `${userId}:${workDate}`;
        if (!result.has(key)) result.set(key, buildLegacySchedule(workDate));
      }
    }
    return result;
  }

  const [versionRows, groupHolidayRows, rosterRows] = await Promise.all([
    executor
      .select()
      .from(attendanceGroupVersions)
      .where(
        and(
          inArray(attendanceGroupVersions.groupId, groupIds),
          eq(attendanceGroupVersions.state, "published"),
          lte(attendanceGroupVersions.effectiveFrom, maxDate),
        ),
      )
      .orderBy(desc(attendanceGroupVersions.effectiveFrom)),
    executor
      .select()
      .from(attendanceGroupHolidays)
      .where(
        and(
          inArray(attendanceGroupHolidays.groupId, groupIds),
          inArray(attendanceGroupHolidays.workDate, uniqueDates),
        ),
      ),
    executor
      .select()
      .from(attendanceRosterDays)
      .where(
        and(
          inArray(attendanceRosterDays.groupId, groupIds),
          inArray(attendanceRosterDays.userId, uniqueUsers),
          inArray(attendanceRosterDays.workDate, uniqueDates),
          eq(attendanceRosterDays.state, "published"),
        ),
      ),
  ]);

  const versionIds = versionRows.map((v) => v.id);
  const [locationRows, fixedRows] =
    versionIds.length > 0
      ? await Promise.all([
          executor
            .select()
            .from(attendanceGroupLocations)
            .where(inArray(attendanceGroupLocations.groupVersionId, versionIds)),
          executor
            .select()
            .from(attendanceFixedWeekdays)
            .where(inArray(attendanceFixedWeekdays.groupVersionId, versionIds)),
        ])
      : [[], []];

  const shiftVersionIds = Array.from(
    new Set(
      [
        ...fixedRows.map((f) => f.shiftVersionId),
        ...rosterRows.map((r) => r.shiftVersionId),
      ].filter((id): id is string => Boolean(id)),
    ),
  );

  const shiftVersionRows =
    shiftVersionIds.length > 0
      ? await executor
          .select({
            id: attendanceShiftVersions.id,
            code: attendanceShifts.code,
            name: attendanceShifts.name,
            startTime: attendanceShiftVersions.startTime,
            endTime: attendanceShiftVersions.endTime,
            endDayOffset: attendanceShiftVersions.endDayOffset,
            lateToleranceMinutes: attendanceShiftVersions.lateToleranceMinutes,
          })
          .from(attendanceShiftVersions)
          .innerJoin(
            attendanceShifts,
            eq(attendanceShifts.id, attendanceShiftVersions.shiftId),
          )
          .where(inArray(attendanceShiftVersions.id, shiftVersionIds))
      : [];

  // Index structures
  const membershipsByUser = new Map<string, typeof membershipRows>();
  for (const m of membershipRows) {
    const list = membershipsByUser.get(m.userId) ?? [];
    list.push(m);
    membershipsByUser.set(m.userId, list);
  }
  const versionsByGroup = new Map<string, typeof versionRows>();
  for (const v of versionRows) {
    const list = versionsByGroup.get(v.groupId) ?? [];
    list.push(v);
    versionsByGroup.set(v.groupId, list);
  }
  const locationsByVersion = new Map<string, AttendanceSnapshotLocation[]>();
  for (const l of locationRows) {
    const list = locationsByVersion.get(l.groupVersionId) ?? [];
    list.push({
      locationId: l.locationId,
      label: l.label,
      lat: l.lat,
      lng: l.lng,
      radiusMeter: l.radiusMeter,
    });
    locationsByVersion.set(l.groupVersionId, list);
  }
  const fixedByVersionDay = new Map<string, string | null>();
  for (const f of fixedRows) {
    fixedByVersionDay.set(`${f.groupVersionId}:${f.isoWeekday}`, f.shiftVersionId);
  }
  const rosterByKey = new Map<string, { shiftVersionId: string | null }>();
  for (const r of rosterRows) {
    rosterByKey.set(`${r.groupId}:${r.userId}:${r.workDate}`, {
      shiftVersionId: r.shiftVersionId,
    });
  }
  const groupHolidayByKey = new Map<string, { kind: string; label: string }>();
  for (const h of groupHolidayRows) {
    groupHolidayByKey.set(`${h.groupId}:${h.workDate}`, {
      kind: h.kind,
      label: h.label,
    });
  }
  const shiftById = new Map(
    shiftVersionRows.map((sv) => [
      sv.id,
      {
        id: sv.id,
        code: sv.code,
        name: sv.name,
        startTime: normalizeTimeToHHmm(sv.startTime),
        endTime: normalizeTimeToHHmm(sv.endTime),
        endDayOffset: (sv.endDayOffset === 1 ? 1 : 0) as 0 | 1,
        lateToleranceMinutes: sv.lateToleranceMinutes,
      },
    ]),
  );

  for (const userId of uniqueUsers) {
    const userMemberships = membershipsByUser.get(userId) ?? [];
    const userEnabled = enabledUsers.has(userId);

    for (const workDate of uniqueDates) {
      const key = `${userId}:${workDate}`;
      if (result.has(key)) continue;
      if (!userEnabled) {
        result.set(key, buildLegacySchedule(workDate));
        continue;
      }

      const membership = userMemberships.find(
        (m) =>
          m.effectiveFrom <= workDate &&
          (m.effectiveTo === null || m.effectiveTo > workDate),
      );
      if (!membership) {
        result.set(key, buildLegacySchedule(workDate));
        continue;
      }

      const groupVersion = (versionsByGroup.get(membership.groupId) ?? []).find(
        (v) => v.effectiveFrom <= workDate,
      );
      if (!groupVersion) {
        result.set(key, buildLegacySchedule(workDate));
        continue;
      }

      const scheduleType = groupVersion.scheduleType as AttendanceScheduleType;
      let baseState: "scheduled" | "off" | "unresolved_roster" = "off";
      let shiftVersionId: string | null = null;

      if (scheduleType === "fixed") {
        const isoWeekday = getIsoWeekdayForJakartaDate(workDate);
        const svId =
          fixedByVersionDay.get(`${groupVersion.id}:${isoWeekday}`) ?? null;
        if (svId) {
          baseState = "scheduled";
          shiftVersionId = svId;
        } else {
          baseState = "off";
        }
      } else {
        const rosterRow = rosterByKey.get(
          `${membership.groupId}:${userId}:${workDate}`,
        );
        if (!rosterRow) {
          baseState = "unresolved_roster";
        } else if (rosterRow.shiftVersionId) {
          baseState = "scheduled";
          shiftVersionId = rosterRow.shiftVersionId;
        } else {
          baseState = "off";
        }
      }

      const shiftDetail = shiftVersionId ? (shiftById.get(shiftVersionId) ?? null) : null;
      const shiftInstants = shiftDetail
        ? computeShiftInstants(workDate, shiftDetail)
        : null;
      const freezeAt =
        shiftInstants?.freezeAt ?? parseIsoDateTimeInJakarta(workDate, "00:00");

      const sharedHoliday = evaluateSharedHolidayFromLoaded(
        workDate,
        loadedHolidays,
        now.getTime() >= freezeAt.getTime() ? freezeAt : null,
      );
      const groupHoliday =
        groupHolidayByKey.get(`${membership.groupId}:${workDate}`) ?? null;

      const holidayDecision = applyHolidayRules({
        workDate,
        baseState: shiftDetail
          ? baseState
          : baseState === "scheduled"
            ? "off"
            : baseState,
        groupHoliday,
        sharedHoliday,
        respectNationalHoliday: groupVersion.respectNationalHoliday,
        respectCollectiveLeave: groupVersion.respectCollectiveLeave,
      });

      const isScheduled =
        holidayDecision.finalState === "scheduled" && shiftDetail !== null;

      result.set(key, {
        workDate,
        state: holidayDecision.finalState,
        fromSnapshot: false,
        snapshotId: null,
        groupMembershipId: membership.id,
        groupId: membership.groupId,
        groupCode: membership.groupCode,
        groupName: membership.groupName,
        groupVersionId: groupVersion.id,
        scheduleType,
        shiftVersionId: isScheduled ? shiftDetail!.id : null,
        shiftCode: isScheduled ? shiftDetail!.code : null,
        shiftName: isScheduled ? shiftDetail!.name : null,
        startTime: isScheduled ? shiftDetail!.startTime : null,
        endTime: isScheduled ? shiftDetail!.endTime : null,
        endDayOffset: isScheduled ? shiftDetail!.endDayOffset : null,
        lateToleranceMinutes: isScheduled ? shiftDetail!.lateToleranceMinutes : 0,
        startsAt: isScheduled ? shiftInstants!.startsAt : null,
        endsAt: isScheduled ? shiftInstants!.endsAt : null,
        clockInWindowStart: isScheduled
          ? shiftInstants!.clockInWindowStart
          : null,
        clockInWindowEnd: isScheduled ? shiftInstants!.clockInWindowEnd : null,
        clockOutWindowEnd: isScheduled
          ? shiftInstants!.clockOutWindowEnd
          : null,
        freezeAt,
        allowedModes: (groupVersion.allowedModes ?? [
          "wfo",
          "wfh",
          "dinas_luar",
        ]) as AttendanceMode[],
        requireWfoGps: groupVersion.requireWfoGps,
        respectNationalHoliday: groupVersion.respectNationalHoliday,
        respectCollectiveLeave: groupVersion.respectCollectiveLeave,
        locations: locationsByVersion.get(groupVersion.id) ?? [],
        holidayLabel: holidayDecision.holidayLabel,
        holidaySource: holidayDecision.holidaySource,
      });
    }
  }

  return result;
}
