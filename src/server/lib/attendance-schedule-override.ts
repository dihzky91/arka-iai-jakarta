import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  absensiKaryawan,
  attendanceDaySnapshots,
  attendanceGroupHolidays,
  attendanceGroupMemberships,
  attendanceGroupVersions,
  attendanceScheduleOverrides,
  attendanceShifts,
  attendanceShiftVersions,
  cutiBersama,
  nationalHolidays,
  pengajuanCuti,
  users,
} from "@/server/db/schema";
import {
  acquireAttendanceDayLock,
  resolveAttendanceScheduleWithOverridePreview,
  type ResolvedAttendanceSchedule,
  type ScheduleExecutor,
  type ScheduleOverrideMutation,
} from "@/server/lib/attendance-schedule";
import { doShiftIntervalsOverlap } from "@/lib/absensi-utils";
import { addDaysToIsoDate } from "@/lib/utils";
import { writeAuditLog } from "@/server/lib/audit";
import { markAttendanceReminderScopeDirty } from "@/server/lib/attendance-reminders";

export type ScheduleOverrideMode = "work" | "off" | "revert" | "replacement";

export type ScheduleOverrideErrorCode =
  | "INVALID_INPUT"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "SCHEDULE_CONFLICT"
  | "PREVIEW_STALE"
  | "CONFIRMATION_REQUIRED"
  | "RETRYABLE_CONFLICT";

export interface ScheduleOverrideIntent {
  mode: ScheduleOverrideMode;
  userIds: readonly string[];
  workDate: string;
  shiftVersionId?: string | null;
  replacementWorkDate?: string | null;
  replacementShiftVersionId?: string | null;
  reason: string;
}

export interface ScheduleProjection {
  userId: string;
  workDate: string;
  state: ResolvedAttendanceSchedule["state"];
  scheduleSource: ResolvedAttendanceSchedule["scheduleSource"];
  obligation: ResolvedAttendanceSchedule["obligation"];
  leave: ResolvedAttendanceSchedule["leave"];
  groupVersionId: string | null;
  shiftVersionId: string | null;
  startTime: string | null;
  endTime: string | null;
  endDayOffset: 0 | 1 | null;
  startsAt: string | null;
  endsAt: string | null;
  checkoutExpectedAt: string | null;
  holidaySource: ResolvedAttendanceSchedule["holidaySource"];
}

export interface ScheduleOverrideAffectedRow {
  userId: string;
  workDate: string;
  before: ScheduleProjection;
  after: ScheduleProjection;
  hasOpenSession: boolean;
  hasCompletedSession: boolean;
  checkInAt: string | null;
  checkOutAt: string | null;
  requiresConfirmation: boolean;
  confirmationReason: string | null;
}

export interface ScheduleOverridePreview {
  token: string;
  expiresAt: string;
  intent: {
    mode: ScheduleOverrideMode;
    userIds: string[];
    workDate: string;
    shiftVersionId: string | null;
    replacementWorkDate: string | null;
    replacementShiftVersionId: string | null;
    reason: string;
  };
  intentHash: string;
  fingerprint: string;
  affected: ScheduleOverrideAffectedRow[];
  requiresConfirmation: boolean;
}

export type ScheduleOverrideResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: ScheduleOverrideErrorCode; error: string };

type Pair = { userId: string; workDate: string };

interface AbsensiFactRow {
  id: string;
  userId: string | null;
  tanggal: string;
  jamMasuk: Date | null;
  jamPulang: Date | null;
  keterlambatanMenit: number | null;
  status: string;
}

const PREVIEW_TTL_MS = 15 * 60 * 1000;

function previewSecret(): string {
  return (
    process.env.ATTENDANCE_PREVIEW_SECRET ||
    process.env.BETTER_AUTH_SECRET ||
    "arka-c1-preview-dev-secret"
  );
}

function pairKey(pair: Pair): string {
  return `${pair.userId}:${pair.workDate}`;
}

function canonicalIntent(intent: ScheduleOverrideIntent) {
  return {
    mode: intent.mode,
    userIds: Array.from(new Set(intent.userIds.filter(Boolean))).sort(),
    workDate: intent.workDate,
    shiftVersionId: intent.shiftVersionId ?? null,
    replacementWorkDate: intent.replacementWorkDate ?? null,
    replacementShiftVersionId: intent.replacementShiftVersionId ?? null,
    reason: intent.reason.trim(),
  };
}

export function hashScheduleOverrideIntent(
  intent: ScheduleOverrideIntent,
): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalIntent(intent)))
    .digest("hex");
}

export function affectedPairs(intent: ScheduleOverrideIntent): Pair[] {
  const canonical = canonicalIntent(intent);
  const dates: string[] = [canonical.workDate];
  if (canonical.mode === "replacement" && canonical.replacementWorkDate) {
    dates.push(canonical.replacementWorkDate);
  }
  const pairs: Pair[] = [];
  for (const userId of canonical.userIds) {
    for (const workDate of dates) {
      pairs.push({ userId, workDate });
    }
  }
  return pairs;
}

