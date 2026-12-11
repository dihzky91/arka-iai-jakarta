import "server-only";

import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  absensiKaryawan,
  attendanceCorrectionEffective,
  attendanceDaySnapshots,
  attendanceFixedWeekdays,
  attendanceGroupHolidays,
  attendanceGroupLocations,
  attendanceGroupMemberships,
  attendanceGroups,
  attendanceGroupVersions,
  attendanceRosterDays,
  attendanceScheduleOverrides,
  attendanceShifts,
  attendanceShiftVersions,
  pengajuanCuti,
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
  isValidIsoDate,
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
import { filterUsersEnabledForFeature } from "@/server/lib/attendance-notification-rollout";
import {
  evaluateSharedHolidayFromLoaded,
  loadSharedHolidayMapForDates,
  type ResolvedSharedHoliday,
} from "@/server/lib/attendance-holidays";
import {
  deriveLocalLeaveContext,
  type LocalLeaveContext,
  type PartialLeaveWindow,
} from "@/server/lib/attendance-eligibility";

export type ScheduleExecutor = DB | DBTransaction;

/**
 * `attendance` (default) mempertahankan prioritas snapshot immutable untuk
 * histori/koreksi. `live` melewati snapshot dan mengevaluasi jadwal efektif
 * terkini (untuk scheduling, preview, dan ekspektasi pulang sesi terbuka).
 */
export type AttendanceSchedulePurpose = "attendance" | "live";

/**
 * Sumber jadwal efektif yang dilaporkan resolver. `snapshot` berarti baris
 * histori immutable menang; `override` berarti override individu menang.
 */
export type AttendanceScheduleSource =
  | "snapshot"
  | "override"
  | "fixed"
  | "roster"
  | "group_holiday"
  | "shared_holiday"
  | "legacy"
  | "unresolved";

/** Status kewajiban kerja pada satu work date. */
export type AttendanceObligation = "required" | "none" | "unknown";

/** Status cuti/izin yang memengaruhi kewajiban pada satu work date. */
export type AttendanceLeaveStatus = "none" | "full" | "partial";

export interface AttendanceRequiredInterval {
  start: Date;
  end: Date;
}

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
  scheduleSource: AttendanceScheduleSource;
  obligation: AttendanceObligation;
  leave: AttendanceLeaveStatus;
  requiredIntervals: readonly AttendanceRequiredInterval[];
  /**
   * Proyeksi sesi/checkout. Selalu diisi resolver; opsional hanya untuk
   * kompatibilitas fixture lama.
   */
  sessionState?: "none" | "open" | "completed";
  checkoutExpectedAt?: Date | null;
  checkoutFinalizedAt?: Date | null;
  checkoutExpectedSource?: "live" | "finalized" | "snapshot_fallback" | "none";
  membershipConflict?: boolean;
  /** Status leave terkini; terpisah dari `leave` yang bisa historis (snapshot). */
  currentLeave?: AttendanceLeaveStatus;
  currentRequiredIntervals?: readonly AttendanceRequiredInterval[];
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

interface ShiftDetail {
  id: string;
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  endDayOffset: 0 | 1;
  lateToleranceMinutes: number;
}

interface ResolverLeave {
  full: boolean;
  windows: PartialLeaveWindow[];
}

interface MembershipRow {
  id: string;
  userId: string;
  groupId: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  groupCode: string | null;
  groupName: string | null;
}

interface GroupVersionRow {
  id: string;
  groupId: string;
  effectiveFrom: string;
  scheduleType: string;
  allowedModes: AttendanceMode[] | null;
  requireWfoGps: boolean;
  respectNationalHoliday: boolean;
  respectCollectiveLeave: boolean;
}

interface OverrideRow {
  kind: "work" | "off";
  shiftVersionId: string | null;
}

type SnapshotRow = typeof attendanceDaySnapshots.$inferSelect;
type LocalLeaveRow = {
  status: string;
  jamMasuk: Date | null;
  jamPulang: Date | null;
};

export interface ResolverSideFact {
  at: Date | null;
  source: "correction" | "arka" | "manual" | null;
}

export interface ResolverSessionFacts {
  checkIn: ResolverSideFact;
  checkOut: ResolverSideFact;
}

const EMPTY_SESSION_FACTS: ResolverSessionFacts = {
  checkIn: { at: null, source: null },
  checkOut: { at: null, source: null },
};

interface ResolverData {
  snapshots: Map<string, SnapshotRow>;
  enabledUsers: Set<string>;
  membershipsByUser: Map<string, MembershipRow[]>;
  versionsByGroup: Map<string, GroupVersionRow[]>;
  locationsByVersion: Map<string, AttendanceSnapshotLocation[]>;
  fixedByVersionDay: Map<string, { shiftVersionId: string | null }>;
  rosterByKey: Map<string, { shiftVersionId: string | null }>;
  groupHolidayByKey: Map<string, { kind: string; label: string }>;
  sharedHolidays: Awaited<ReturnType<typeof loadSharedHolidayMapForDates>>;
  shiftById: Map<string, ShiftDetail>;
  overridesByKey: Map<string, OverrideRow>;
  cutiByUser: Map<string, Array<{ start: string; end: string }>>;
  localLeaveByKey: Map<string, LocalLeaveRow[]>;
  factsByKey: Map<string, ResolverSessionFacts>;
}

function scheduleKey(userId: string, workDate: string): string {
  return `${userId}:${workDate}`;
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
    scheduleSource: "legacy",
    obligation: "unknown",
    leave: "none",
    requiredIntervals: [],
  };
}

