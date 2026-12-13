import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gte, inArray, lte, or } from "drizzle-orm";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  absensiKaryawan,
  attendanceCorrectionEffective,
  attendanceDaySnapshots,
  attendanceGroupHolidays,
  attendanceGroupMemberships,
  attendanceGroupVersions,
  attendanceHolidaySourceHistory,
  attendanceRosterDays,
  attendanceScheduleOverrides,
  cutiBersama,
  nationalHolidays,
  pengajuanCuti,
  users,
} from "@/server/db/schema";
import {
  resolveAttendanceScheduleBatch,
  resolveAttendanceScheduleWithDataOverride,
  type AttendanceResolverDataOverride,
  type ResolvedAttendanceSchedule,
  type ScheduleExecutor,
} from "@/server/lib/attendance-schedule";
import {
  lockAttendanceDayPairs,
  lockAttendanceGroupRows,
  lockAttendanceUserRows,
  type AttendanceLockPair,
} from "@/server/lib/attendance-lock";
import { doShiftIntervalsOverlap } from "@/lib/absensi-utils";
import { addDaysToIsoDate } from "@/lib/utils";
import { writeAuditLog } from "@/server/lib/audit";
import { markAttendanceReminderScopeDirty } from "@/server/lib/attendance-reminders";

export type ScheduleChangeErrorCode =
  | "INVALID_INPUT"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "SCHEDULE_CONFLICT"
  | "PREVIEW_STALE"
  | "CONFIRMATION_REQUIRED"
  | "RETRYABLE_CONFLICT";

export type ScheduleChangeResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: ScheduleChangeErrorCode; error: string };

/** Dilempar dari `apply` agar transaksi batal bila data berubah saat ditulis. */
export class ScheduleChangeStaleError extends Error {}