export function overrideMutations(
  intent: ScheduleOverrideIntent,
): ScheduleOverrideMutation[] {
  const canonical = canonicalIntent(intent);
  const mutations: ScheduleOverrideMutation[] = [];
  for (const userId of canonical.userIds) {
    if (canonical.mode === "revert") {
      mutations.push({
        userId,
        workDate: canonical.workDate,
        kind: null,
        shiftVersionId: null,
      });
    } else if (canonical.mode === "off") {
      mutations.push({
        userId,
        workDate: canonical.workDate,
        kind: "off",
        shiftVersionId: null,
      });
    } else if (canonical.mode === "work") {
      mutations.push({
        userId,
        workDate: canonical.workDate,
        kind: "work",
        shiftVersionId: canonical.shiftVersionId,
      });
    } else if (canonical.mode === "replacement") {
      mutations.push({
        userId,
        workDate: canonical.workDate,
        kind: "off",
        shiftVersionId: null,
      });
      if (canonical.replacementWorkDate) {
        mutations.push({
          userId,
          workDate: canonical.replacementWorkDate,
          kind: "work",
          shiftVersionId: canonical.replacementShiftVersionId,
        });
      }
    }
  }
  return mutations;
}

function paddedDates(pairs: readonly Pair[]): string[] {
  const dates = new Set<string>();
  for (const pair of pairs) {
    dates.add(addDaysToIsoDate(pair.workDate, -1));
    dates.add(pair.workDate);
    dates.add(addDaysToIsoDate(pair.workDate, 1));
  }
  return Array.from(dates).sort();
}

function toProjection(
  schedule: ResolvedAttendanceSchedule,
): ScheduleProjection {
  return {
    userId: "",
    workDate: schedule.workDate,
    state: schedule.state,
    scheduleSource: schedule.scheduleSource,
    obligation: schedule.obligation,
    leave: schedule.leave,
    groupVersionId: schedule.groupVersionId,
    shiftVersionId: schedule.shiftVersionId,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    endDayOffset: schedule.endDayOffset,
    startsAt: schedule.startsAt ? schedule.startsAt.toISOString() : null,
    endsAt: schedule.endsAt ? schedule.endsAt.toISOString() : null,
    checkoutExpectedAt: schedule.endsAt
      ? schedule.endsAt.toISOString()
      : null,
    holidaySource: schedule.holidaySource,
  };
}

async function resolveBeforeAfter(params: {
  executor: ScheduleExecutor;
  intent: ScheduleOverrideIntent;
  now: Date;
}): Promise<{
  before: Map<string, ResolvedAttendanceSchedule>;
  after: Map<string, ResolvedAttendanceSchedule>;
  dates: string[];
}> {
  const pairs = affectedPairs(params.intent);
  const dates = paddedDates(pairs);
  const userIds = canonicalIntent(params.intent).userIds;
  const [before, after] = await Promise.all([
    resolveAttendanceScheduleWithOverridePreview({
      userIds,
      dates,
      overrideMutations: [],
      now: params.now,
      executor: params.executor,
    }),
    resolveAttendanceScheduleWithOverridePreview({
      userIds,
      dates,
      overrideMutations: overrideMutations(params.intent),
      now: params.now,
      executor: params.executor,
    }),
  ]);
  return { before, after, dates };
}

async function loadFacts(
  executor: ScheduleExecutor,
  pairs: readonly Pair[],
): Promise<{
  factsByKey: Map<string, AbsensiFactRow>;
  snapshotsByKey: Map<
    string,
    {
      id: string;
      state: string;
      startsAt: Date | null;
      endsAt: Date | null;
      checkoutExpectedAt: Date | null;
      checkoutFinalizedAt: Date | null;
    }
  >;
}> {
  const userIds = Array.from(new Set(pairs.map((p) => p.userId)));
  const dates = Array.from(new Set(pairs.map((p) => p.workDate)));
  const [factRows, snapshotRows] = await Promise.all([
    executor
      .select({
        id: absensiKaryawan.id,
        userId: absensiKaryawan.userId,
        tanggal: absensiKaryawan.tanggal,
        jamMasuk: absensiKaryawan.jamMasuk,
        jamPulang: absensiKaryawan.jamPulang,
        keterlambatanMenit: absensiKaryawan.keterlambatanMenit,
        status: absensiKaryawan.status,
      })
      .from(absensiKaryawan)
      .where(
        and(
          inArray(absensiKaryawan.userId, userIds),
          inArray(absensiKaryawan.tanggal, dates),
          eq(absensiKaryawan.sumber, "arka"),
        ),
      ),
    executor
      .select({
        id: attendanceDaySnapshots.id,
        userId: attendanceDaySnapshots.userId,
        workDate: attendanceDaySnapshots.workDate,
        state: attendanceDaySnapshots.state,
        startsAt: attendanceDaySnapshots.startsAt,
        endsAt: attendanceDaySnapshots.endsAt,
        checkoutExpectedAt: attendanceDaySnapshots.checkoutExpectedAt,
        checkoutFinalizedAt: attendanceDaySnapshots.checkoutFinalizedAt,
      })
      .from(attendanceDaySnapshots)
      .where(
        and(
          inArray(attendanceDaySnapshots.userId, userIds),
          inArray(attendanceDaySnapshots.workDate, dates),
        ),
      ),
  ]);

  const factsByKey = new Map<string, AbsensiFactRow>();
  for (const row of factRows) {
    if (!row.userId) continue;
    factsByKey.set(pairKey({ userId: row.userId, workDate: row.tanggal }), row);
  }
  const snapshotsByKey = new Map<
    string,
    {
      id: string;
      state: string;
      startsAt: Date | null;
      endsAt: Date | null;
      checkoutExpectedAt: Date | null;
      checkoutFinalizedAt: Date | null;
    }
  >();
  for (const row of snapshotRows) {
    snapshotsByKey.set(
      pairKey({ userId: row.userId, workDate: row.workDate }),
      row,
    );
  }
  return { factsByKey, snapshotsByKey };
}

