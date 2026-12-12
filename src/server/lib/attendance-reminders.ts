import "server-only";

import { and, eq, gt, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  absensiKaryawan,
  attendanceGroupMemberships,
  attendanceReminderDirtyDates,
  attendanceReminderJobs,
  attendanceReminderReconciliation,
  pengajuanCuti,
  users,
} from "@/server/db/schema";
import { addDaysToIsoDate, getTodayIsoInJakarta } from "@/lib/utils";
import {
  acquireAttendanceDayLock,
  ensureAttendanceDaySnapshot,
  resolveAttendanceSchedule,
  resolveAttendanceScheduleBatch,
  type ResolvedAttendanceSchedule,
} from "@/server/lib/attendance-schedule";
import {
  resolveEffectiveAttendance,
  type EffectiveAttendanceDay,
} from "@/server/lib/attendance-effective";
import {
  deriveLocalLeaveContext,
  evaluateReminderEligibility,
  getReminderStageSide,
  type AttendanceReminderStage,
  type LocalLeaveContext,
  type ReminderEligibilityResult,
  type ReminderSuppressionReason,
} from "@/server/lib/attendance-eligibility";
import {
  filterUsersEnabledForFeature,
  isFeatureEnabledForUser,
} from "@/server/lib/attendance-notification-rollout";
import {
  buildNotificationEventKey,
  emitNotification,
  revalidateNotificationPaths,
} from "@/server/lib/notifications";
import {
  ATTENDANCE_REMINDER_HORIZON_DAYS,
  CALENDAR_REBUILD_SUPPRESSION_REASON,
  computeReminderStagePlans,
  isTerminalReminderState,
  planReminderJobsFromSchedules,
  planReminderRebuildActions,
  type ExistingReminderJob,
  type PlannedReminderJob,
  type ReminderRebuildAction,
} from "@/server/lib/attendance-reminder-plan";

export {
  ATTENDANCE_REMINDER_HORIZON_DAYS,
  REMINDER_IN_BEFORE_OFFSET_MS,
  REMINDER_FOLLOWUP_OFFSET_MS,
  REMINDER_OUT_OFFSET_MS,
  REMINDER_EXPIRY_AFTER_DUE_MS,
  computeReminderStagePlans,
  planReminderJobsFromSchedules,
  planReminderRebuildActions,
} from "@/server/lib/attendance-reminder-plan";

export type {
  ExistingReminderJob,
  PlannedReminderJob,
  ReminderRebuildAction,
  ReminderStagePlan,
} from "@/server/lib/attendance-reminder-plan";

export type AttendanceReminderExecutor = DB | DBTransaction;

/** Work date kemarin diizinkan untuk rekonsiliasi tahap pulang shift malam. */
export const ATTENDANCE_REMINDER_LOOKBACK_DAYS = 1;

export type AttendanceReminderState =
  | "pending"
  | "leased"
  | "emitted"
  | "suppressed"
  | "expired";

function expandDates(from: string, to: string): string[] {
  const dates: string[] = [];
  let cursor = from;
  while (cursor <= to && dates.length <= 62) {
    dates.push(cursor);
    cursor = addDaysToIsoDate(cursor, 1);
  }
  return dates;
}

async function listEligibleReminderUserIds(
  executor: AttendanceReminderExecutor,
  candidateIds: readonly string[],
): Promise<string[]> {
  const unique = Array.from(new Set(candidateIds.filter(Boolean)));
  if (unique.length === 0) return [];
  const [reminders, managed] = await Promise.all([
    filterUsersEnabledForFeature("attendance_reminders", unique, executor),
    filterUsersEnabledForFeature("attendance_management", unique, executor),
  ]);
  return unique.filter((id) => reminders.has(id) && managed.has(id));
}

async function listActiveManagedUserIds(
  executor: AttendanceReminderExecutor,
  from: string,
  to: string,
): Promise<string[]> {
  const rows = await executor
    .selectDistinct({ userId: attendanceGroupMemberships.userId })
    .from(attendanceGroupMemberships)
    .innerJoin(users, eq(users.id, attendanceGroupMemberships.userId))
    .where(
      and(
        eq(users.isActive, true),
        lte(attendanceGroupMemberships.effectiveFrom, to),
        or(
          isNull(attendanceGroupMemberships.effectiveTo),
          sql`${attendanceGroupMemberships.effectiveTo} > ${from}`,
        ),
      ),
    );
  return rows.map((r) => r.userId);
}

async function insertPlannedJobs(
  executor: AttendanceReminderExecutor,
  planned: readonly PlannedReminderJob[],
  now: Date,
  retimeDue = false,
): Promise<number> {
  if (planned.length === 0) return 0;
  const values = planned.map((item) => ({
    id: `rjob_${nanoid(20)}`,
    userId: item.userId,
    workDate: item.workDate,
    stage: item.stage,
    dueAt: item.dueAt,
    expiresAt: item.expiresAt,
    state: "pending",
    createdAt: now,
    updatedAt: now,
  }));
  const target = [
    attendanceReminderJobs.userId,
    attendanceReminderJobs.workDate,
    attendanceReminderJobs.stage,
  ];
  const insert = executor.insert(attendanceReminderJobs).values(values);
  if (retimeDue) {
    const rows = await insert.onConflictDoUpdate({
      target,
      set: {
        state: "pending",
        lastReason: null,
        dueAt: sql`excluded.due_at`,
        expiresAt: sql`excluded.expires_at`,
        updatedAt: now,
      },
      setWhere: or(
        and(
          eq(attendanceReminderJobs.state, "pending"),
          sql`(${attendanceReminderJobs.dueAt}, ${attendanceReminderJobs.expiresAt}) IS DISTINCT FROM (excluded.due_at, excluded.expires_at)`,
        ),
        and(
          eq(attendanceReminderJobs.state, "suppressed"),
          eq(attendanceReminderJobs.lastReason, CALENDAR_REBUILD_SUPPRESSION_REASON),
        ),
      ),
    }).returning({ id: attendanceReminderJobs.id });
    return rows.length;
  }
  await insert.onConflictDoNothing({ target });
  return planned.length;
}