function buildUnresolvedSchedule(params: {
  workDate: string;
  membership: MembershipRow | null;
  groupVersion: GroupVersionRow | null;
}): ResolvedAttendanceSchedule {
  const { workDate, membership, groupVersion } = params;
  return {
    ...buildLegacySchedule(workDate),
    state: "unresolved_roster",
    groupMembershipId: membership?.id ?? null,
    groupId: membership?.groupId ?? null,
    groupCode: membership?.groupCode ?? null,
    groupName: membership?.groupName ?? null,
    groupVersionId: groupVersion?.id ?? null,
    scheduleType: (groupVersion?.scheduleType as AttendanceScheduleType) ?? null,
    allowedModes: (groupVersion?.allowedModes ?? [
      "wfo",
      "wfh",
      "dinas_luar",
    ]) as AttendanceMode[],
    requireWfoGps: groupVersion?.requireWfoGps ?? true,
    respectNationalHoliday: groupVersion?.respectNationalHoliday ?? false,
    respectCollectiveLeave: groupVersion?.respectCollectiveLeave ?? false,
    scheduleSource: "unresolved",
  };
}

function hydrateFromSnapshotRow(row: SnapshotRow): ResolvedAttendanceSchedule {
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
    scheduleSource: "snapshot",
    obligation:
      row.state === "scheduled"
        ? startsAt && endsAt
          ? "required"
          : "none"
        : row.state === "off" || row.state === "holiday"
          ? "none"
          : "unknown",
    leave: "none",
    requiredIntervals:
      row.state === "scheduled" && startsAt && endsAt
        ? [{ start: startsAt, end: endsAt }]
        : [],
  };
}