function buildImpact(params: {
  pairs: readonly Pair[];
  before: Map<string, ResolvedAttendanceSchedule>;
  after: Map<string, ResolvedAttendanceSchedule>;
  factsByKey: Map<string, AbsensiFactRow>;
  snapshotsByKey: Map<string, { checkoutFinalizedAt: Date | null }>;
}): ScheduleOverrideAffectedRow[] {
  const { pairs, before, after, factsByKey, snapshotsByKey } = params;
  const rows: ScheduleOverrideAffectedRow[] = [];
  for (const pair of pairs) {
    const key = pairKey(pair);
    const beforeSchedule = before.get(key);
    const afterSchedule = after.get(key);
    if (!beforeSchedule || !afterSchedule) continue;

    const fact = factsByKey.get(key) ?? null;
    const snapshot = snapshotsByKey.get(key) ?? null;
    const checkInAt = fact?.jamMasuk ?? null;
    const checkOutAt = fact?.jamPulang ?? null;
    const isFinalized =
      Boolean(snapshot?.checkoutFinalizedAt) || Boolean(checkOutAt);
    const hasOpenSession = Boolean(checkInAt) && !checkOutAt && !isFinalized;
    const hasCompletedSession = Boolean(checkInAt) && (Boolean(checkOutAt) || isFinalized);

    let requiresConfirmation = false;
    let confirmationReason: string | null = null;
    if (checkInAt) {
      const afterEnds = afterSchedule.endsAt;
      if (
        afterSchedule.state !== "scheduled" ||
        !afterEnds ||
        afterEnds.getTime() <= checkInAt.getTime()
      ) {
        requiresConfirmation = true;
        confirmationReason =
          afterSchedule.state !== "scheduled" || !afterEnds
            ? "SCHEDULE_BECOMES_OFF_OR_NO_END"
            : "CHECKOUT_BEFORE_OR_EQUAL_CLOCK_IN";
      }
    }

    const beforeProjection = toProjection(beforeSchedule);
    beforeProjection.userId = pair.userId;
    const afterProjection = toProjection(afterSchedule);
    afterProjection.userId = pair.userId;

    rows.push({
      userId: pair.userId,
      workDate: pair.workDate,
      before: beforeProjection,
      after: afterProjection,
      hasOpenSession,
      hasCompletedSession,
      checkInAt: checkInAt ? checkInAt.toISOString() : null,
      checkOutAt: checkOutAt ? checkOutAt.toISOString() : null,
      requiresConfirmation,
      confirmationReason,
    });
  }
  return rows;
}

interface ReadBasisInput {
  actorUserId: string;
  intentHash: string;
  pairs: readonly Pair[];
  before: Map<string, ResolvedAttendanceSchedule>;
  factsByKey: Map<string, AbsensiFactRow>;
  executor: ScheduleExecutor;
}

/**
 * Membangun basis baca kanonik yang menjadi sidik jari preview. Mencakup versi
 * grup/shift, membership, override, libur/cuti yang berpengaruh, snapshot, serta
 * jam aktual yang relevan.
 */