export interface ScheduleChangeProjection {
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

export interface ScheduleChangeAffectedRow {
  userId: string;
  workDate: string;
  before: ScheduleChangeProjection;
  after: ScheduleChangeProjection;
  hasOpenSession: boolean;
  hasCompletedSession: boolean;
  checkInAt: string | null;
  checkOutAt: string | null;
  requiresConfirmation: boolean;
  confirmationReason: string | null;
}

export interface ScheduleChangePlan {
  kind: string;
  /** Payload intent kanonik (tanpa token). */
  intent: Record<string, unknown>;
  reason: string;
  pairs: readonly AttendanceLockPair[];
  affectedUserIds: readonly string[];
  dependencyGroupIds: readonly string[];
  dataOverride: AttendanceResolverDataOverride;
  apply: (tx: DBTransaction, actorUserId: string, now: Date) => Promise<void>;
  auditEntityType: string;
}

export interface ScheduleChangePreview {
  token: string;
  expiresAt: string;
  kind: string;
  intent: Record<string, unknown>;
  intentHash: string;
  fingerprint: string;
  affected: ScheduleChangeAffectedRow[];
  noop: boolean;
  requiresConfirmation: boolean;
}

const PREVIEW_TTL_MS = 15 * 60 * 1000;

function previewSecret(): string | null {
  const secret =
    process.env.ATTENDANCE_PREVIEW_SECRET ?? process.env.BETTER_AUTH_SECRET ?? "";
  return secret.trim().length >= 16 ? secret : null;
}

function pairKey(pair: AttendanceLockPair): string {
  return `${pair.userId}:${pair.workDate}`;
}

export function hashScheduleChangeIntent(
  kind: string,
  intent: Record<string, unknown>,
): string {
  return createHash("sha256")
    .update(JSON.stringify({ kind, intent }))
    .digest("hex");
}

interface TokenPayload {
  v: 1;
  actor: string;
  kind: string;
  intentHash: string;
  fingerprint: string;
  pairs: string[];
  exp: number;
}

function signToken(payload: TokenPayload): string | null {
  const secret = previewSecret();
  if (!secret) return null;
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${signature}`;
}

function isTokenPayload(value: unknown): value is TokenPayload {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    record.v === 1 &&
    typeof record.actor === "string" &&
    record.actor.length > 0 &&
    typeof record.kind === "string" &&
    typeof record.intentHash === "string" &&
    /^[0-9a-f]{64}$/.test(record.intentHash) &&
    typeof record.fingerprint === "string" &&
    /^[0-9a-f]{64}$/.test(record.fingerprint) &&
    Array.isArray(record.pairs) &&
    record.pairs.every((pair) => typeof pair === "string") &&
    typeof record.exp === "number" &&
    Number.isFinite(record.exp)
  );
}

function verifyToken(token: string): TokenPayload | null {
  if (typeof token !== "string") return null;
  const segments = token.split(".");
  if (segments.length !== 2) return null;
  const [body, signature] = segments;
  if (!body || !signature) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(body) || !/^[A-Za-z0-9_-]+$/.test(signature)) {
    return null;
  }
  const secret = previewSecret();
  if (!secret) return null;
  const expected = createHmac("sha256", secret).update(body).digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (provided.length !== expected.length) return null;
  if (!timingSafeEqual(provided, expected)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!isTokenPayload(parsed)) return null;
  return parsed;
}

function toProjection(
  schedule: ResolvedAttendanceSchedule,
  userId: string,
): ScheduleChangeProjection {
  return {
    userId,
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
    checkoutExpectedAt: schedule.checkoutExpectedAt
      ? schedule.checkoutExpectedAt.toISOString()
      : null,
    holidaySource: schedule.holidaySource,
  };
}

interface PairFacts {
  checkInAt: Date | null;
  checkInSource: string | null;
  checkOutAt: Date | null;
  checkOutSource: string | null;
}

async function loadPairFacts(
  executor: ScheduleExecutor,
  pairs: readonly AttendanceLockPair[],
): Promise<{
  factsByKey: Map<string, PairFacts>;
  finalizedByKey: Map<string, Date | null>;
}> {
  const userIds = Array.from(new Set(pairs.map((p) => p.userId)));
  const dates = Array.from(new Set(pairs.map((p) => p.workDate)));
  const [factRows, overlayRows, snapshotRows] = await Promise.all([
    executor
      .select({
        userId: absensiKaryawan.userId,
        tanggal: absensiKaryawan.tanggal,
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
      })
      .from(attendanceCorrectionEffective)
      .where(
        and(
          inArray(attendanceCorrectionEffective.userId, userIds),
          inArray(attendanceCorrectionEffective.workDate, dates),
        ),
      ),
    executor
      .select({
        userId: attendanceDaySnapshots.userId,
        workDate: attendanceDaySnapshots.workDate,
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

  const rowsByKey = new Map<string, typeof factRows>();
  for (const row of factRows) {
    if (!row.userId) continue;
    const key = pairKey({ userId: row.userId, workDate: row.tanggal });
    const list = rowsByKey.get(key) ?? [];
    list.push(row);
    rowsByKey.set(key, list);
  }
  const overlayByKey = new Map<string, { in?: Date; out?: Date }>();
  for (const row of overlayRows) {
    const key = pairKey({ userId: row.userId, workDate: row.workDate });
    const overlay = overlayByKey.get(key) ?? {};
    overlay[row.side === "in" ? "in" : "out"] = row.correctedAt;
    overlayByKey.set(key, overlay);
  }

  const factsByKey = new Map<string, PairFacts>();
  for (const pair of pairs) {
    const key = pairKey(pair);
    const rows = rowsByKey.get(key) ?? [];
    const arka = rows.find((row) => row.sumber === "arka") ?? null;
    const manual = rows.find((row) => row.sumber === "manual") ?? null;
    const overlay = overlayByKey.get(key);
    const checkIn = overlay?.in
      ? { at: overlay.in, source: "correction" }
      : arka?.jamMasuk
        ? { at: arka.jamMasuk, source: "arka" }
        : manual?.jamMasuk
          ? { at: manual.jamMasuk, source: "manual" }
          : { at: null, source: null };
    const checkOut = overlay?.out
      ? { at: overlay.out, source: "correction" }
      : arka?.jamPulang
        ? { at: arka.jamPulang, source: "arka" }
        : manual?.jamPulang
          ? { at: manual.jamPulang, source: "manual" }
          : { at: null, source: null };
    factsByKey.set(key, {
      checkInAt: checkIn.at,
      checkInSource: checkIn.source,
      checkOutAt: checkOut.at,
      checkOutSource: checkOut.source,
    });
  }
  const finalizedByKey = new Map<string, Date | null>();
  for (const row of snapshotRows) {
    finalizedByKey.set(
      pairKey({ userId: row.userId, workDate: row.workDate }),
      row.checkoutFinalizedAt,
    );
  }
  return { factsByKey, finalizedByKey };
}

function buildAffected(params: {
  pairs: readonly AttendanceLockPair[];
  before: Map<string, ResolvedAttendanceSchedule>;
  after: Map<string, ResolvedAttendanceSchedule>;
  factsByKey: Map<string, PairFacts>;
  finalizedByKey: Map<string, Date | null>;
}): ScheduleChangeAffectedRow[] {
  const { pairs, before, after, factsByKey, finalizedByKey } = params;
  const rows: ScheduleChangeAffectedRow[] = [];
  for (const pair of pairs) {
    const key = pairKey(pair);
    const beforeSchedule = before.get(key);
    const afterSchedule = after.get(key);
    if (!beforeSchedule || !afterSchedule) continue;
    const facts = factsByKey.get(key);
    const checkInAt = facts?.checkInAt ?? null;
    const checkOutAt = facts?.checkOutAt ?? null;
    const finalized = finalizedByKey.get(key) ?? null;
    const hasCompletedSession = Boolean(checkInAt) && (Boolean(checkOutAt) || Boolean(finalized));
    const hasOpenSession = Boolean(checkInAt) && !hasCompletedSession;

    let requiresConfirmation = false;
    let confirmationReason: string | null = null;
    if (hasOpenSession && checkInAt && beforeSchedule.endsAt?.getTime() !== afterSchedule.endsAt?.getTime()) {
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

    rows.push({
      userId: pair.userId,
      workDate: pair.workDate,
      before: toProjection(beforeSchedule, pair.userId),
      after: toProjection(afterSchedule, pair.userId),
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

async function resolveBeforeAfter(plan: ScheduleChangePlan, executor: ScheduleExecutor, now: Date) {
  const pairs = plan.pairs;
  const dates = paddedDates(pairs);
  const userIds = Array.from(new Set(pairs.map((p) => p.userId)));
  const [before, after] = await Promise.all([
    resolveAttendanceScheduleBatch({
      userIds,
      dates,
      now,
      executor,
      purpose: "live",
    }),
    resolveAttendanceScheduleWithDataOverride({
      userIds,
      dates,
      now,
      executor,
      override: plan.dataOverride,
    }),
  ]);
  return { before, after, dates };
}

function paddedDates(pairs: readonly AttendanceLockPair[]): string[] {
  const dates = new Set<string>();
  for (const pair of pairs) {
    dates.add(addDaysToIsoDate(pair.workDate, -1));
    dates.add(pair.workDate);
    dates.add(addDaysToIsoDate(pair.workDate, 1));
  }
  return Array.from(dates).sort();
}

async function buildFingerprint(params: {
  actorUserId: string;
  plan: ScheduleChangePlan;
  intentHash: string;
  before: Map<string, ResolvedAttendanceSchedule>;
  after: Map<string, ResolvedAttendanceSchedule>;
  factsByKey: Map<string, PairFacts>;
  executor: ScheduleExecutor;
}): Promise<string> {
  const { actorUserId, plan, intentHash, before, after, factsByKey, executor } =
    params;
  const userIds = Array.from(new Set(plan.pairs.map((p) => p.userId))).sort();
  const dates = Array.from(new Set([
    String(plan.intent.effectiveFrom),
    ...plan.pairs.map((p) => p.workDate),
  ])).sort();
  const minDate = dates[0]!;
  const maxDate = dates[dates.length - 1]!;
  const groupIds = Array.from(new Set(plan.dependencyGroupIds)).sort();
  const versionIds = Array.from(new Set(
    [...before.values(), ...after.values()].flatMap((schedule) =>
      schedule.groupVersionId ? [schedule.groupVersionId] : [],
    ),
  ));
  const sortedPairs = [...plan.pairs].sort((a, b) =>
    pairKey(a) < pairKey(b) ? -1 : pairKey(a) > pairKey(b) ? 1 : 0,
  );

  const [overrideRows, membershipRows, cutiRows, localLeaveRows, nationalRows, cutiBersamaRows, historyRows] =
    await Promise.all([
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
        ),
      executor
        .select({
          id: attendanceGroupMemberships.id,
          userId: attendanceGroupMemberships.userId,
          groupId: attendanceGroupMemberships.groupId,
          effectiveFrom: attendanceGroupMemberships.effectiveFrom,
          effectiveTo: attendanceGroupMemberships.effectiveTo,
        })
        .from(attendanceGroupMemberships)
        .where(inArray(attendanceGroupMemberships.userId, userIds)),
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
        ),
      executor
        .select({ date: nationalHolidays.date, name: nationalHolidays.name })
        .from(nationalHolidays)
        .where(inArray(nationalHolidays.date, dates)),
      executor
        .select({
          tanggal: cutiBersama.tanggal,
          keterangan: cutiBersama.keterangan,
        })
        .from(cutiBersama)
        .where(inArray(cutiBersama.tanggal, dates)),
      executor
        .select({
          id: attendanceHolidaySourceHistory.id,
          source: attendanceHolidaySourceHistory.source,
          workDate: attendanceHolidaySourceHistory.workDate,
          operation: attendanceHolidaySourceHistory.operation,
          label: attendanceHolidaySourceHistory.label,
          changedAt: attendanceHolidaySourceHistory.changedAt,
        })
        .from(attendanceHolidaySourceHistory)
        .where(inArray(attendanceHolidaySourceHistory.workDate, dates)),
    ]);

  const [versionRows, holidayRows, rosterRows] =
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
            .where(and(
              inArray(attendanceGroupVersions.groupId, groupIds),
              or(
                inArray(attendanceGroupVersions.id, versionIds),
                inArray(attendanceGroupVersions.effectiveFrom, dates),
              ),
            )),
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
                inArray(attendanceRosterDays.groupId, groupIds),
                inArray(attendanceRosterDays.userId, userIds),
                inArray(attendanceRosterDays.workDate, dates),
              ),
            ),
        ])
      : [[], [], []];

  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  const canonical = {
    actorUserId,
    kind: plan.kind,
    intentHash,
    intent: plan.intent,
    definition: plan.dataOverride.groupVersions,
    pairs: sortedPairs.map(pairKey),
    schedules: sortedPairs.map((pair) => ({
      key: pairKey(pair),
      before: (() => {
        const s = before.get(pairKey(pair));
        return s ? { state: s.state, source: s.scheduleSource, shiftVersionId: s.shiftVersionId, startsAt: iso(s.startsAt), endsAt: iso(s.endsAt) } : null;
      })(),
      after: (() => {
        const s = after.get(pairKey(pair));
        return s ? { state: s.state, source: s.scheduleSource, shiftVersionId: s.shiftVersionId, startsAt: iso(s.startsAt), endsAt: iso(s.endsAt) } : null;
      })(),
    })),
    facts: [...factsByKey.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([key, fact]) => ({
        key,
        checkInAt: iso(fact.checkInAt),
        checkInSource: fact.checkInSource,
        checkOutAt: iso(fact.checkOutAt),
        checkOutSource: fact.checkOutSource,
      })),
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
    groupHolidays: holidayRows.map((row) => ({
      groupId: row.groupId,
      workDate: row.workDate,
      kind: row.kind,
      label: row.label,
    })),
    roster: rosterRows.map((row) => ({
      groupId: row.groupId,
      userId: row.userId,
      workDate: row.workDate,
      shiftVersionId: row.shiftVersionId,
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
    nationalHolidays: nationalRows.map((row) => ({ date: row.date, name: row.name })),
    cutiBersama: cutiBersamaRows.map((row) => ({ tanggal: row.tanggal, keterangan: row.keterangan })),
    holidayHistory: historyRows.map((row) => ({
      id: row.id,
      source: row.source,
      workDate: row.workDate,
      operation: row.operation,
      label: row.label,
      changedAt: iso(row.changedAt),
    })),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/**
 * Preview read-only untuk perubahan jadwal grup/level. Menggunakan resolver
 * data-override yang sama dengan commit sehingga before/after konsisten.
 */
export async function previewScheduleChange(params: {
  actorUserId: string;
  plan: ScheduleChangePlan;
  executor?: ScheduleExecutor;
  now?: Date;
}): Promise<ScheduleChangeResult<ScheduleChangePreview>> {
  const executor = params.executor ?? db;
  const now = params.now ?? new Date();
  const { before, after } = await resolveBeforeAfter(params.plan, executor, now);
  const overlap = validateNoOverlap(before, after, params.plan.pairs);
  if (!overlap.ok) return overlap;
  const { factsByKey, finalizedByKey } = await loadPairFacts(executor, params.plan.pairs);
  const affected = buildAffected({
    pairs: params.plan.pairs,
    before,
    after,
    factsByKey,
    finalizedByKey,
  });
  const intentHash = hashScheduleChangeIntent(params.plan.kind, params.plan.intent);
  const fingerprint = await buildFingerprint({
    actorUserId: params.actorUserId,
    plan: params.plan,
    intentHash,
    before,
    after,
    factsByKey,
    executor,
  });
  const token = signToken({
    v: 1,
    actor: params.actorUserId,
    kind: params.plan.kind,
    intentHash,
    fingerprint,
    pairs: params.plan.pairs.map(pairKey).sort(),
    exp: now.getTime() + PREVIEW_TTL_MS,
  });
  if (!token) {
    console.error("[attendance] group preview signing secret tidak tersedia; fail-closed.");
    return {
      ok: false,
      code: "INVALID_INPUT",
      error: "Preview jadwal tidak tersedia: signing secret absensi belum dikonfigurasi.",
    };
  }
  const noop = false;
  return {
    ok: true,
    data: {
      token,
      expiresAt: new Date(now.getTime() + PREVIEW_TTL_MS).toISOString(),
      kind: params.plan.kind,
      intent: params.plan.intent,
      intentHash,
      fingerprint,
      affected,
      noop,
      requiresConfirmation:
        !noop && affected.some((row) => row.requiresConfirmation),
    },
  };
}

function validateNoOverlap(
  before: Map<string, ResolvedAttendanceSchedule>,
  after: Map<string, ResolvedAttendanceSchedule>,
  pairs: readonly AttendanceLockPair[],
): { ok: true } | { ok: false; code: ScheduleChangeErrorCode; error: string } {
  for (const pair of pairs) {
    const key = pairKey(pair);
    const current = after.get(key);
    if (!current || current.state !== "scheduled" || !current.startsAt || !current.endsAt) {
      continue;
    }
    for (const offset of [-1, 1]) {
      const neighborKey = pairKey({ userId: pair.userId, workDate: addDaysToIsoDate(pair.workDate, offset) });
      const neighbor = after.get(neighborKey);
      if (!neighbor || neighbor.state !== "scheduled" || !neighbor.startsAt || !neighbor.endsAt) {
        continue;
      }
      const previous = before.get(key);
      const previousNeighbor = before.get(neighborKey);
      if (
        previous?.startsAt?.getTime() === current.startsAt.getTime() &&
        previous.endsAt?.getTime() === current.endsAt.getTime() &&
        previousNeighbor?.startsAt?.getTime() === neighbor.startsAt.getTime() &&
        previousNeighbor.endsAt?.getTime() === neighbor.endsAt.getTime()
      ) continue;
      if (
        doShiftIntervalsOverlap(
          { startsAt: current.startsAt, endsAt: current.endsAt },
          { startsAt: neighbor.startsAt, endsAt: neighbor.endsAt },
        )
      ) {
        return {
          ok: false,
          code: "SCHEDULE_CONFLICT",
          error: `Shift ${pair.workDate} bertumpuk dengan tanggal tetangga untuk pegawai ${pair.userId}.`,
        };
      }
    }
  }
  return { ok: true };
}

export async function commitScheduleChangeInTx(params: {
  tx: DBTransaction;
  actorUserId: string;
  plan: ScheduleChangePlan;
  rebuildPlan: () => Promise<{ ok: true; plan: ScheduleChangePlan } | { ok: false }>;
  token: string;
  confirmed?: boolean;
  now?: Date;
}): Promise<ScheduleChangeResult<{
  intentHash: string;
  fingerprint: string;
  affected: ScheduleChangeAffectedRow[];
  noop: boolean;
}>> {
  const { tx, actorUserId, token } = params;
  let plan = params.plan;
  const now = params.now ?? new Date();
  const payload = verifyToken(token);
  if (!payload) {
    return {
      ok: false,
      code: "PREVIEW_STALE",
      error: "Token preview tidak valid atau kedaluwarsa. Muat ulang preview.",
    };
  }
  if (payload.actor !== actorUserId) {
    return { ok: false, code: "FORBIDDEN", error: "Token preview bukan milik aktor ini." };
  }
  if (payload.exp <= now.getTime()) {
    return {
      ok: false,
      code: "PREVIEW_STALE",
      error: "Preview kedaluwarsa. Muat ulang preview sebelum menyimpan.",
    };
  }
  const intentHash = hashScheduleChangeIntent(plan.kind, plan.intent);
  if (payload.kind !== plan.kind || payload.intentHash !== intentHash) {
    return {
      ok: false,
      code: "PREVIEW_STALE",
      error: "Intent berubah dari preview. Muat ulang preview.",
    };
  }
  const pairKeys = plan.pairs.map(pairKey).sort();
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

  // Lock group -> users -> day pairs (deterministik, NO KEY UPDATE).
  await lockAttendanceGroupRows(tx, plan.dependencyGroupIds);
  await lockAttendanceUserRows(tx, plan.affectedUserIds);
  // Membership memakai group lock. Override memakai user lock, sehingga
  // rencana baru harus dibangun setelah kedua jenis lock diperoleh.
  const locked = await params.rebuildPlan();
  if (
    !locked.ok ||
    hashScheduleChangeIntent(locked.plan.kind, locked.plan.intent) !== intentHash ||
    JSON.stringify(locked.plan.pairs.map(pairKey).sort()) !== JSON.stringify(pairKeys)
  ) {
    return { ok: false, code: "PREVIEW_STALE", error: "Data grup berubah sejak preview. Muat ulang preview." };
  }
  plan = locked.plan;
  await lockAttendanceDayPairs(
    tx,
    plan.pairs.flatMap((pair) => [
      { userId: pair.userId, workDate: addDaysToIsoDate(pair.workDate, -1) },
      pair,
      { userId: pair.userId, workDate: addDaysToIsoDate(pair.workDate, 1) },
    ]),
  );

  const { before, after } = await resolveBeforeAfter(plan, tx, now);
  const { factsByKey, finalizedByKey } = await loadPairFacts(tx, plan.pairs);
  const fingerprint = await buildFingerprint({
    actorUserId,
    plan,
    intentHash,
    before,
    after,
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

  const affected = buildAffected({
    pairs: plan.pairs,
    before,
    after,
    factsByKey,
    finalizedByKey,
  });
  const overlap = validateNoOverlap(before, after, plan.pairs);
  if (!overlap.ok) return overlap;

  const requiresConfirmation = affected.some((row) => row.requiresConfirmation);
  if (requiresConfirmation && params.confirmed !== true) {
    return {
      ok: false,
      code: "CONFIRMATION_REQUIRED",
      error:
        "Perubahan jam pulang <= jam masuk aktual (atau menjadi off). Konfirmasi eksplisit dan alasan diperlukan.",
    };
  }

  await plan.apply(tx, actorUserId, now);

  await writeAuditLog(
    {
      userId: actorUserId,
      aksi: `ATTENDANCE_${plan.kind.toUpperCase()}_CHANGED`,
      entitasType: plan.auditEntityType,
      entitasId: `schchg_${intentHash.slice(0, 24)}`,
      detail: {
        kind: plan.kind,
        intent: plan.intent,
        reason: plan.reason,
        intentHash,
        fingerprint,
        confirmed: requiresConfirmation ? true : Boolean(params.confirmed),
        confirmationReason: requiresConfirmation ? plan.reason : null,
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
      },
    },
    tx,
  );

  await markAttendanceReminderScopeDirty(tx, {
    workDates: Array.from(new Set(plan.pairs.map((p) => p.workDate))),
    reason: `schedule_change_${plan.kind}`,
    now,
  });

  return { ok: true, data: { intentHash, fingerprint, affected, noop: false } };
}