function applyHolidayRules(params: {
  workDate: string;
  baseState: "scheduled" | "off" | "unresolved_roster";
  groupHoliday: { kind: string; label: string } | null;
  sharedHoliday: ResolvedSharedHoliday;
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
 * Mengurangi `[start, end)` dengan satu atau lebih jendela izin parsial,
 * menghasilkan interval kewajiban tersisa (bisa lebih dari satu).
 */
function subtractLeaveWindows(
  start: Date,
  end: Date,
  windows: readonly PartialLeaveWindow[],
): AttendanceRequiredInterval[] {
  const clipped = windows
    .map((w) => ({
      start: new Date(Math.max(w.start.getTime(), start.getTime())),
      end: new Date(Math.min(w.end.getTime(), end.getTime())),
    }))
    .filter((w) => w.end.getTime() > w.start.getTime())
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  const merged: Array<{ start: Date; end: Date }> = [];
  for (const w of clipped) {
    const last = merged[merged.length - 1];
    if (last && w.start.getTime() <= last.end.getTime()) {
      if (w.end.getTime() > last.end.getTime()) last.end = w.end;
    } else {
      merged.push({ start: w.start, end: w.end });
    }
  }

  const result: AttendanceRequiredInterval[] = [];
  let cursor = start;
  for (const w of merged) {
    if (w.start.getTime() > cursor.getTime()) {
      result.push({ start: new Date(cursor), end: new Date(w.start) });
    }
    if (w.end.getTime() > cursor.getTime()) cursor = w.end;
  }
  if (cursor.getTime() < end.getTime()) {
    result.push({ start: new Date(cursor), end: new Date(end) });
  }
  return result;
}

/**
 * Menerapkan cuti/izin pada hasil jadwal: cuti approved / izin sehari penuh
 * menutup seluruh kewajiban (`obligation: none`, `leave: full`), sedangkan izin
 * parsial mengurangi `requiredIntervals` dan menandai `leave: partial`.
 */
function applyLeave(
  schedule: ResolvedAttendanceSchedule,
  leave: ResolverLeave,
): ResolvedAttendanceSchedule {
  const full = leave.full;
  const windows = full ? [] : leave.windows;
  const hasPartial = !full && windows.length > 0;

  let requiredIntervals: AttendanceRequiredInterval[] = [];
  if (
    !full &&
    schedule.state === "scheduled" &&
    schedule.startsAt &&
    schedule.endsAt
  ) {
    requiredIntervals = hasPartial
      ? subtractLeaveWindows(schedule.startsAt, schedule.endsAt, windows)
      : [{ start: schedule.startsAt, end: schedule.endsAt }];
  }

  let obligation: AttendanceObligation;
  if (full) {
    obligation = "none";
  } else if (schedule.state === "scheduled") {
    obligation = requiredIntervals.length > 0 ? "required" : "none";
  } else if (schedule.state === "off" || schedule.state === "holiday") {
    obligation = "none";
  } else {
    obligation = "unknown";
  }

  return {
    ...schedule,
    leave: full ? "full" : hasPartial ? "partial" : "none",
    obligation,
    requiredIntervals,
  };
}

function computeLeave(
  approvedFullDay: boolean,
  localLeave: LocalLeaveContext,
): ResolverLeave {
  if (approvedFullDay || localLeave.fullDayStatuses.length > 0) {
    return { full: true, windows: [] };
  }
  return { full: false, windows: localLeave.partialWindows };
}

function membershipCovers(m: MembershipRow, workDate: string): boolean {
  const fromOk = m.effectiveFrom == null || String(m.effectiveFrom) <= workDate;
  const toOk = m.effectiveTo == null || String(m.effectiveTo) > workDate;
  return fromOk && toOk;
}

function pickVersion(
  versions: readonly GroupVersionRow[],
  workDate: string,
): GroupVersionRow | null {
  let chosen: GroupVersionRow | null = null;
  for (const v of versions) {
    if (String(v.effectiveFrom) > workDate) continue;
    if (!chosen || String(v.effectiveFrom) > String(chosen.effectiveFrom)) {
      chosen = v;
    }
  }
  return chosen;
}

interface EvaluateDayParams {
  userId: string;
  workDate: string;
  now: Date;
  purpose: AttendanceSchedulePurpose;
  data: ResolverData;
}

function coveringMemberships(
  memberships: readonly MembershipRow[],
  workDate: string,
): MembershipRow[] {
  return memberships.filter((m) => membershipCovers(m, workDate));
}

function deriveSessionState(
  facts: ResolverSessionFacts,
  snapshot: SnapshotRow | null,
): "none" | "open" | "completed" {
  if (facts.checkOut.at || snapshot?.checkoutFinalizedAt) return "completed";
  if (facts.checkIn.at) return "open";
  return "none";
}

function decorateSnapshotSchedule(params: {
  snapshotSchedule: ResolvedAttendanceSchedule;
  snapshot: SnapshotRow;
  sessionState: "none" | "open" | "completed";
  liveSchedule: ResolvedAttendanceSchedule | null;
  currentLeave: AttendanceLeaveStatus;
}): ResolvedAttendanceSchedule {
  const { snapshotSchedule, snapshot, sessionState, liveSchedule, currentLeave } =
    params;
  const finalized = Boolean(snapshot.checkoutFinalizedAt);
  // Marker finalisasi terisi dengan expected null berarti sesi ditutup ketika
  // jadwal tidak punya akhir. Marker null (legacy) memakai fallback snapshot.
  const frozenExpected = finalized
    ? (snapshot.checkoutExpectedAt ?? null)
    : (snapshot.endsAt ?? null);
  const expectedAt =
    sessionState === "open" ? (liveSchedule?.endsAt ?? null) : frozenExpected;
  const expectedSource: NonNullable<
    ResolvedAttendanceSchedule["checkoutExpectedSource"]
  > =
    sessionState === "open"
      ? expectedAt
        ? "live"
        : "none"
      : finalized
        ? snapshot.checkoutExpectedAt
          ? "finalized"
          : "none"
        : expectedAt
          ? "snapshot_fallback"
          : "none";
  return {
    ...snapshotSchedule,
    sessionState,
    checkoutExpectedAt: expectedAt,
    checkoutFinalizedAt: snapshot.checkoutFinalizedAt ?? null,
    checkoutExpectedSource: expectedSource,
    membershipConflict: false,
    currentLeave,
    currentRequiredIntervals:
      liveSchedule?.requiredIntervals ?? snapshotSchedule.requiredIntervals,
  };
}

/**
 * Evaluator domain tunggal untuk single dan batch resolver. Menerapkan urutan
 * precedence: snapshot (purpose attendance) -> cohort/legacy -> membership ->
 * versi grup published -> fixed/roster -> libur bersama -> aturan grup ->
 * override individu -> cuti/izin.
 */
function evaluateScheduleDay(params: EvaluateDayParams): ResolvedAttendanceSchedule {
  const { userId, workDate, now, purpose, data } = params;
  const key = scheduleKey(userId, workDate);
  const approvedFullDay = hasApprovedFullDayLeave(
    data.cutiByUser.get(userId),
    workDate,
  );
  const localLeave = deriveLocalLeaveContext(
    data.localLeaveByKey.get(key) ?? [],
    workDate,
  );
  const currentLeave = computeLeave(approvedFullDay, localLeave);
  const facts = data.factsByKey.get(key) ?? EMPTY_SESSION_FACTS;

  // 1. Snapshot immutable menang untuk purpose `attendance`.
  if (purpose === "attendance") {
    const snapshot = data.snapshots.get(key);
    if (snapshot) {
      const snapshotSchedule = hydrateFromSnapshotRow(snapshot);
      const sessionState = deriveSessionState(facts, snapshot);
      const liveSchedule =
        sessionState === "open"
          ? evaluateScheduleDay({ ...params, purpose: "live" })
          : null;
      return decorateSnapshotSchedule({
        snapshotSchedule,
        snapshot,
        sessionState,
        liveSchedule,
        currentLeave: currentLeave.full
          ? "full"
          : currentLeave.windows.length > 0
            ? "partial"
            : "none",
      });
    }
  }

  const covering = coveringMemberships(
    data.membershipsByUser.get(userId) ?? [],
    workDate,
  );
  const featureEnabled = data.enabledUsers.has(userId);

  // 2. Legacy: cohort nonaktif atau tanpa membership.
  if (!featureEnabled || covering.length === 0) {
    const legacy = applyLeave(buildLegacySchedule(workDate), currentLeave);
    return {
      ...legacy,
      sessionState: deriveSessionState(facts, null),
      checkoutExpectedAt: legacy.endsAt ?? null,
      checkoutFinalizedAt: null,
      checkoutExpectedSource: legacy.endsAt ? "live" : "none",
      membershipConflict: false,
      currentLeave: legacy.leave,
      currentRequiredIntervals: legacy.requiredIntervals,
    };
  }

  // 2b. Overlap membership -> konflik eksplisit, bukan memilih terbaru diam-diam.
  if (covering.length > 1) {
    const unresolved = applyLeave(
      {
        ...buildUnresolvedSchedule({
          workDate,
          membership: null,
          groupVersion: null,
        }),
        scheduleSource: "unresolved",
        obligation: "unknown",
      },
      currentLeave,
    );
    return {
      ...unresolved,
      membershipConflict: true,
      sessionState: deriveSessionState(facts, null),
      checkoutExpectedAt: null,
      checkoutFinalizedAt: null,
      checkoutExpectedSource: "none",
      currentLeave: unresolved.leave,
      currentRequiredIntervals: [],
    };
  }

  const membership = covering[0]!;

  const groupVersion = pickVersion(
    data.versionsByGroup.get(membership.groupId) ?? [],
    workDate,
  );

  // 3. Managed tanpa versi grup published -> unresolved (bukan legacy).
  if (!groupVersion) {
    const unresolved = applyLeave(
      buildUnresolvedSchedule({ workDate, membership, groupVersion: null }),
      currentLeave,
    );
    return {
      ...unresolved,
      membershipConflict: false,
      sessionState: deriveSessionState(facts, null),
      checkoutExpectedAt: null,
      checkoutFinalizedAt: null,
      checkoutExpectedSource: "none",
      currentLeave: unresolved.leave,
      currentRequiredIntervals: [],
    };
  }

  const scheduleType = groupVersion.scheduleType as AttendanceScheduleType;
  let baseState: "scheduled" | "off" | "unresolved_roster" = "off";
  let shiftVersionId: string | null = null;

  if (scheduleType === "fixed") {
    const isoWeekday = getIsoWeekdayForJakartaDate(workDate);
    const fixed = data.fixedByVersionDay.get(`${groupVersion.id}:${isoWeekday}`);
    if (fixed?.shiftVersionId) {
      baseState = "scheduled";
      shiftVersionId = fixed.shiftVersionId;
    } else {
      baseState = "off";
    }
  } else {
    const rosterRow = data.rosterByKey.get(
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

  let shiftDetail = shiftVersionId
    ? (data.shiftById.get(shiftVersionId) ?? null)
    : null;

  // Shift version yang dirujuk tetapi hilang/terarsip -> unresolved di cohort managed.
  if (baseState === "scheduled" && !shiftDetail) {
    baseState = "unresolved_roster";
  }

  const baseInstants = shiftDetail
    ? computeShiftInstants(workDate, shiftDetail)
    : null;
  const freezeAt =
    baseInstants?.freezeAt ?? parseIsoDateTimeInJakarta(workDate, "00:00");

  const sharedHoliday = evaluateSharedHolidayFromLoaded(
    workDate,
    data.sharedHolidays,
    now.getTime() >= freezeAt.getTime() ? freezeAt : null,
  );

  const holidayDecision = applyHolidayRules({
    workDate,
    baseState,
    groupHoliday: data.groupHolidayByKey.get(`${membership.groupId}:${workDate}`) ?? null,
    sharedHoliday,
    respectNationalHoliday: groupVersion.respectNationalHoliday,
    respectCollectiveLeave: groupVersion.respectCollectiveLeave,
  });

  let finalState: ResolvedAttendanceSchedule["state"] = holidayDecision.finalState;
  let holidayLabel = holidayDecision.holidayLabel;
  let holidaySource = holidayDecision.holidaySource;
  let scheduleSource: AttendanceScheduleSource = "fixed";

  if (!holidayDecision.holidaySource) {
    if (holidayDecision.finalState === "unresolved_roster") {
      scheduleSource = "unresolved";
    } else {
      scheduleSource = scheduleType === "roster" ? "roster" : "fixed";
    }
  } else if (holidayDecision.holidaySource === "group_off") {
    scheduleSource = "group_holiday";
  } else if (
    holidayDecision.holidaySource === "national_holiday" ||
    holidayDecision.holidaySource === "cuti_bersama"
  ) {
    scheduleSource = "shared_holiday";
  } else {
    // working_override: sumber tetap mengikuti basis fixed/roster.
    scheduleSource = scheduleType === "roster" ? "roster" : "fixed";
  }

  // 4. Override individu menang atas hasil grup/libur.
  const override = data.overridesByKey.get(key) ?? null;
  if (override) {
    scheduleSource = "override";
    holidayLabel = null;
    holidaySource = null;
    if (override.kind === "off") {
      finalState = "off";
      shiftDetail = null;
    } else {
      const overrideShift = override.shiftVersionId
        ? (data.shiftById.get(override.shiftVersionId) ?? null)
        : null;
      if (!overrideShift) {
        finalState = "unresolved_roster";
        shiftDetail = null;
      } else {
        finalState = "scheduled";
        shiftDetail = overrideShift;
      }
    }
  }

  const shiftInstants = shiftDetail
    ? computeShiftInstants(workDate, shiftDetail)
    : null;
  const isScheduled = finalState === "scheduled" && shiftDetail !== null;

  const resolved: ResolvedAttendanceSchedule = {
    workDate,
    state: finalState,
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
    allowedModes: (groupVersion.allowedModes ?? [
      "wfo",
      "wfh",
      "dinas_luar",
    ]) as AttendanceMode[],
    requireWfoGps: groupVersion.requireWfoGps,
    respectNationalHoliday: groupVersion.respectNationalHoliday,
    respectCollectiveLeave: groupVersion.respectCollectiveLeave,
    locations: data.locationsByVersion.get(groupVersion.id) ?? [],
    holidayLabel,
    holidaySource,
    scheduleSource,
    obligation: "unknown",
    leave: "none",
    requiredIntervals: [],
  };

  const assessed = applyLeave(resolved, currentLeave);
  const sessionState = deriveSessionState(facts, null);
  return {
    ...assessed,
    sessionState,
    checkoutExpectedAt: assessed.endsAt ?? null,
    checkoutFinalizedAt: null,
    checkoutExpectedSource: assessed.endsAt ? "live" : "none",
    membershipConflict: false,
    currentLeave: assessed.leave,
    currentRequiredIntervals: assessed.requiredIntervals,
  };
}

function hasApprovedFullDayLeave(
  ranges: ReadonlyArray<{ start: string; end: string }> | undefined,
  workDate: string,
): boolean {
  if (!ranges) return false;
  return ranges.some((r) => r.start <= workDate && r.end >= workDate);
}

/**
 * Preload set-based seluruh data resolver untuk `(userIds x dates)`.
 * Satu rangkaian query untuk single maupun batch (tanpa N+1).
 */
async function loadResolverData(params: {
  userIds: readonly string[];
  dates: readonly string[];
  now: Date;
  purpose: AttendanceSchedulePurpose;
  executor: ScheduleExecutor;
  extraShiftVersionIds?: readonly string[];
  extraGroupIds?: readonly string[];
}): Promise<ResolverData> {
  const { userIds, dates, now, purpose, executor } = params;
  const data: ResolverData = {
    snapshots: new Map(),
    enabledUsers: new Set(),
    membershipsByUser: new Map(),
    versionsByGroup: new Map(),
    locationsByVersion: new Map(),
    fixedByVersionDay: new Map(),
    rosterByKey: new Map(),
    groupHolidayByKey: new Map(),
    sharedHolidays: { nationalByDate: new Map(), cutiBersamaByDate: new Map(), historyByKey: new Map() },
    shiftById: new Map(),
    overridesByKey: new Map(),
    cutiByUser: new Map(),
    localLeaveByKey: new Map(),
    factsByKey: new Map(),
  };

  const minDate = dates[0]!;
  const maxDate = dates[dates.length - 1]!;

  const [
    snapshotRows,
    enabledUsers,
    membershipRows,
    loadedHolidays,
    overrideRows,
    cutiRows,
    attendanceFactRows,
    correctionOverlayRows,
  ] = await Promise.all([
      purpose === "attendance"
        ? executor
            .select()
            .from(attendanceDaySnapshots)
            .where(
              and(
                inArray(attendanceDaySnapshots.userId, userIds),
                inArray(attendanceDaySnapshots.workDate, dates),
              ),
            )
        : Promise.resolve([] as SnapshotRow[]),
      filterUsersEnabledForFeature("attendance_management", userIds, executor),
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
            inArray(attendanceGroupMemberships.userId, userIds),
            lte(attendanceGroupMemberships.effectiveFrom, maxDate),
            or(
              isNull(attendanceGroupMemberships.effectiveTo),
              gte(attendanceGroupMemberships.effectiveTo, minDate),
            ),
          ),
        )
        .orderBy(desc(attendanceGroupMemberships.effectiveFrom)),
      loadSharedHolidayMapForDates(dates, executor),
      executor
        .select({
          userId: attendanceScheduleOverrides.userId,
          workDate: attendanceScheduleOverrides.workDate,
          kind: attendanceScheduleOverrides.kind,
          shiftVersionId: attendanceScheduleOverrides.shiftVersionId,
        })
        .from(attendanceScheduleOverrides)
        .where(
          and(
            inArray(attendanceScheduleOverrides.userId, userIds),
            inArray(attendanceScheduleOverrides.workDate, dates),
          ),
        ),
      executor
        .select({
          userId: pengajuanCuti.userId,
          tanggalMulai: pengajuanCuti.tanggalMulai,
          tanggalSelesai: pengajuanCuti.tanggalSelesai,
        })
        .from(pengajuanCuti)
        .where(
          and(
            inArray(pengajuanCuti.userId, userIds),
            eq(pengajuanCuti.status, "disetujui"),
            lte(pengajuanCuti.tanggalMulai, maxDate),
            gte(pengajuanCuti.tanggalSelesai, minDate),
          ),
        ),
      executor
        .select({
          id: absensiKaryawan.id,
          userId: absensiKaryawan.userId,
          tanggal: absensiKaryawan.tanggal,
          status: absensiKaryawan.status,
          sumber: absensiKaryawan.sumber,
          jamMasuk: absensiKaryawan.jamMasuk,
          jamPulang: absensiKaryawan.jamPulang,
        })
        .from(absensiKaryawan)
        .where(
          and(
            inArray(absensiKaryawan.userId, userIds),
            inArray(absensiKaryawan.tanggal, dates),
            inArray(absensiKaryawan.sumber, ["arka", "manual"]),
          ),
        ),
      executor
        .select({
          userId: attendanceCorrectionEffective.userId,
          workDate: attendanceCorrectionEffective.workDate,
          side: attendanceCorrectionEffective.side,
          correctedAt: attendanceCorrectionEffective.correctedAt,
          approvalEventId: attendanceCorrectionEffective.approvalEventId,
        })
        .from(attendanceCorrectionEffective)
        .where(
          and(
            inArray(attendanceCorrectionEffective.userId, userIds),
            inArray(attendanceCorrectionEffective.workDate, dates),
          ),
        ),
    ]);

  for (const snap of snapshotRows) {
    data.snapshots.set(scheduleKey(snap.userId, snap.workDate), snap);
  }
  for (const id of enabledUsers) data.enabledUsers.add(id);
  data.sharedHolidays = loadedHolidays;

  const groupIds = new Set<string>();
  for (const m of membershipRows) {
    const list = data.membershipsByUser.get(m.userId) ?? [];
    list.push(m as MembershipRow);
    data.membershipsByUser.set(m.userId, list);
    groupIds.add(m.groupId);
  }

  for (const row of overrideRows) {
    data.overridesByKey.set(scheduleKey(row.userId, row.workDate), {
      kind: row.kind,
      shiftVersionId: row.shiftVersionId,
    });
  }

  for (const c of cutiRows) {
    const list = data.cutiByUser.get(c.userId) ?? [];
    list.push({ start: c.tanggalMulai, end: c.tanggalSelesai });
    data.cutiByUser.set(c.userId, list);
  }

  const factsRowsByKey = new Map<
    string,
    Array<{
      status: string;
      sumber: string;
      jamMasuk: Date | null;
      jamPulang: Date | null;
    }>
  >();
  for (const row of attendanceFactRows) {
    if (!row.userId) continue;
    const key = scheduleKey(row.userId, row.tanggal);
    const list = factsRowsByKey.get(key) ?? [];
    list.push({
      status: row.status,
      sumber: row.sumber,
      jamMasuk: row.jamMasuk,
      jamPulang: row.jamPulang,
    });
    factsRowsByKey.set(key, list);
    if (row.status === "izin" || row.status === "sakit" || row.status === "cuti") {
      const leaveList = data.localLeaveByKey.get(key) ?? [];
      leaveList.push({
        status: row.status,
        jamMasuk: row.jamMasuk,
        jamPulang: row.jamPulang,
      });
      data.localLeaveByKey.set(key, leaveList);
    }
  }

  const overlayByKey = new Map<
    string,
    { in?: { at: Date }; out?: { at: Date } }
  >();
  for (const row of correctionOverlayRows) {
    const key = scheduleKey(row.userId, row.workDate);
    const overlay = overlayByKey.get(key) ?? {};
    overlay[row.side === "in" ? "in" : "out"] = { at: row.correctedAt };
    overlayByKey.set(key, overlay);
  }

  // Evidence sesi per sisi: approved correction -> ARKA -> manual.
  for (const userId of userIds) {
    for (const workDate of dates) {
      const key = scheduleKey(userId, workDate);
      const rows = factsRowsByKey.get(key) ?? [];
      const arka = rows.find((row) => row.sumber === "arka") ?? null;
      const manual = rows.find((row) => row.sumber === "manual") ?? null;
      const overlay = overlayByKey.get(key);
      const checkIn: ResolverSideFact = overlay?.in
        ? { at: overlay.in.at, source: "correction" }
        : arka?.jamMasuk
          ? { at: arka.jamMasuk, source: "arka" }
          : manual?.jamMasuk
            ? { at: manual.jamMasuk, source: "manual" }
            : { at: null, source: null };
      const checkOut: ResolverSideFact = overlay?.out
        ? { at: overlay.out.at, source: "correction" }
        : arka?.jamPulang
          ? { at: arka.jamPulang, source: "arka" }
          : manual?.jamPulang
            ? { at: manual.jamPulang, source: "manual" }
            : { at: null, source: null };
      data.factsByKey.set(key, { checkIn, checkOut });
    }
  }

  const groupIdList = Array.from(
    new Set([...groupIds, ...(params.extraGroupIds ?? [])].filter(Boolean)),
  );
  const [versionRows, groupHolidayRows, rosterRows] =
    groupIdList.length > 0
      ? await Promise.all([
          executor
            .select({
              id: attendanceGroupVersions.id,
              groupId: attendanceGroupVersions.groupId,
              effectiveFrom: attendanceGroupVersions.effectiveFrom,
              scheduleType: attendanceGroupVersions.scheduleType,
              allowedModes: attendanceGroupVersions.allowedModes,
              requireWfoGps: attendanceGroupVersions.requireWfoGps,
              respectNationalHoliday: attendanceGroupVersions.respectNationalHoliday,
              respectCollectiveLeave: attendanceGroupVersions.respectCollectiveLeave,
            })
            .from(attendanceGroupVersions)
            .where(
              and(
                inArray(attendanceGroupVersions.groupId, groupIdList),
                eq(attendanceGroupVersions.state, "published"),
                lte(attendanceGroupVersions.effectiveFrom, maxDate),
                // Batasi preload: versi baseline efektif di awal range + transisi
                // dalam range. Hindari membaca seluruh histori per grup.
                or(
                  gte(attendanceGroupVersions.effectiveFrom, minDate),
                  sql`${attendanceGroupVersions.effectiveFrom} = (
                    SELECT MAX(v2.effective_from) FROM attendance_group_versions v2
                    WHERE v2.group_id = ${attendanceGroupVersions.groupId}
                      AND v2.state = 'published'
                      AND v2.effective_from <= ${minDate}
                  )`,
                ),
              ),
            )
            .orderBy(desc(attendanceGroupVersions.effectiveFrom)),
          executor
            .select({
              groupId: attendanceGroupHolidays.groupId,
              workDate: attendanceGroupHolidays.workDate,
              kind: attendanceGroupHolidays.kind,
              label: attendanceGroupHolidays.label,
            })
            .from(attendanceGroupHolidays)
            .where(
              and(
                inArray(attendanceGroupHolidays.groupId, groupIdList),
                inArray(attendanceGroupHolidays.workDate, dates),
              ),
            ),
          executor
            .select({
              groupId: attendanceRosterDays.groupId,
              userId: attendanceRosterDays.userId,
              workDate: attendanceRosterDays.workDate,
              shiftVersionId: attendanceRosterDays.shiftVersionId,
            })
            .from(attendanceRosterDays)
            .where(
              and(
                inArray(attendanceRosterDays.groupId, groupIdList),
                inArray(attendanceRosterDays.userId, userIds),
                inArray(attendanceRosterDays.workDate, dates),
                eq(attendanceRosterDays.state, "published"),
              ),
            ),
        ])
      : [[], [], []];

  for (const v of versionRows) {
    const list = data.versionsByGroup.get(v.groupId) ?? [];
    list.push(v as GroupVersionRow);
    data.versionsByGroup.set(v.groupId, list);
  }
  for (const h of groupHolidayRows) {
    data.groupHolidayByKey.set(`${h.groupId}:${h.workDate}`, {
      kind: h.kind,
      label: h.label,
    });
  }
  for (const r of rosterRows) {
    data.rosterByKey.set(`${r.groupId}:${r.userId}:${r.workDate}`, {
      shiftVersionId: r.shiftVersionId,
    });
  }

  const versionIds = versionRows.map((v) => v.id);
  const [locationRows, fixedRows] =
    versionIds.length > 0
      ? await Promise.all([
          executor
            .select({
              groupVersionId: attendanceGroupLocations.groupVersionId,
              locationId: attendanceGroupLocations.locationId,
              label: attendanceGroupLocations.label,
              lat: attendanceGroupLocations.lat,
              lng: attendanceGroupLocations.lng,
              radiusMeter: attendanceGroupLocations.radiusMeter,
            })
            .from(attendanceGroupLocations)
            .where(inArray(attendanceGroupLocations.groupVersionId, versionIds)),
          executor
            .select({
              groupVersionId: attendanceFixedWeekdays.groupVersionId,
              isoWeekday: attendanceFixedWeekdays.isoWeekday,
              shiftVersionId: attendanceFixedWeekdays.shiftVersionId,
            })
            .from(attendanceFixedWeekdays)
            .where(inArray(attendanceFixedWeekdays.groupVersionId, versionIds)),
        ])
      : [[], []];

  for (const l of locationRows) {
    const list = data.locationsByVersion.get(l.groupVersionId) ?? [];
    list.push({
      locationId: l.locationId,
      label: l.label,
      lat: l.lat,
      lng: l.lng,
      radiusMeter: l.radiusMeter,
    });
    data.locationsByVersion.set(l.groupVersionId, list);
  }
  for (const f of fixedRows) {
    data.fixedByVersionDay.set(`${f.groupVersionId}:${f.isoWeekday}`, {
      shiftVersionId: f.shiftVersionId,
    });
  }

  const shiftVersionIds = Array.from(
    new Set(
      [
        ...fixedRows.map((f) => f.shiftVersionId),
        ...rosterRows.map((r) => r.shiftVersionId),
        ...overrideRows.map((o) => o.shiftVersionId),
        ...(params.extraShiftVersionIds ?? []),
      ].filter((id): id is string => Boolean(id)),
    ),
  );

  if (shiftVersionIds.length > 0) {
    const shiftVersionRows = await executor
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
      .where(inArray(attendanceShiftVersions.id, shiftVersionIds));

    for (const sv of shiftVersionRows) {
      data.shiftById.set(sv.id, {
        id: sv.id,
        code: sv.code,
        name: sv.name,
        startTime: normalizeTimeToHHmm(sv.startTime),
        endTime: normalizeTimeToHHmm(sv.endTime),
        endDayOffset: (sv.endDayOffset === 1 ? 1 : 0) as 0 | 1,
        lateToleranceMinutes: sv.lateToleranceMinutes,
      });
    }
  }

  return data;
}

function evaluateAll(params: {
  data: ResolverData;
  userIds: readonly string[];
  dates: readonly string[];
  now: Date;
  purpose: AttendanceSchedulePurpose;
}): Map<string, ResolvedAttendanceSchedule> {
  const result = new Map<string, ResolvedAttendanceSchedule>();
  for (const userId of params.userIds) {
    for (const workDate of params.dates) {
      result.set(
        scheduleKey(userId, workDate),
        evaluateScheduleDay({
          userId,
          workDate,
          now: params.now,
          purpose: params.purpose,
          data: params.data,
        }),
      );
    }
  }
  return result;
}

function assertCanonicalDates(dates: readonly string[]): void {
  for (const workDate of dates) {
    if (!isValidIsoDate(workDate)) {
      throw new Error(`Tanggal kerja tidak valid (YYYY-MM-DD WIB): ${workDate}`);
    }
  }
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
    purpose?: AttendanceSchedulePurpose;
  },
): Promise<ResolvedAttendanceSchedule> {
  const purpose = options?.purpose ?? "attendance";
  const result = await resolveAttendanceScheduleBatch({
    userIds: [userId],
    dates: [workDate],
    now: options?.now,
    executor: options?.executor,
    purpose,
  });
  return (
    result.get(scheduleKey(userId, workDate)) ?? buildLegacySchedule(workDate)
  );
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
  purpose?: AttendanceSchedulePurpose;
}): Promise<Map<string, ResolvedAttendanceSchedule>> {
  const executor = params.executor ?? db;
  const now = params.now ?? new Date();
  const purpose = params.purpose ?? "attendance";
  const uniqueUsers = Array.from(new Set(params.userIds.filter(Boolean)));
  const uniqueDates = Array.from(new Set(params.dates.filter(Boolean))).sort();
  const result = new Map<string, ResolvedAttendanceSchedule>();

  if (uniqueUsers.length === 0 || uniqueDates.length === 0) return result;

  assertCanonicalDates(uniqueDates);

  const data = await loadResolverData({
    userIds: uniqueUsers,
    dates: uniqueDates,
    now,
    purpose,
    executor,
  });

  return evaluateAll({
    data,
    userIds: uniqueUsers,
    dates: uniqueDates,
    now,
    purpose,
  });
}