async function buildFingerprint(
  input: ReadBasisInput,
): Promise<string> {
  const { actorUserId, intentHash, pairs, before, factsByKey, executor } = input;
  const userIds = Array.from(new Set(pairs.map((p) => p.userId))).sort();
  const dates = Array.from(new Set(pairs.map((p) => p.workDate))).sort();
  const sortedPairs = [...pairs].sort((a, b) =>
    pairKey(a) < pairKey(b) ? -1 : pairKey(a) > pairKey(b) ? 1 : 0,
  );

  const [
    overrideRows,
    membershipRows,
    snapshotRows,
    cutiRows,
    localLeaveRows,
    nationalRows,
    cutiBersamaRows,
  ] = await Promise.all([
    executor
      .select({
        userId: attendanceScheduleOverrides.userId,
        workDate: attendanceScheduleOverrides.workDate,
        kind: attendanceScheduleOverrides.kind,
        shiftVersionId: attendanceScheduleOverrides.shiftVersionId,
        updatedAt: attendanceScheduleOverrides.updatedAt,
      })
      .from(attendanceScheduleOverrides)
      .where(
        and(
          inArray(attendanceScheduleOverrides.userId, userIds),
          inArray(attendanceScheduleOverrides.workDate, dates),
        ),
      )
      .orderBy(attendanceScheduleOverrides.userId, attendanceScheduleOverrides.workDate),
    executor
      .select({
        id: attendanceGroupMemberships.id,
        userId: attendanceGroupMemberships.userId,
        groupId: attendanceGroupMemberships.groupId,
        effectiveFrom: attendanceGroupMemberships.effectiveFrom,
        effectiveTo: attendanceGroupMemberships.effectiveTo,
      })
      .from(attendanceGroupMemberships)
      .where(inArray(attendanceGroupMemberships.userId, userIds))
      .orderBy(attendanceGroupMemberships.userId, attendanceGroupMemberships.effectiveFrom),
    executor
      .select({
        id: attendanceDaySnapshots.id,
        userId: attendanceDaySnapshots.userId,
        workDate: attendanceDaySnapshots.workDate,
        state: attendanceDaySnapshots.state,
        startsAt: attendanceDaySnapshots.startsAt,
        endsAt: attendanceDaySnapshots.endsAt,
        checkoutExpectedAt: attendanceDaySnapshots.checkoutExpectedAt,
        checkoutFinalizedAt: attendanceDaySnapshots.checkoutFinalizedAt,
      })
      .from(attendanceDaySnapshots)
      .where(
        and(
          inArray(attendanceDaySnapshots.userId, userIds),
          inArray(attendanceDaySnapshots.workDate, dates),
        ),
      )
      .orderBy(attendanceDaySnapshots.userId, attendanceDaySnapshots.workDate),
    executor
      .select({
        id: pengajuanCuti.id,
        userId: pengajuanCuti.userId,
        tanggalMulai: pengajuanCuti.tanggalMulai,
        tanggalSelesai: pengajuanCuti.tanggalSelesai,
      })
      .from(pengajuanCuti)
      .where(
        and(
          inArray(pengajuanCuti.userId, userIds),
          eq(pengajuanCuti.status, "disetujui"),
        ),
      )
      .orderBy(pengajuanCuti.userId, pengajuanCuti.tanggalMulai),
    executor
      .select({
        id: absensiKaryawan.id,
        userId: absensiKaryawan.userId,
        tanggal: absensiKaryawan.tanggal,
        status: absensiKaryawan.status,
        jamMasuk: absensiKaryawan.jamMasuk,
        jamPulang: absensiKaryawan.jamPulang,
      })
      .from(absensiKaryawan)
      .where(
        and(
          inArray(absensiKaryawan.userId, userIds),
          inArray(absensiKaryawan.tanggal, dates),
          inArray(absensiKaryawan.status, ["izin", "sakit", "cuti"]),
        ),
      )
      .orderBy(absensiKaryawan.userId, absensiKaryawan.tanggal),
    executor
      .select({
        date: nationalHolidays.date,
        name: nationalHolidays.name,
      })
      .from(nationalHolidays)
      .where(inArray(nationalHolidays.date, dates))
      .orderBy(nationalHolidays.date),
    executor
      .select({
        tanggal: cutiBersama.tanggal,
        keterangan: cutiBersama.keterangan,
      })
      .from(cutiBersama)
      .where(inArray(cutiBersama.tanggal, dates))
      .orderBy(cutiBersama.tanggal),
  ]);

  const groupIds = Array.from(new Set(membershipRows.map((m) => m.groupId))).sort();
  const [versionRows, groupHolidayRows] =
    groupIds.length > 0
      ? await Promise.all([
          executor
            .select({
              id: attendanceGroupVersions.id,
              groupId: attendanceGroupVersions.groupId,
              effectiveFrom: attendanceGroupVersions.effectiveFrom,
              state: attendanceGroupVersions.state,
              scheduleType: attendanceGroupVersions.scheduleType,
            })
            .from(attendanceGroupVersions)
            .where(inArray(attendanceGroupVersions.groupId, groupIds))
            .orderBy(attendanceGroupVersions.groupId, attendanceGroupVersions.effectiveFrom),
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
                inArray(attendanceGroupHolidays.groupId, groupIds),
                inArray(attendanceGroupHolidays.workDate, dates),
              ),
            )
            .orderBy(attendanceGroupHolidays.groupId, attendanceGroupHolidays.workDate),
        ])
      : [[], []];

  const shiftVersionIds = Array.from(
    new Set(
      [
        ...Array.from(before.values()).map((s) => s.shiftVersionId),
        ...overrideRows.map((o) => o.shiftVersionId),
      ].filter((id): id is string => Boolean(id)),
    ),
  ).sort();
  const shiftVersionRows =
    shiftVersionIds.length > 0
      ? await executor
          .select({
            id: attendanceShiftVersions.id,
            shiftId: attendanceShiftVersions.shiftId,
            version: attendanceShiftVersions.version,
            startTime: attendanceShiftVersions.startTime,
            endTime: attendanceShiftVersions.endTime,
            endDayOffset: attendanceShiftVersions.endDayOffset,
            lateToleranceMinutes: attendanceShiftVersions.lateToleranceMinutes,
          })
          .from(attendanceShiftVersions)
          .where(inArray(attendanceShiftVersions.id, shiftVersionIds))
          .orderBy(attendanceShiftVersions.id)
      : [];

  const iso = (d: Date | null) => (d ? d.toISOString() : null);

  const canonical = {
    actorUserId,
    intentHash,
    pairs: sortedPairs.map(pairKey),
    schedules: sortedPairs.map((pair) => {
      const schedule = before.get(pairKey(pair));
      return schedule
        ? {
            key: pairKey(pair),
            state: schedule.state,
            scheduleSource: schedule.scheduleSource,
            groupVersionId: schedule.groupVersionId,
            shiftVersionId: schedule.shiftVersionId,
            startsAt: iso(schedule.startsAt),
            endsAt: iso(schedule.endsAt),
            holidaySource: schedule.holidaySource,
            obligation: schedule.obligation,
            leave: schedule.leave,
            requiredIntervals: schedule.requiredIntervals.map((i) => ({
              start: i.start.toISOString(),
              end: i.end.toISOString(),
            })),
          }
        : { key: pairKey(pair), missing: true };
    }),
    overrides: overrideRows.map((row) => ({
      userId: row.userId,
      workDate: row.workDate,
      kind: row.kind,
      shiftVersionId: row.shiftVersionId,
      updatedAt: iso(row.updatedAt),
    })),
    memberships: membershipRows.map((row) => ({
      id: row.id,
      userId: row.userId,
      groupId: row.groupId,
      effectiveFrom: row.effectiveFrom,
      effectiveTo: row.effectiveTo,
    })),
    groupVersions: versionRows.map((row) => ({
      id: row.id,
      groupId: row.groupId,
      effectiveFrom: row.effectiveFrom,
      state: row.state,
      scheduleType: row.scheduleType,
    })),
    shiftVersions: shiftVersionRows.map((row) => ({
      id: row.id,
      shiftId: row.shiftId,
      version: row.version,
      startTime: row.startTime,
      endTime: row.endTime,
      endDayOffset: row.endDayOffset,
      lateToleranceMinutes: row.lateToleranceMinutes,
    })),
    snapshots: snapshotRows.map((row) => ({
      id: row.id,
      userId: row.userId,
      workDate: row.workDate,
      state: row.state,
      startsAt: iso(row.startsAt),
      endsAt: iso(row.endsAt),
      checkoutExpectedAt: iso(row.checkoutExpectedAt),
      checkoutFinalizedAt: iso(row.checkoutFinalizedAt),
    })),
    facts: [...factsByKey.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([key, fact]) => ({
        key,
        id: fact.id,
        jamMasuk: iso(fact.jamMasuk),
        jamPulang: iso(fact.jamPulang),
        keterlambatanMenit: fact.keterlambatanMenit,
        status: fact.status,
      })),
    approvedCuti: cutiRows.map((row) => ({
      id: row.id,
      userId: row.userId,
      tanggalMulai: row.tanggalMulai,
      tanggalSelesai: row.tanggalSelesai,
    })),
    localLeave: localLeaveRows.map((row) => ({
      id: row.id,
      userId: row.userId,
      tanggal: row.tanggal,
      status: row.status,
      jamMasuk: iso(row.jamMasuk),
      jamPulang: iso(row.jamPulang),
    })),
    nationalHolidays: nationalRows.map((row) => ({
      date: row.date,
      name: row.name,
    })),
    cutiBersama: cutiBersamaRows.map((row) => ({
      tanggal: row.tanggal,
      keterangan: row.keterangan,
    })),
    groupHolidays: groupHolidayRows.map((row) => ({
      groupId: row.groupId,
      workDate: row.workDate,
      kind: row.kind,
      label: row.label,
    })),
  };

  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