async function findDueReminderPlans(now: Date): Promise<PlannedReminderJob[]> {
  const today = getTodayIsoInJakarta(now);
  const from = addDaysToIsoDate(today, -2);
  const to = addDaysToIsoDate(today, 1);
  const candidates = await listActiveManagedUserIds(db, from, to);
  const userIds = (await listEligibleReminderUserIds(db, candidates)).sort();
  if (userIds.length === 0) return [];

  const schedules = await resolveAttendanceScheduleBatch({
    userIds,
    dates: expandDates(from, to),
    now,
    purpose: "live",
  });
  return planReminderJobsFromSchedules(schedules).filter(
    (plan) => plan.dueAt <= now && now < plan.expiresAt,
  );
}

async function compareDueReminderProjection(now: Date, planned: PlannedReminderJob[]) {
  const today = getTodayIsoInJakarta(now);
  const projected = await db.select({
    userId: attendanceReminderJobs.userId,
    workDate: attendanceReminderJobs.workDate,
    stage: attendanceReminderJobs.stage,
    state: attendanceReminderJobs.state,
    dueAt: attendanceReminderJobs.dueAt,
    expiresAt: attendanceReminderJobs.expiresAt,
  }).from(attendanceReminderJobs).where(and(
    gte(attendanceReminderJobs.workDate, addDaysToIsoDate(today, -2)),
    lte(attendanceReminderJobs.workDate, addDaysToIsoDate(today, 1)),
  ));
  const key = (item: { userId: string; workDate: string; stage: string }) =>
    buildNotificationEventKey(item.userId, item.workDate, item.stage);
  const byKey = new Map(projected.map((item) => [key(item), item]));
  const candidates = new Set(planned.map(key));
  return {
    dueCandidates: planned.length,
    missingProjection: planned.filter((item) => !byKey.has(key(item))).length,
    retimedProjection: planned.filter((item) => {
      const row = byKey.get(key(item));
      return row?.state === "pending" &&
        (row.dueAt.getTime() !== item.dueAt.getTime() ||
          row.expiresAt.getTime() !== item.expiresAt.getTime());
    }).length,
    projectionOnly: projected.filter((row) =>
      row.state === "pending" && row.dueAt <= now && now < row.expiresAt &&
      !candidates.has(key(row)),
    ).length,
  };
}

/**
 * Rentang proyeksi default mencakup kemarin..horizon. Work date kemarin perlu
 * ikut diproyeksikan agar tahap pulang shift malam (mis. 22.00–06.00) yang
 * window-nya masih terbuka pagi ini tidak terlewat saat worker pulih setelah
 * tengah malam (F4.2-REV-02).
 */
export function getAttendanceReminderProjectionRange(now: Date): {
  from: string;
  to: string;
} {
  const today = getTodayIsoInJakarta(now);
  const from = addDaysToIsoDate(today, -ATTENDANCE_REMINDER_LOOKBACK_DAYS);
  return {
    from,
    to: addDaysToIsoDate(from, ATTENDANCE_REMINDER_HORIZON_DAYS),
  };
}

/**
 * Proyeksi idempoten horizon reminder untuk cohort managed yang flag
 * `attendance_reminders`-nya aktif. Job terminal tidak diubah.
 */
export async function projectAttendanceReminderHorizon(params?: {
  from?: string;
  to?: string;
  now?: Date;
  executor?: AttendanceReminderExecutor;
}): Promise<{ projected: number; userCount: number; from: string; to: string }> {
  const executor = params?.executor ?? db;
  const now = params?.now ?? new Date();
  const range = getAttendanceReminderProjectionRange(now);
  const from = params?.from ?? range.from;
  const to =
    params?.to ??
    (params?.from
      ? addDaysToIsoDate(from, ATTENDANCE_REMINDER_HORIZON_DAYS)
      : range.to);
  const dates = expandDates(from, to);

  const candidateIds = await listActiveManagedUserIds(executor, from, to);
  const userIds = await listEligibleReminderUserIds(executor, candidateIds);
  if (userIds.length === 0) {
    return { projected: 0, userCount: 0, from, to };
  }

  const scheduleMap = await resolveAttendanceScheduleBatch({
    userIds,
    dates,
    now,
    executor,
  });
  const planned = planReminderJobsFromSchedules(scheduleMap);
  const projected = await insertPlannedJobs(executor, planned, now);

  return { projected, userCount: userIds.length, from, to };
}

/**
 * Menandai cakupan terdampak untuk rebuild. Dipanggil di dalam transaksi mutasi
 * jadwal/keanggotaan/roster/libur yang sama. Rentang dipangkas ke kemarin..horizon
 * agar tahap pulang shift malam yang masih berjalan pagi ini (work date kemarin)
 * ikut direkonsiliasi, tanpa menumpuk backlog tanggal jauh.
 */
export async function markAttendanceReminderScopeDirty(
  tx: DBTransaction,
  params: {
    workDates: readonly string[];
    userId?: string | null;
    reason: string;
    now?: Date;
  },
): Promise<number> {
  const now = params.now ?? new Date();
  const today = getTodayIsoInJakarta(now);
  const lookbackStart = addDaysToIsoDate(today, -ATTENDANCE_REMINDER_LOOKBACK_DAYS);
  const horizonEnd = addDaysToIsoDate(today, ATTENDANCE_REMINDER_HORIZON_DAYS);
  const dates = Array.from(new Set(params.workDates.filter(Boolean))).filter(
    (d) => d >= lookbackStart && d <= horizonEnd,
  );
  if (dates.length === 0) return 0;

  await tx.insert(attendanceReminderDirtyDates).values(
    dates.map((workDate) => ({
      id: `remd_${nanoid(20)}`,
      workDate,
      userId: params.userId ?? null,
      reason: params.reason,
      createdAt: now,
    })),
  );

  return dates.length;
}