export interface ScheduleOverrideMutation {
  userId: string;
  workDate: string;
  /** `null` menghapus override (revert ke precedence dasar). */
  kind: "work" | "off" | null;
  shiftVersionId: string | null;
}

/**
 * Resolusi read-only dengan override hipotetis di memori. Dipakai preview
 * Smart Validation untuk membandingkan nilai sebelum/sesudah tanpa menulis DB.
 * Selalu memakai `purpose: "live"` (snapshot tidak menutupi perubahan jadwal).
 */
export async function resolveAttendanceScheduleWithOverridePreview(params: {
  userIds: readonly string[];
  dates: readonly string[];
  overrideMutations: readonly ScheduleOverrideMutation[];
  now?: Date;
  executor?: ScheduleExecutor;
}): Promise<Map<string, ResolvedAttendanceSchedule>> {
  const executor = params.executor ?? db;
  const now = params.now ?? new Date();
  const uniqueUsers = Array.from(new Set(params.userIds.filter(Boolean)));
  const uniqueDates = Array.from(new Set(params.dates.filter(Boolean))).sort();

  if (uniqueUsers.length === 0 || uniqueDates.length === 0) {
    return new Map();
  }

  assertCanonicalDates(uniqueDates);

  const extraShiftVersionIds = params.overrideMutations
    .map((m) => m.shiftVersionId)
    .filter((id): id is string => Boolean(id));

  const data = await loadResolverData({
    userIds: uniqueUsers,
    dates: uniqueDates,
    now,
    purpose: "live",
    executor,
    extraShiftVersionIds,
  });

  for (const mutation of params.overrideMutations) {
    const key = scheduleKey(mutation.userId, mutation.workDate);
    if (mutation.kind === null) {
      data.overridesByKey.delete(key);
    } else {
      data.overridesByKey.set(key, {
        kind: mutation.kind,
        shiftVersionId: mutation.shiftVersionId,
      });
    }
  }

  return evaluateAll({
    data,
    userIds: uniqueUsers,
    dates: uniqueDates,
    now,
    purpose: "live",
  });
}