interface TokenPayload {
  v: 1;
  actor: string;
  intentHash: string;
  fingerprint: string;
  pairs: string[];
  exp: number;
}

function signPreviewToken(payload: TokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", previewSecret())
    .update(body)
    .digest("base64url");
  return `${body}.${signature}`;
}

function verifyPreviewToken(token: string): TokenPayload | null {
  if (typeof token !== "string") return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = createHmac("sha256", previewSecret()).update(body).digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (provided.length !== expected.length) return null;
  if (!timingSafeEqual(provided, expected)) return null;
  let payload: TokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (payload.v !== 1) return null;
  return payload;
}

async function validateOverridePrerequisites(params: {
  executor: ScheduleExecutor;
  intent: ScheduleOverrideIntent;
}): Promise<{ ok: true } | { ok: false; code: ScheduleOverrideErrorCode; error: string }> {
  const canonical = canonicalIntent(params.intent);
  const userIds = canonical.userIds;
  if (userIds.length === 0) {
    return { ok: false, code: "INVALID_INPUT", error: "Pilih minimal satu pegawai." };
  }

  const existingUsers = await params.executor
    .select({ id: users.id, isActive: users.isActive })
    .from(users)
    .where(inArray(users.id, userIds));
  const activeIds = new Set(
    existingUsers.filter((u) => u.isActive).map((u) => u.id),
  );
  const missing = userIds.filter((id) => !activeIds.has(id));
  if (missing.length > 0) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: `Pegawai tidak ditemukan atau nonaktif: ${missing.join(", ")}.`,
    };
  }

  const workDates: string[] = [];
  if (
    canonical.mode === "work" ||
    canonical.mode === "off" ||
    canonical.mode === "revert"
  ) {
    workDates.push(canonical.workDate);
  }
  if (canonical.mode === "replacement" && canonical.replacementWorkDate) {
    workDates.push(canonical.workDate, canonical.replacementWorkDate);
  }

  const workShiftIds: string[] = [];
  if (canonical.mode === "work" && canonical.shiftVersionId) {
    workShiftIds.push(canonical.shiftVersionId);
  }
  if (canonical.mode === "replacement" && canonical.replacementShiftVersionId) {
    workShiftIds.push(canonical.replacementShiftVersionId);
  }
  if (
    (canonical.mode === "work" && !canonical.shiftVersionId) ||
    (canonical.mode === "replacement" &&
      (!canonical.replacementWorkDate || !canonical.replacementShiftVersionId))
  ) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      error: "Override kerja/hari pengganti wajib menyertakan shift dan tanggal pengganti.",
    };
  }

  if (workShiftIds.length > 0) {
    const shiftRows = await params.executor
      .select({
        id: attendanceShiftVersions.id,
        archivedAt: attendanceShifts.archivedAt,
      })
      .from(attendanceShiftVersions)
      .innerJoin(
        attendanceShifts,
        eq(attendanceShifts.id, attendanceShiftVersions.shiftId),
      )
      .where(inArray(attendanceShiftVersions.id, workShiftIds));
    const available = new Set(
      shiftRows.filter((s) => s.archivedAt === null).map((s) => s.id),
    );
    const unavailable = workShiftIds.filter((id) => !available.has(id));
    if (unavailable.length > 0) {
      return {
        ok: false,
        code: "SCHEDULE_CONFLICT",
        error: `Shift tidak ditemukan atau diarsipkan: ${unavailable.join(", ")}.`,
      };
    }
  }

  // Work override mewarisi policy grup efektif: butuh membership & grup published.
  if (workShiftIds.length > 0) {
    const allDates = Array.from(new Set(workDates));
    const [membershipRows, versionRows] = await Promise.all([
      params.executor
        .select({
          userId: attendanceGroupMemberships.userId,
          groupId: attendanceGroupMemberships.groupId,
          effectiveFrom: attendanceGroupMemberships.effectiveFrom,
          effectiveTo: attendanceGroupMemberships.effectiveTo,
        })
        .from(attendanceGroupMemberships)
        .where(inArray(attendanceGroupMemberships.userId, userIds)),
      params.executor
        .select({
          id: attendanceGroupVersions.id,
          groupId: attendanceGroupVersions.groupId,
          effectiveFrom: attendanceGroupVersions.effectiveFrom,
        })
        .from(attendanceGroupVersions)
        .where(eq(attendanceGroupVersions.state, "published")),
    ]);
    for (const userId of userIds) {
      for (const workDate of allDates) {
        const membership = membershipRows.find(
          (m) =>
            m.userId === userId &&
            String(m.effectiveFrom) <= workDate &&
            (m.effectiveTo === null || String(m.effectiveTo) > workDate),
        );
        if (!membership) {
          return {
            ok: false,
            code: "SCHEDULE_CONFLICT",
            error: `Pegawai ${userId} tidak memiliki membership grup pada ${workDate}.`,
          };
        }
        const hasVersion = versionRows.some(
          (v) =>
            v.groupId === membership.groupId &&
            String(v.effectiveFrom) <= workDate,
        );
        if (!hasVersion) {
          return {
            ok: false,
            code: "SCHEDULE_CONFLICT",
            error: `Grup pegawai ${userId} belum memiliki versi published pada ${workDate}.`,
          };
        }
      }
    }
  }

  return { ok: true };
}