async function applyRebuildActions(
  executor: AttendanceReminderExecutor,
  actions: readonly ReminderRebuildAction[],
  now: Date,
): Promise<{ inserted: number; updated: number; suppressed: number }> {
  const inserts = actions
    .filter((a): a is Extract<ReminderRebuildAction, { type: "insert" }> => a.type === "insert")
    .map((a) => a.planned);
  const updates = actions.filter(
    (a): a is Extract<ReminderRebuildAction, { type: "update" }> => a.type === "update",
  );
  const reactivated = actions.filter(
    (a): a is Extract<ReminderRebuildAction, { type: "reactivate" }> =>
      a.type === "reactivate",
  );
  const suppressed = actions.filter(
    (a): a is Extract<ReminderRebuildAction, { type: "suppress" }> => a.type === "suppress",
  );

  await insertPlannedJobs(executor, inserts, now);

  for (const action of updates) {
    await executor
      .update(attendanceReminderJobs)
      .set({
        dueAt: action.planned.dueAt,
        expiresAt: action.planned.expiresAt,
        updatedAt: now,
      })
      .where(
        and(
          eq(attendanceReminderJobs.id, action.id),
          eq(attendanceReminderJobs.state, "pending"),
        ),
      );
  }

  // Pulihkan job yang hanya dinonaktifkan rencana kalender sebelum evaluasi.
  for (const action of reactivated) {
    await executor
      .update(attendanceReminderJobs)
      .set({
        state: "pending",
        dueAt: action.planned.dueAt,
        expiresAt: action.planned.expiresAt,
        lastReason: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(attendanceReminderJobs.id, action.id),
          eq(attendanceReminderJobs.state, "suppressed"),
          eq(
            attendanceReminderJobs.lastReason,
            CALENDAR_REBUILD_SUPPRESSION_REASON,
          ),
        ),
      );
  }

  for (const action of suppressed) {
    await executor
      .update(attendanceReminderJobs)
      .set({
        state: "suppressed",
        lastReason: action.reason,
        updatedAt: now,
      })
      .where(
        and(
          eq(attendanceReminderJobs.id, action.id),
          eq(attendanceReminderJobs.state, "pending"),
        ),
      );
  }

  return {
    inserted: inserts.length,
    updated: updates.length + reactivated.length,
    suppressed: suppressed.length,
  };
}

/**
 * Rebuild job non-terminal untuk tanggal/user terdampak. Job terminal dan
 * leased dipertahankan. Resolver aktual menentukan apakah tanggal masih
 * dijadwalkan sebelum job pending dinonaktifkan.
 */
export async function rebuildAttendanceReminderJobsForDates(params: {
  workDates: readonly string[];
  userId?: string | null;
  now?: Date;
  executor?: AttendanceReminderExecutor;
}): Promise<{
  inserted: number;
  updated: number;
  suppressed: number;
  userCount: number;
}> {
  const executor = params.executor ?? db;
  const now = params.now ?? new Date();
  const dates = Array.from(new Set(params.workDates.filter(Boolean))).sort();
  if (dates.length === 0) {
    return { inserted: 0, updated: 0, suppressed: 0, userCount: 0 };
  }
  const from = dates[0]!;
  const to = dates[dates.length - 1]!;

  const userIds = params.userId
    ? [params.userId]
    : await listActiveManagedUserIds(executor, from, to);
  const eligibleUserIds = await listEligibleReminderUserIds(executor, userIds);
  if (eligibleUserIds.length === 0) {
    return { inserted: 0, updated: 0, suppressed: 0, userCount: 0 };
  }

  const scheduleMap = await resolveAttendanceScheduleBatch({
    userIds: eligibleUserIds,
    dates,
    now,
    executor,
  });
  const planned = planReminderJobsFromSchedules(scheduleMap);

  const existing = await executor
    .select({
      id: attendanceReminderJobs.id,
      userId: attendanceReminderJobs.userId,
      workDate: attendanceReminderJobs.workDate,
      stage: attendanceReminderJobs.stage,
      state: attendanceReminderJobs.state,
      dueAt: attendanceReminderJobs.dueAt,
      expiresAt: attendanceReminderJobs.expiresAt,
      lastReason: attendanceReminderJobs.lastReason,
    })
    .from(attendanceReminderJobs)
    .where(
      and(
        inArray(attendanceReminderJobs.workDate, dates),
        inArray(attendanceReminderJobs.userId, eligibleUserIds),
      ),
    );

  const actions = planReminderRebuildActions(existing, planned, now);
  const applied = await applyRebuildActions(executor, actions, now);
  return { ...applied, userCount: eligibleUserIds.length };
}

const REMINDER_RECONCILIATION_LOCK_KEY = "arka-attendance-reminder-reconciliation";

interface ReminderReconcileResult {
  processed: number;
  inserted: number;
  updated: number;
  suppressed: number;
}