export interface AttendanceGroupVersionOverride {
  groupId: string;
  id: string;
  effectiveFrom: string;
  scheduleType: AttendanceScheduleType;
  allowedModes: AttendanceMode[] | null;
  requireWfoGps: boolean;
  respectNationalHoliday: boolean;
  respectCollectiveLeave: boolean;
  fixed: ReadonlyArray<{ isoWeekday: number; shiftVersionId: string | null }>;
  locations?: readonly AttendanceSnapshotLocation[];
  /** Hapus versi published lain pada `effectiveFrom` yang sama (supersede). */
  supersedeSameDate?: boolean;
}

export interface AttendanceMembershipPreviewRow {
  id: string;
  groupId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  groupCode: string | null;
  groupName: string | null;
}

export interface AttendanceResolverDataOverride {
  overrides?: readonly ScheduleOverrideMutation[];
  groupHolidays?: ReadonlyArray<{
    groupId: string;
    workDate: string;
    /** `null` menghapus libur grup. */
    kind: string | null;
    label?: string;
  }>;
  groupVersions?: readonly AttendanceGroupVersionOverride[];
  membershipReplacements?: ReadonlyArray<{
    userId: string;
    memberships: readonly AttendanceMembershipPreviewRow[];
  }>;
  rosterDays?: ReadonlyArray<{
    groupId: string;
    userId: string;
    workDate: string;
    shiftVersionId: string | null;
  }>;
}