function validateNoOverlap(params: {
  after: Map<string, ResolvedAttendanceSchedule>;
  mutations: readonly ScheduleOverrideMutation[];
}): { ok: true } | { ok: false; code: ScheduleOverrideErrorCode; error: string } {
  const { after, mutations } = params;
  for (const mutation of mutations) {
    if (mutation.kind !== "work") continue;
    const current = after.get(pairKey(mutation));
    if (!current || current.state !== "scheduled" || !current.startsAt || !current.endsAt) {
      continue;
    }
    for (const offset of [-1, 1]) {
      const neighborDate = addDaysToIsoDate(mutation.workDate, offset);
      const neighbor = after.get(
        pairKey({ userId: mutation.userId, workDate: neighborDate }),
      );
      if (
        !neighbor ||
        neighbor.state !== "scheduled" ||
        !neighbor.startsAt ||
        !neighbor.endsAt
      ) {
        continue;
      }
      if (
        doShiftIntervalsOverlap(
          { startsAt: current.startsAt, endsAt: current.endsAt },
          { startsAt: neighbor.startsAt, endsAt: neighbor.endsAt },
        )
      ) {
        return {
          ok: false,
          code: "SCHEDULE_CONFLICT",
          error: `Shift override ${mutation.workDate} bertumpuk dengan jadwal tanggal ${neighborDate} untuk pegawai ${mutation.userId}.`,
        };
      }
    }
  }
  return { ok: true };
}