async function processDirtyDatesInTx(
  tx: DBTransaction,
  now: Date,
  limit: number,
): Promise<ReminderReconcileResult> {
  // F4.1-REV-03: serialkan konsumsi marker dan rebuild lintas consumer. Lock
  // transaksi global mencegah dua consumer dengan scope tumpang tindih
  // menghitung dari kondisi berbeda lalu menulis dengan urutan terbalik.
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${REMINDER_RECONCILIATION_LOCK_KEY}))`,
  );

  const markers = await tx
    .select({
      id: attendanceReminderDirtyDates.id,
      workDate: attendanceReminderDirtyDates.workDate,
      userId: attendanceReminderDirtyDates.userId,
    })
    .from(attendanceReminderDirtyDates)
    .orderBy(attendanceReminderDirtyDates.createdAt)
    .limit(limit);

  if (markers.length === 0) {
    return { processed: 0, inserted: 0, updated: 0, suppressed: 0 };
  }

  const scopeAllDates = new Set<string>();
  const perUser = new Map<string, Set<string>>();
  for (const marker of markers) {
    if (!marker.userId) {
      scopeAllDates.add(marker.workDate);
    } else {
      const set = perUser.get(marker.userId) ?? new Set<string>();
      set.add(marker.workDate);
      perUser.set(marker.userId, set);
    }
  }

  let inserted = 0;
  let updated = 0;
  let suppressed = 0;

  if (scopeAllDates.size > 0) {
    const res = await rebuildAttendanceReminderJobsForDates({
      workDates: Array.from(scopeAllDates),
      now,
      executor: tx,
    });
    inserted += res.inserted;
    updated += res.updated;
    suppressed += res.suppressed;
  }
  for (const [userId, dateSet] of perUser) {
    const res = await rebuildAttendanceReminderJobsForDates({
      workDates: Array.from(dateSet),
      userId,
      now,
      executor: tx,
    });
    inserted += res.inserted;
    updated += res.updated;
    suppressed += res.suppressed;
  }

  // Hapus marker HANYA setelah seluruh perubahan job berhasil pada tx yang sama.
  await tx
    .delete(attendanceReminderDirtyDates)
    .where(inArray(attendanceReminderDirtyDates.id, markers.map((m) => m.id)));

  await tx
    .insert(attendanceReminderReconciliation)
    .values({ jobKey: "dirty-dates", watermark: now, updatedAt: now })
    .onConflictDoUpdate({
      target: attendanceReminderReconciliation.jobKey,
      set: { watermark: now, updatedAt: now },
    });

  return { processed: markers.length, inserted, updated, suppressed };
}

/**
 * Mengonsumsi penanda terdampak dan menjalankan rebuild batch dalam satu
 * transaksi terserialisasi. Route scheduler F4.2 memanggilnya pada cadence yang
 * disetujui. Jika rebuild gagal, transaksi rollback dan marker tetap tersedia
 * untuk retry.
 */
export async function processAttendanceReminderDirtyDates(params?: {
  now?: Date;
  limit?: number;
}): Promise<ReminderReconcileResult> {
  const now = params?.now ?? new Date();
  const limit = params?.limit ?? 200;
  return db.transaction((tx) => processDirtyDatesInTx(tx, now, limit));
}

export interface ReminderLeaveContext {
  approvedFullDayLeave: boolean;
  localLeave: LocalLeaveContext;
}

/**
 * Memuat sumber cuti/izin lokal untuk eligibility reminder:
 * - `pengajuan_cuti` berstatus disetujui yang mencakup work date (sehari penuh),
 * - row lokal `absensi_karyawan` izin/sakit/cuti pada work date.
 */
export async function loadReminderLeaveContext(
  executor: AttendanceReminderExecutor,
  userId: string,
  workDate: string,
): Promise<ReminderLeaveContext> {
  const [cutiRows, localRows] = await Promise.all([
    executor
      .select({ id: pengajuanCuti.id })
      .from(pengajuanCuti)
      .where(
        and(
          eq(pengajuanCuti.userId, userId),
          eq(pengajuanCuti.status, "disetujui"),
          lte(pengajuanCuti.tanggalMulai, workDate),
          gte(pengajuanCuti.tanggalSelesai, workDate),
        ),
      )
      .limit(1),
    executor
      .select({
        status: absensiKaryawan.status,
        jamMasuk: absensiKaryawan.jamMasuk,
        jamPulang: absensiKaryawan.jamPulang,
      })
      .from(absensiKaryawan)
      .where(
        and(
          eq(absensiKaryawan.userId, userId),
          eq(absensiKaryawan.tanggal, workDate),
          inArray(absensiKaryawan.sumber, ["arka", "manual"]),
          inArray(absensiKaryawan.status, ["izin", "sakit", "cuti"]),
        ),
      ),
  ]);

  return {
    approvedFullDayLeave: cutiRows.length > 0,
    localLeave: deriveLocalLeaveContext(localRows, workDate),
  };
}

export interface ReminderJobEvaluation {
  jobId: string;
  state: string;
  decision: "terminal" | "eligible" | "suppressed" | "expired";
  reason?: ReminderSuppressionReason | "TERMINAL";
  snapshotId: string | null;
  /** Due/expiry hasil rekomputasi dari jadwal aktual (F4.1-REV-05). */
  dueAt?: Date;
  expiresAt?: Date;
  schedule?: ResolvedAttendanceSchedule;
  effective?: EffectiveAttendanceDay;
}

/**
 * Evaluasi satu job di dalam transaksi: lock hari bersama, snapshot immutable,
 * resolver efektif (ARKA/manual/overlay), cuti/izin lokal, lalu eligibility D-07.
 * Tidak mengubah state job maupun mengirim notifikasi (itu F4.2).
 */
export async function evaluateAttendanceReminderJob(params: {
  jobId: string;
  now?: Date;
  executor: DBTransaction;
  /** Jika true, jangan membuat snapshot/emit apa pun (untuk dry-run F4.3). */
  dryRun?: boolean;
  useLiveSchedule?: boolean;
}): Promise<ReminderJobEvaluation | null> {
  const { jobId, executor, dryRun, useLiveSchedule } = params;
  let now = params.now ?? new Date();

  const [job] = await executor
    .select()
    .from(attendanceReminderJobs)
    .where(eq(attendanceReminderJobs.id, jobId))
    .for("update");

  if (!job) return null;
  if (isTerminalReminderState(job.state)) {
    return {
      jobId: job.id,
      state: job.state,
      decision: "terminal",
      reason: "TERMINAL",
      snapshotId: job.snapshotId,
    };
  }

  // F4.1-REV-01: preflight rollout, status aktif, dan waktu due/expiry SEBELUM
  // membuat snapshot immutable. Job yang belum due, sudah expired, atau tidak
  // eligible tidak boleh membekukan jadwal secara permanen.
  const [remindersEnabled, managedEnabled] = await Promise.all([
    isFeatureEnabledForUser("attendance_reminders", job.userId, executor),
    isFeatureEnabledForUser("attendance_management", job.userId, executor),
  ]);
  const featureEnabled = remindersEnabled && managedEnabled;
  const [userRow] = await executor
    .select({ isActive: users.isActive })
    .from(users)
    .where(eq(users.id, job.userId))
    .limit(1);
  const userActive = userRow?.isActive === true;

  if (!featureEnabled) {
    return {
      jobId: job.id,
      state: job.state,
      decision: "suppressed",
      reason: "FEATURE_DISABLED",
      snapshotId: job.snapshotId,
    };
  }
  if (!userActive) {
    return {
      jobId: job.id,
      state: job.state,
      decision: "suppressed",
      reason: "USER_INACTIVE",
      snapshotId: job.snapshotId,
    };
  }
  // F4.1-REV-05: hitung ulang due/expiry tahap dari jadwal aktual di bawah lock
  // pegawai+work date sebelum membuat snapshot atau menyatakan eligible. Window
  // proyeksi lama tidak boleh dipakai bila shift bergeser sebelum marker diproses.
  await acquireAttendanceDayLock(executor, job.userId, job.workDate);
  // F4.2-REV-01: setelah lock hari diperoleh, pakai waktu aktual (bukan waktu
  // awal batch) sebelum membandingkan due/expiry dan membuat snapshot.
  if (!params.now) now = new Date();
  const previewSchedule = await resolveAttendanceSchedule(
    job.userId,
    job.workDate,
    { now, executor, ...(useLiveSchedule ? { purpose: "live" } : {}) },
  );
  const stagePlan = computeReminderStagePlans(previewSchedule).find(
    (plan) => plan.stage === (job.stage as AttendanceReminderStage),
  );

  if (!stagePlan) {
    return {
      jobId: job.id,
      state: job.state,
      decision: "suppressed",
      reason:
        previewSchedule.state === "holiday" ? "HOLIDAY" : "INVALID_OR_NONWORK",
      snapshotId: job.snapshotId,
    };
  }
  if (now.getTime() >= stagePlan.expiresAt.getTime()) {
    return {
      jobId: job.id,
      state: job.state,
      decision: "expired",
      reason: "STAGE_EXPIRED",
      snapshotId: job.snapshotId,
      dueAt: stagePlan.dueAt,
      expiresAt: stagePlan.expiresAt,
    };
  }
  if (now.getTime() < stagePlan.dueAt.getTime()) {
    return {
      jobId: job.id,
      state: job.state,
      decision: "suppressed",
      reason: "STAGE_NOT_DUE",
      snapshotId: job.snapshotId,
      dueAt: stagePlan.dueAt,
      expiresAt: stagePlan.expiresAt,
    };
  }

  const snapshotId = dryRun || useLiveSchedule
    ? job.snapshotId
    : (
        await ensureAttendanceDaySnapshot(job.userId, job.workDate, executor, now, {
          resolved: previewSchedule,
        })
      ).snapshotId;
  const schedule = previewSchedule;
  const effective = await resolveEffectiveAttendance(job.userId, job.workDate, {
    now,
    executor,
    schedule,
  });
  const leaveContext = await loadReminderLeaveContext(
    executor,
    job.userId,
    job.workDate,
  );

  const eligibility: ReminderEligibilityResult = evaluateReminderEligibility({
    stage: job.stage as AttendanceReminderStage,
    featureEnabled,
    userActive,
    schedule,
    effective,
    approvedFullDayLeave: leaveContext.approvedFullDayLeave,
    localLeave: leaveContext.localLeave,
    dueAt: stagePlan.dueAt,
    expiresAt: stagePlan.expiresAt,
    now,
  });

  if (eligibility.eligible) {
    return {
      jobId: job.id,
      state: job.state,
      decision: "eligible",
      snapshotId,
      dueAt: stagePlan.dueAt,
      expiresAt: stagePlan.expiresAt,
      schedule,
      effective,
    };
  }

  return {
    jobId: job.id,
    state: job.state,
    decision:
      eligibility.reason === "STAGE_EXPIRED" ? "expired" : "suppressed",
    reason: eligibility.reason,
    snapshotId,
    dueAt: stagePlan.dueAt,
    expiresAt: stagePlan.expiresAt,
    schedule,
    effective,
  };
}

export { getReminderStageSide };

/* ────────────────────────────────────────────────────────────────────────────
 * F4.2 — Worker reminder: claim due, evaluasi, enqueue idempoten, observability
 * ──────────────────────────────────────────────────────────────────────────── */

export const ATTENDANCE_REMINDER_MAX_BATCH = 100;
export const ATTENDANCE_REMINDER_LEASE_SECONDS = 60;
export const ATTENDANCE_REMINDER_HORIZON_INTERVAL_MS = 15 * 60 * 1000;
/** Satu kunci event per (user, work date, stage) sesuai ARCHITECTURE F4. */
export const ATTENDANCE_REMINDER_EVENT_NAMESPACE = "attendance-reminder";
export const ATTENDANCE_REMINDER_ENTITY_TYPE = "attendance_reminder";

export function buildAttendanceReminderEventKey(
  workDate: string,
  stage: string,
): string {
  return buildNotificationEventKey(
    ATTENDANCE_REMINDER_EVENT_NAMESPACE,
    workDate,
    stage,
  );
}

export function buildAttendanceReminderContent(
  stage: AttendanceReminderStage,
): { title: string; message: string } {
  switch (stage) {
    case "in_before":
      return {
        title: "Pengingat Masuk",
        message: "Shift Anda akan segera dimulai. Jangan lupa clock-in.",
      };
    case "in_followup":
      return {
        title: "Clock-In Belum Tercatat",
        message:
          "Belum ada clock-in untuk shift ini. Segera catat kehadiran Anda.",
      };
    case "out_after":
      return {
        title: "Pengingat Pulang",
        message: "Waktu pulang telah tiba. Jangan lupa clock-out.",
      };
    case "out_followup":
      return {
        title: "Clock-Out Belum Tercatat",
        message:
          "Belum ada clock-out untuk shift ini. Segera catat jam pulang Anda.",
      };
  }
}

/**
 * Pemetaan hasil evaluasi ke perubahan ledger job. `STAGE_NOT_DUE` akibat
 * jadwal bergeser dijadwalkan ulang dengan due/expiry aktual dan BUKAN hasil
 * terminal. Alasan kalender `NONWORK_OR_HOLIDAY_OR_REBUILD` hanya dipakai jalur
 * rekonsiliasi kalender, bukan evaluasi.
 */
export type ReminderJobUpdate =
  | { type: "keep" }
  | { type: "reschedule"; dueAt: Date; expiresAt: Date }
  | {
      type: "suppressed" | "expired";
      reason: string;
      snapshotId: string | null;
      dueAt?: Date;
      expiresAt?: Date;
    };

export function resolveReminderJobUpdate(
  evaluation: ReminderJobEvaluation,
): ReminderJobUpdate {
  if (evaluation.decision === "terminal") return { type: "keep" };

  if (
    evaluation.reason === "STAGE_NOT_DUE" &&
    evaluation.dueAt &&
    evaluation.expiresAt
  ) {
    return {
      type: "reschedule",
      dueAt: evaluation.dueAt,
      expiresAt: evaluation.expiresAt,
    };
  }

  if (evaluation.decision === "expired") {
    return {
      type: "expired",
      reason: evaluation.reason ?? "STAGE_EXPIRED",
      snapshotId: evaluation.snapshotId,
      dueAt: evaluation.dueAt,
      expiresAt: evaluation.expiresAt,
    };
  }

  if (evaluation.decision === "suppressed") {
    return {
      type: "suppressed",
      reason: evaluation.reason ?? "SUPPRESSED",
      snapshotId: evaluation.snapshotId,
      dueAt: evaluation.dueAt,
      expiresAt: evaluation.expiresAt,
    };
  }

  return { type: "keep" };
}

interface ClaimedReminderJob {
  id: string;
  userId: string;
  workDate: string;
  stage: string;
  dueAt: Date;
  expiresAt: Date;
  claimToken: string;
}

async function reclaimExpiredReminderLeases(now: Date): Promise<number> {
  // Lease habis sebelum evaluasi selesai: kembalikan ke pending agar dicoba lagi.
  // Job yang ternyata sudah lewat expiry akan ditutup terminal oleh evaluator.
  const rows = await db
    .update(attendanceReminderJobs)
    .set({
      state: "pending",
      leaseUntil: null,
      claimToken: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(attendanceReminderJobs.state, "leased"),
        lte(attendanceReminderJobs.leaseUntil, now),
      ),
    )
    .returning({ id: attendanceReminderJobs.id });
  return rows.length;
}

async function claimDueReminderJobs(
  batchSize: number,
  now: Date,
  onDemand: boolean,
): Promise<ClaimedReminderJob[]> {
  const claimToken = `rclaim_${nanoid(18)}`;
  return db.transaction(async (tx) => {
    const dueRows = await tx
      .select({
        id: attendanceReminderJobs.id,
        userId: attendanceReminderJobs.userId,
        workDate: attendanceReminderJobs.workDate,
        stage: attendanceReminderJobs.stage,
        dueAt: attendanceReminderJobs.dueAt,
        expiresAt: attendanceReminderJobs.expiresAt,
      })
      .from(attendanceReminderJobs)
      .where(
        and(
          eq(attendanceReminderJobs.state, "pending"),
          lte(attendanceReminderJobs.dueAt, now),
          onDemand ? gt(attendanceReminderJobs.expiresAt, now) : undefined,
        ),
      )
      .orderBy(attendanceReminderJobs.dueAt, attendanceReminderJobs.id)
      .limit(batchSize)
      .for("update", { skipLocked: true });

    if (dueRows.length === 0) return [];

    await tx
      .update(attendanceReminderJobs)
      .set({
        state: "leased",
        claimToken,
        leaseUntil: sql`now() + (${ATTENDANCE_REMINDER_LEASE_SECONDS} || ' seconds')::interval`,
        updatedAt: now,
      })
      .where(
        inArray(
          attendanceReminderJobs.id,
          dueRows.map((row) => row.id),
        ),
      );

    return dueRows.map((row) => ({
      ...row,
      claimToken,
    }));
  });
}

type ReminderJobOutcome =
  | { status: "skipped" }
  | { status: "terminal" }
  | { status: "emitted" | "duplicate"; dueLagMs: number }
  | { status: "rescheduled"; dueLagMs: number }
  | { status: "suppressed" | "expired"; reason: string; dueLagMs: number };

async function processClaimedReminderJob(
  claimed: ClaimedReminderJob,
  useLiveSchedule = false,
): Promise<ReminderJobOutcome> {
  return db.transaction(async (tx) => {
    const [job] = await tx
      .select()
      .from(attendanceReminderJobs)
      .where(
        and(
          eq(attendanceReminderJobs.id, claimed.id),
          eq(attendanceReminderJobs.state, "leased"),
          eq(attendanceReminderJobs.claimToken, claimed.claimToken),
        ),
      )
      .for("update");

    if (!job) return { status: "skipped" };

    // F4.2-REV-01: evaluate memakai waktu aktual setelah lock hari, bukan waktu
    // awal batch. `evaluatedAt` diambil sesudah evaluasi untuk due-to-evaluated.
    const evaluation = await evaluateAttendanceReminderJob({
      jobId: job.id,
      executor: tx,
      useLiveSchedule,
    });
    if (!evaluation) return { status: "skipped" };

    const evaluatedAt = new Date();
    const dueLagMs = evaluation.dueAt
      ? Math.max(0, evaluatedAt.getTime() - evaluation.dueAt.getTime())
      : 0;

    if (evaluation.decision === "eligible") {
      const expiresAt = evaluation.expiresAt ?? job.expiresAt;
      // Cek expiry sekali lagi tepat sebelum emit bila evaluasi memakan waktu.
      if (evaluatedAt.getTime() >= expiresAt.getTime()) {
        await tx
          .update(attendanceReminderJobs)
          .set({
            state: "expired",
            lastReason: "STAGE_EXPIRED",
            snapshotId: evaluation.snapshotId,
            dueAt: evaluation.dueAt ?? job.dueAt,
            expiresAt,
            leaseUntil: null,
            claimToken: null,
            updatedAt: evaluatedAt,
          })
          .where(
            and(
              eq(attendanceReminderJobs.id, job.id),
              eq(attendanceReminderJobs.state, "leased"),
              eq(attendanceReminderJobs.claimToken, claimed.claimToken),
            ),
          );
        return { status: "expired", reason: "STAGE_EXPIRED", dueLagMs };
      }

      const stage = job.stage as AttendanceReminderStage;
      const content = buildAttendanceReminderContent(stage);
      const emitted = await emitNotification(
        {
          userId: job.userId,
          type: "absensi_reminder",
          title: content.title,
          message: content.message,
          entitasType: ATTENDANCE_REMINDER_ENTITY_TYPE,
          entitasId: job.workDate,
          eventKey: buildAttendanceReminderEventKey(job.workDate, job.stage),
          occurredAt: evaluatedAt,
          expiresAt,
        },
        tx,
      );

      await tx
        .update(attendanceReminderJobs)
        .set({
          state: "emitted",
          snapshotId: evaluation.snapshotId,
          eventId: emitted.eventId,
          dueAt: evaluation.dueAt ?? job.dueAt,
          expiresAt,
          lastReason: null,
          leaseUntil: null,
          claimToken: null,
          updatedAt: evaluatedAt,
        })
        .where(
          and(
            eq(attendanceReminderJobs.id, job.id),
            eq(attendanceReminderJobs.state, "leased"),
            eq(attendanceReminderJobs.claimToken, claimed.claimToken),
          ),
        );

      return {
        status: emitted.duplicate ? "duplicate" : "emitted",
        dueLagMs,
      };
    }

    const update = resolveReminderJobUpdate(evaluation);

    if (update.type === "reschedule") {
      await tx
        .update(attendanceReminderJobs)
        .set({
          state: "pending",
          dueAt: update.dueAt,
          expiresAt: update.expiresAt,
          lastReason: null,
          leaseUntil: null,
          claimToken: null,
          updatedAt: evaluatedAt,
        })
        .where(
          and(
            eq(attendanceReminderJobs.id, job.id),
            eq(attendanceReminderJobs.state, "leased"),
            eq(attendanceReminderJobs.claimToken, claimed.claimToken),
          ),
        );
      return { status: "rescheduled", dueLagMs };
    }

    if (update.type === "suppressed" || update.type === "expired") {
      await tx
        .update(attendanceReminderJobs)
        .set({
          state: update.type,
          lastReason: update.reason,
          snapshotId: update.snapshotId,
          ...(update.dueAt ? { dueAt: update.dueAt } : {}),
          ...(update.expiresAt ? { expiresAt: update.expiresAt } : {}),
          leaseUntil: null,
          claimToken: null,
          updatedAt: evaluatedAt,
        })
        .where(
          and(
            eq(attendanceReminderJobs.id, job.id),
            eq(attendanceReminderJobs.state, "leased"),
            eq(attendanceReminderJobs.claimToken, claimed.claimToken),
          ),
        );
      return { status: update.type, reason: update.reason, dueLagMs };
    }

    return { status: "terminal" };
  });
}

export interface AttendanceReminderRunMetrics {
  dryRun: boolean;
  claimed: number;
  emitted: number;
  duplicate: number;
  rescheduled: number;
  suppressed: number;
  expired: number;
  skipped: number;
  failed: number;
  reclaimed: number;
  maxDueLagMs: number;
  dirtyProcessed: number;
  projected: number;
  horizonSkipped: boolean;
  /** Alasan suppression teragregasi (aman, tanpa PII). */
  reasons: Record<string, number>;
  shadow?: Awaited<ReturnType<typeof compareDueReminderProjection>>;
}

function emptyReminderMetrics(dryRun: boolean): AttendanceReminderRunMetrics {
  return {
    dryRun,
    claimed: 0,
    emitted: 0,
    duplicate: 0,
    rescheduled: 0,
    suppressed: 0,
    expired: 0,
    skipped: 0,
    failed: 0,
    reclaimed: 0,
    maxDueLagMs: 0,
    dirtyProcessed: 0,
    projected: 0,
    horizonSkipped: false,
    reasons: {},
  };
}

/**
 * Rekonsiliasi horizon dibatasi watermark 15 menit (ARCHITECTURE F4). Marker
 * tanggal terdampak selalu diproses lebih dulu agar perubahan jadwal/kalender
 * segera tercermin sebelum due dievaluasi.
 */
async function reconcileAttendanceReminderHorizon(
  now: Date,
  force: boolean,
): Promise<{
  dirtyProcessed: number;
  projected: number;
  horizonSkipped: boolean;
}> {
  const dirty = await processAttendanceReminderDirtyDates({ now });

  const [watermarkRow] = await db
    .select({ watermark: attendanceReminderReconciliation.watermark })
    .from(attendanceReminderReconciliation)
    .where(eq(attendanceReminderReconciliation.jobKey, "horizon"))
    .limit(1);

  const last = watermarkRow?.watermark?.getTime() ?? 0;
  if (
    !force &&
    last > 0 &&
    now.getTime() - last < ATTENDANCE_REMINDER_HORIZON_INTERVAL_MS
  ) {
    return { dirtyProcessed: dirty.processed, projected: 0, horizonSkipped: true };
  }

  const projection = await projectAttendanceReminderHorizon({ now });
  await db
    .insert(attendanceReminderReconciliation)
    .values({ jobKey: "horizon", watermark: now, updatedAt: now })
    .onConflictDoUpdate({
      target: attendanceReminderReconciliation.jobKey,
      set: { watermark: now, updatedAt: now },
    });

  return {
    dirtyProcessed: dirty.processed,
    projected: projection.projected,
    horizonSkipped: false,
  };
}

async function runAttendanceReminderDryRun(
  now: Date,
  batchSize: number,
  metrics: AttendanceReminderRunMetrics,
): Promise<AttendanceReminderRunMetrics> {
  // Tidak claim, tidak emit, tidak menulis. Evaluasi berjalan dalam satu
  // transaksi yang di-commit tanpa perubahan; advisory day lock dilepas.
  await db.transaction(async (tx) => {
    const dueRows = await tx
      .select({
        id: attendanceReminderJobs.id,
        dueAt: attendanceReminderJobs.dueAt,
      })
      .from(attendanceReminderJobs)
      .where(
        and(
          eq(attendanceReminderJobs.state, "pending"),
          lte(attendanceReminderJobs.dueAt, now),
        ),
      )
      .orderBy(attendanceReminderJobs.dueAt, attendanceReminderJobs.id)
      .limit(batchSize);

    for (const row of dueRows) {
      metrics.claimed += 1;
      const evaluation = await evaluateAttendanceReminderJob({
        jobId: row.id,
        executor: tx,
        dryRun: true,
      });
      if (!evaluation) {
        metrics.skipped += 1;
        continue;
      }
      if (evaluation.dueAt) {
        const lag = Math.max(0, Date.now() - evaluation.dueAt.getTime());
        if (lag > metrics.maxDueLagMs) metrics.maxDueLagMs = lag;
      }
      if (evaluation.decision === "eligible") {
        metrics.emitted += 1;
        continue;
      }
      if (evaluation.reason === "STAGE_NOT_DUE") {
        metrics.rescheduled += 1;
        continue;
      }
      if (evaluation.decision === "expired") {
        metrics.expired += 1;
      } else {
        metrics.suppressed += 1;
      }
      const reason = evaluation.reason ?? "UNKNOWN";
      metrics.reasons[reason] = (metrics.reasons[reason] ?? 0) + 1;
    }
  });

  return metrics;
}

/**
 * Siklus worker reminder F4.2:
 * 1) rekonsiliasi marker terdampak + horizon (dibatasi watermark),
 * 2) reclaim lease kedaluwarsa,
 * 3) claim batch due (`FOR UPDATE SKIP LOCKED`, commit sebelum I/O),
 * 4) evaluasi per job dan enqueue notifikasi idempoten dalam transaksi yang sama.
 * Tidak pernah mengirim Web Push; worker push terpisah menjalankan guard final.
 * `dryRun` melewati seluruh langkah tulis dan hanya menghasilkan estimasi.
 */
export async function processAttendanceReminderJobs(params?: {
  now?: Date;
  batchSize?: number;
  dryRun?: boolean;
  forceHorizon?: boolean;
  mode?: "projection" | "on-demand" | "shadow";
}): Promise<AttendanceReminderRunMetrics> {
  const now = params?.now ?? new Date();
  const batchSize = Math.max(
    1,
    Math.min(
      ATTENDANCE_REMINDER_MAX_BATCH,
      params?.batchSize ?? ATTENDANCE_REMINDER_MAX_BATCH,
    ),
  );
  const onDemand = params?.mode === "on-demand";
  const shadow = params?.mode === "shadow" || (onDemand && params?.dryRun === true);
  const dryRun = params?.dryRun === true || shadow;
  const metrics = emptyReminderMetrics(dryRun);

  if (shadow) {
    metrics.shadow = await compareDueReminderProjection(now, await findDueReminderPlans(now));
    return metrics;
  }

  // Dry-run harus bebas efek samping: jangan konsumsi marker, proyeksi, atau
  // update job. Estimasi dihitung dari job pending yang sudah due.
  if (dryRun) {
    return runAttendanceReminderDryRun(now, batchSize, metrics);
  }

  if (onDemand) {
    const due = await findDueReminderPlans(now);
    for (let start = 0; start < due.length; start += ATTENDANCE_REMINDER_MAX_BATCH) {
      const batch = due.slice(start, start + ATTENDANCE_REMINDER_MAX_BATCH);
      metrics.projected += await insertPlannedJobs(db, batch, now, true);
    }
    metrics.horizonSkipped = true;
  } else {
    const horizon = await reconcileAttendanceReminderHorizon(now, params?.forceHorizon === true);
    metrics.dirtyProcessed = horizon.dirtyProcessed;
    metrics.projected = horizon.projected;
    metrics.horizonSkipped = horizon.horizonSkipped;
  }

  metrics.reclaimed = await reclaimExpiredReminderLeases(now);

  const claimed = await claimDueReminderJobs(batchSize, now, onDemand);
  metrics.claimed = claimed.length;

  for (const row of claimed) {
    try {
      const outcome = await processClaimedReminderJob(row, onDemand);
      if ("dueLagMs" in outcome && outcome.dueLagMs > metrics.maxDueLagMs) {
        metrics.maxDueLagMs = outcome.dueLagMs;
      }
      switch (outcome.status) {
        case "emitted":
          metrics.emitted += 1;
          break;
        case "duplicate":
          metrics.duplicate += 1;
          break;
        case "rescheduled":
          metrics.rescheduled += 1;
          break;
        case "suppressed":
          metrics.suppressed += 1;
          metrics.reasons[outcome.reason] =
            (metrics.reasons[outcome.reason] ?? 0) + 1;
          break;
        case "expired":
          metrics.expired += 1;
          metrics.reasons[outcome.reason] =
            (metrics.reasons[outcome.reason] ?? 0) + 1;
          break;
        case "terminal":
          metrics.skipped += 1;
          break;
        case "skipped":
          metrics.skipped += 1;
          break;
      }
    } catch {
      metrics.failed += 1;
      console.error("[attendance-reminders] job failed", {
        jobId: row.id,
      });
    }
  }

  if (metrics.emitted + metrics.duplicate > 0) {
    revalidateNotificationPaths();
  }

  return metrics;
}

/**
 * Guard final sebelum Web Push untuk event reminder. Memeriksa ulang flag,
 * user aktif, jadwal aktual, cuti/izin lokal, konflik, dan sisi yang sudah
 * tercatat. Dipanggil worker push sesaat sebelum request provider.
 */
export async function evaluateAttendanceReminderPushGuard(params: {
  eventId: string;
  now?: Date;
}): Promise<{ allow: boolean; reason?: string; dueAt?: Date; expiresAt?: Date }> {
  const now = params.now ?? new Date();

  const [job] = await db
    .select({
      id: attendanceReminderJobs.id,
      userId: attendanceReminderJobs.userId,
      workDate: attendanceReminderJobs.workDate,
      stage: attendanceReminderJobs.stage,
      state: attendanceReminderJobs.state,
    })
    .from(attendanceReminderJobs)
    .where(eq(attendanceReminderJobs.eventId, params.eventId))
    .limit(1);

  if (!job) return { allow: false, reason: "REMINDER_JOB_MISSING" };
  if (job.state !== "emitted") {
    return { allow: false, reason: "REMINDER_NOT_EMITTED" };
  }

  const [remindersEnabled, managedEnabled] = await Promise.all([
    isFeatureEnabledForUser("attendance_reminders", job.userId),
    isFeatureEnabledForUser("attendance_management", job.userId),
  ]);
  if (!remindersEnabled || !managedEnabled) {
    return { allow: false, reason: "FEATURE_DISABLED" };
  }

  const [userRow] = await db
    .select({ isActive: users.isActive })
    .from(users)
    .where(eq(users.id, job.userId))
    .limit(1);
  if (userRow?.isActive !== true) {
    return { allow: false, reason: "USER_INACTIVE" };
  }

  const schedule = await resolveAttendanceSchedule(job.userId, job.workDate, {
    now,
    purpose: "live",
  });
  const stagePlan = computeReminderStagePlans(schedule).find(
    (plan) => plan.stage === (job.stage as AttendanceReminderStage),
  );
  if (!stagePlan) {
    return {
      allow: false,
      reason: schedule.state === "holiday" ? "HOLIDAY" : "INVALID_OR_NONWORK",
    };
  }
  if (now.getTime() >= stagePlan.expiresAt.getTime()) {
    return { allow: false, reason: "STAGE_EXPIRED", expiresAt: stagePlan.expiresAt };
  }

  const effective = await resolveEffectiveAttendance(job.userId, job.workDate, {
    now,
    schedule,
  });
  const leaveContext = await loadReminderLeaveContext(
    db,
    job.userId,
    job.workDate,
  );

  const eligibility: ReminderEligibilityResult = evaluateReminderEligibility({
    stage: job.stage as AttendanceReminderStage,
    featureEnabled: true,
    userActive: true,
    schedule,
    effective,
    approvedFullDayLeave: leaveContext.approvedFullDayLeave,
    localLeave: leaveContext.localLeave,
    dueAt: stagePlan.dueAt,
    expiresAt: stagePlan.expiresAt,
    now,
  });

  if (!eligibility.eligible) {
    if (eligibility.reason === "STAGE_NOT_DUE") {
      return {
        allow: false,
        reason: eligibility.reason,
        dueAt: stagePlan.dueAt,
        expiresAt: stagePlan.expiresAt,
      };
    }
    return { allow: false, reason: eligibility.reason };
  }

  return { allow: true, expiresAt: stagePlan.expiresAt };
}