/**
 * Resolusi read-only dengan mutasi data hipotetis (override, group version,
 * membership, group holiday, roster) di memori. Dipakai preview Smart
 * Validation grup dan dipakai bersama oleh seluruh jenis mutasi.
 */
export async function resolveAttendanceScheduleWithDataOverride(params: {
  userIds: readonly string[];
  dates: readonly string[];
  override: AttendanceResolverDataOverride;
  now?: Date;
  executor?: ScheduleExecutor;
}): Promise<Map<string, ResolvedAttendanceSchedule>> {
  const executor = params.executor ?? db;
  const now = params.now ?? new Date();
  const uniqueUsers = Array.from(new Set(params.userIds.filter(Boolean)));
  const uniqueDates = Array.from(new Set(params.dates.filter(Boolean))).sort();
  if (uniqueUsers.length === 0 || uniqueDates.length === 0) return new Map();
  assertCanonicalDates(uniqueDates);

  const extraGroupIds = [
    ...(params.override.groupVersions ?? []).map((v) => v.groupId),
    ...(params.override.membershipReplacements ?? []).flatMap((m) =>
      m.memberships.map((x) => x.groupId),
    ),
  ];
  const extraShiftVersionIds = [
    ...(params.override.groupVersions ?? []).flatMap((v) =>
      v.fixed.map((f) => f.shiftVersionId),
    ),
    ...(params.override.rosterDays ?? []).map((r) => r.shiftVersionId),
  ].filter((id): id is string => Boolean(id));

  const data = await loadResolverData({
    userIds: uniqueUsers,
    dates: uniqueDates,
    now,
    purpose: "live",
    executor,
    extraGroupIds,
    extraShiftVersionIds,
  });

  for (const mutation of params.override.overrides ?? []) {
    const key = scheduleKey(mutation.userId, mutation.workDate);
    if (mutation.kind === null) data.overridesByKey.delete(key);
    else
      data.overridesByKey.set(key, {
        kind: mutation.kind,
        shiftVersionId: mutation.shiftVersionId,
      });
  }

  for (const holiday of params.override.groupHolidays ?? []) {
    const key = `${holiday.groupId}:${holiday.workDate}`;
    if (holiday.kind === null) data.groupHolidayByKey.delete(key);
    else
      data.groupHolidayByKey.set(key, {
        kind: holiday.kind,
        label: holiday.label ?? "Override",
      });
  }

  for (const version of params.override.groupVersions ?? []) {
    const existing = data.versionsByGroup.get(version.groupId) ?? [];
    const retained = existing.filter(
      (row) =>
        row.id !== version.id &&
        !(version.supersedeSameDate && String(row.effectiveFrom) === version.effectiveFrom),
    );
    const row: GroupVersionRow = {
      id: version.id,
      groupId: version.groupId,
      effectiveFrom: version.effectiveFrom,
      scheduleType: version.scheduleType,
      allowedModes: version.allowedModes,
      requireWfoGps: version.requireWfoGps,
      respectNationalHoliday: version.respectNationalHoliday,
      respectCollectiveLeave: version.respectCollectiveLeave,
    };
    data.versionsByGroup.set(version.groupId, [...retained, row]);
    for (const fixed of version.fixed) {
      data.fixedByVersionDay.set(`${version.id}:${fixed.isoWeekday}`, {
        shiftVersionId: fixed.shiftVersionId,
      });
    }
    data.locationsByVersion.set(version.id, [...(version.locations ?? [])]);
  }

  for (const replacement of params.override.membershipReplacements ?? []) {
    data.membershipsByUser.set(
      replacement.userId,
      replacement.memberships.map((row) => ({
        id: row.id,
        userId: replacement.userId,
        groupId: row.groupId,
        effectiveFrom: row.effectiveFrom,
        effectiveTo: row.effectiveTo,
        groupCode: row.groupCode,
        groupName: row.groupName,
      })),
    );
  }

  for (const roster of params.override.rosterDays ?? []) {
    data.rosterByKey.set(
      `${roster.groupId}:${roster.userId}:${roster.workDate}`,
      { shiftVersionId: roster.shiftVersionId },
    );
  }

  return evaluateAll({
    data,
    userIds: uniqueUsers,
    dates: uniqueDates,
    now,
    purpose: "live",
  });
}