/**
 * Preview Smart Validation (read-only). Membangun dampak, sidik jari basis baca,
 * dan token server yang terikat actor, intent kanonik, affected set, dan fingerprint.
 */
export async function previewScheduleOverride(params: {
  actorUserId: string;
  intent: ScheduleOverrideIntent;
  executor?: ScheduleExecutor;
  now?: Date;
}): Promise<ScheduleOverrideResult<ScheduleOverridePreview>> {
  const executor = params.executor ?? db;
  const now = params.now ?? new Date();

  const prereq = await validateOverridePrerequisites({
    executor,
    intent: params.intent,
  });
  if (!prereq.ok) return prereq;

  const pairs = affectedPairs(params.intent);
  const { before, after } = await resolveBeforeAfter({
    executor,
    intent: params.intent,
    now,
  });
  const overlap = validateNoOverlap({
    after,
    mutations: overrideMutations(params.intent),
  });
  if (!overlap.ok) return overlap;

  const { factsByKey, snapshotsByKey } = await loadFacts(executor, pairs);
  const affected = buildImpact({
    pairs,
    before,
    after,
    factsByKey,
    snapshotsByKey,
  });

  const intentHash = hashScheduleOverrideIntent(params.intent);
  const fingerprint = await buildFingerprint({
    actorUserId: params.actorUserId,
    intentHash,
    pairs,
    before,
    factsByKey,
    executor,
  });

  const canonical = canonicalIntent(params.intent);
  const expiresAt = new Date(now.getTime() + PREVIEW_TTL_MS);
  const token = signPreviewToken({
    v: 1,
    actor: params.actorUserId,
    intentHash,
    fingerprint,
    pairs: pairs.map(pairKey).sort(),
    exp: expiresAt.getTime(),
  });

  return {
    ok: true,
    data: {
      token,
      expiresAt: expiresAt.toISOString(),
      intent: canonical,
      intentHash,
      fingerprint,
      affected,
      requiresConfirmation: affected.some((row) => row.requiresConfirmation),
    },
  };
}

async function applyOverrideMutations(params: {
  tx: DBTransaction;
  intent: ScheduleOverrideIntent;
  actorUserId: string;
  now: Date;
}): Promise<void> {
  const { tx, intent, actorUserId, now } = params;
  const mutations = overrideMutations(intent);
  for (const mutation of mutations) {
    if (mutation.kind === null) {
      await tx
        .delete(attendanceScheduleOverrides)
        .where(
          and(
            eq(attendanceScheduleOverrides.userId, mutation.userId),
            eq(attendanceScheduleOverrides.workDate, mutation.workDate),
          ),
        );
      continue;
    }
    await tx
      .insert(attendanceScheduleOverrides)
      .values({
        userId: mutation.userId,
        workDate: mutation.workDate,
        kind: mutation.kind,
        shiftVersionId: mutation.kind === "work" ? mutation.shiftVersionId : null,
        updatedBy: actorUserId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          attendanceScheduleOverrides.userId,
          attendanceScheduleOverrides.workDate,
        ],
        set: {
          kind: mutation.kind,
          shiftVersionId:
            mutation.kind === "work" ? mutation.shiftVersionId : null,
          updatedBy: actorUserId,
          updatedAt: now,
        },
      });
  }
}

/**
 * Commit Smart Validation. Dipanggil di dalam transaksi server action.
 * - Reauthorize actor terhadap token.
 * - Lock user row (ascending) lalu day lock (tanggal lalu userId).
 * - Re-read data, recompute fingerprint & impact; tolak preview stale.
 * - Minta konfirmasi eksplisit + alasan bila jam pulang baru <= clock-in aktual.
 * - Simpan mutasi + audit secara atomik.
 */
export async function commitScheduleOverrideInTx(params: {
  tx: DBTransaction;
  actorUserId: string;
  token: string;
  intent: ScheduleOverrideIntent;
  confirmed?: boolean;
  now?: Date;
}): Promise<ScheduleOverrideResult<{
  intentHash: string;
  fingerprint: string;
  affected: ScheduleOverrideAffectedRow[];
}>> {
  const { tx, actorUserId, token, intent } = params;
  const now = params.now ?? new Date();

  const payload = verifyPreviewToken(token);
  if (!payload) {
    return {
      ok: false,
      code: "PREVIEW_STALE",
      error: "Token preview tidak valid atau kedaluwarsa. Muat ulang preview.",
    };
  }
  if (payload.actor !== actorUserId) {
    return {
      ok: false,
      code: "FORBIDDEN",
      error: "Token preview bukan milik aktor ini.",
    };
  }
  if (payload.exp <= now.getTime()) {
    return {
      ok: false,
      code: "PREVIEW_STALE",
      error: "Preview kedaluwarsa. Muat ulang preview sebelum menyimpan.",
    };
  }

  const intentHash = hashScheduleOverrideIntent(intent);
  if (intentHash !== payload.intentHash) {
    return {
      ok: false,
      code: "PREVIEW_STALE",
      error: "Intent berubah dari preview. Muat ulang preview.",
    };
  }

  const pairs = affectedPairs(intent);
  const pairKeys = pairs.map(pairKey).sort();
  if (
    pairKeys.length !== payload.pairs.length ||
    pairKeys.some((key, index) => key !== payload.pairs[index])
  ) {
    return {
      ok: false,
      code: "PREVIEW_STALE",
      error: "Affected set berubah dari preview. Muat ulang preview.",
    };
  }

  const prereq = await validateOverridePrerequisites({ executor: tx, intent });
  if (!prereq.ok) return prereq;

  // 1. Lock user row ascending (serialisasi penulis membership/jadwal).
  const userIds = Array.from(new Set(pairs.map((p) => p.userId))).sort();
  await tx
    .select({ id: users.id })
    .from(users)
    .where(inArray(users.id, userIds))
    .orderBy(asc(users.id))
    .for("update");

  // 2. Day lock dedup & urut tanggal lalu userId, termasuk tetangga overnight.
  const datePairs = Array.from(
    new Map(
      pairs
        .flatMap((pair) => [
          { userId: pair.userId, workDate: addDaysToIsoDate(pair.workDate, -1) },
          pair,
          { userId: pair.userId, workDate: addDaysToIsoDate(pair.workDate, 1) },
        ])
        .map((pair) => [pairKey(pair), pair] as const),
    ).values(),
  ).sort((a, b) =>
    a.workDate < b.workDate
      ? -1
      : a.workDate > b.workDate
        ? 1
        : a.userId < b.userId
          ? -1
          : a.userId > b.userId
            ? 1
            : 0,
  );
  for (const pair of datePairs) {
    await acquireAttendanceDayLock(tx, pair.userId, pair.workDate);
  }

  // 3. Re-read di bawah lock dan bandingkan fingerprint.
  const { before, after } = await resolveBeforeAfter({
    executor: tx,
    intent,
    now,
  });
  const { factsByKey, snapshotsByKey } = await loadFacts(tx, pairs);
  const fingerprint = await buildFingerprint({
    actorUserId,
    intentHash,
    pairs,
    before,
    factsByKey,
    executor: tx,
  });
  if (fingerprint !== payload.fingerprint) {
    return {
      ok: false,
      code: "PREVIEW_STALE",
      error: "Data absensi/jadwal berubah sejak preview. Muat ulang preview.",
    };
  }

  const overlap = validateNoOverlap({
    after,
    mutations: overrideMutations(intent),
  });
  if (!overlap.ok) return overlap;

  const affected = buildImpact({
    pairs,
    before,
    after,
    factsByKey,
    snapshotsByKey,
  });
  const requiresConfirmation = affected.some((row) => row.requiresConfirmation);
  if (requiresConfirmation && params.confirmed !== true) {
    return {
      ok: false,
      code: "CONFIRMATION_REQUIRED",
      error:
        "Perubahan jam pulang <= jam masuk aktual (atau menjadi off). Konfirmasi eksplisit dan alasan diperlukan.",
    };
  }

  // 4. Terapkan mutasi + audit atomik.
  await applyOverrideMutations({ tx, intent, actorUserId, now });

  await writeAuditLog(
    {
      userId: actorUserId,
      aksi: "ATTENDANCE_SCHEDULE_OVERRIDE_CHANGED",
      entitasType: "attendance_schedule_override",
      entitasId: `schov_${intentHash.slice(0, 24)}`,
      detail: {
        intent: canonicalIntent(intent),
        intentHash,
        fingerprint,
        confirmed: requiresConfirmation ? true : Boolean(params.confirmed),
        confirmationReason: requiresConfirmation ? intent.reason : null,
        affected: affected.map((row) => ({
          userId: row.userId,
          workDate: row.workDate,
          before: row.before,
          after: row.after,
          hasOpenSession: row.hasOpenSession,
          hasCompletedSession: row.hasCompletedSession,
          checkInAt: row.checkInAt,
          checkOutAt: row.checkOutAt,
          requiresConfirmation: row.requiresConfirmation,
          confirmationReason: row.confirmationReason,
        })),
        replacementPair:
          intent.mode === "replacement"
            ? {
                offWorkDate: intent.workDate,
                workDate: intent.replacementWorkDate ?? null,
              }
            : null,
      },
    },
    tx,
  );

  await markAttendanceReminderScopeDirty(tx, {
    workDates: Array.from(new Set(pairs.map((p) => p.workDate))),
    reason: "schedule_override_changed",
    now,
  });

  return {
    ok: true,
    data: { intentHash, fingerprint, affected },
  };
}
