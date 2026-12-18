import "server-only";

import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/server/db";
import {
  absensiKaryawan,
  attendanceDaySnapshots,
  attendanceGroupMemberships,
  cutiApprovalSteps,
  pengajuanCuti,
  saldoCutiTahunan,
  users,
} from "@/server/db/schema";
import type { Capability } from "@/lib/rbac/capabilities";
import {
  resolveEffectiveAttendanceBatch,
  type EffectiveAttendanceDay,
} from "@/server/lib/attendance-effective";
import { pendingCutiForApprover } from "@/server/lib/cuti-access";
import {
  addDaysToIsoDate,
  getCurrentYearInJakarta,
  getMonthRangeInJakarta,
  getTodayIsoInJakarta,
} from "@/lib/utils";

export type DashboardAttendanceScope = "all" | "mine" | null;
export type DashboardCutiScope = "approval" | "mine" | null;
export type DashboardSaldoCutiScope = "all" | "mine" | null;

export interface IndependentKepegawaianScopes {
  attendanceScope: DashboardAttendanceScope;
  /** True bila user memiliki capability global `cuti:approve` atau Super Admin */
  hasGlobalCutiApprove: boolean;
  /** True bila user boleh melihat/mengajukan pengajuan cuti milik sendiri */
  canViewOwnCuti: boolean;
  /**
   * Scope saldo cuti dievaluasi terpisah.
   * Sesuai PO-01: `saldo_cuti:view_all` TIDAK memberikan hak baca ke `pengajuan_cuti` pegawai lain.
   */
  saldoCutiScope: DashboardSaldoCutiScope;
}

export interface EffectiveDailyAttendanceCounts {
  /** PO-01: hadirTepatWaktu + terlambat + dinasLuar (tanpa double counting) */
  hadirHariIni: number;
  hadirTepatWaktuHariIni: number;
  terlambatHariIni: number;
  dinasLuarHariIni: number;
  alphaHariIni: number;
  cutiHariIni: number;
  izinSakitHariIni: number;
  konflikHariIni: number;
}

export interface ScopedKepegawaianComputationInput {
  userId: string;
  scopes: IndependentKepegawaianScopes;
  now?: Date;
}

export interface DashboardKepegawaianMetricsResult {
  attendanceScope: DashboardAttendanceScope;
  absensiHadirHariIni: number;
  absensiHadirTepatWaktuHariIni: number;
  absensiDinasLuarHariIni: number;
  absensiTerlambatHariIni: number;
  absensiAlphaHariIni: number;
  cutiScope: DashboardCutiScope;
  cutiMenungguApproval: number;
  cutiDisetujuiBulanIni: number;
  ownCutiMenunggu: number | null;
  ownCutiDisetujuiBulanIni: number | null;
  saldoCutiScope: DashboardSaldoCutiScope;
  ownSisaCutiTahunan: number | null;
}

export interface DashboardPendingCutiRow {
  id: string;
  userName: string | null;
  jenisCuti: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  jumlahHari: number;
  alasan: string | null;
  createdAt: string;
}

const EFFECTIVE_USER_CHUNK_SIZE = 20;

/**
 * Fungsi murni untuk memetakan capability & attendance access menjadi 4 scope
 * RBAC kepegawaian yang sepenuhnya independen (PO-01).
 */
export function resolveIndependentKepegawaianScopes(params: {
  capabilities: readonly Capability[];
  isSuperAdmin: boolean;
  attendanceAccess: {
    isActive: boolean;
    canViewAbsensi: boolean;
    canViewAllAttendanceReport: boolean;
  } | null;
}): IndependentKepegawaianScopes {
  const { capabilities, isSuperAdmin, attendanceAccess } = params;
  const capSet = new Set(capabilities);

  let attendanceScope: DashboardAttendanceScope = null;
  if (attendanceAccess?.isActive) {
    if (attendanceAccess.canViewAllAttendanceReport) {
      attendanceScope = "all";
    } else if (attendanceAccess.canViewAbsensi) {
      attendanceScope = "mine";
    }
  }

  const hasGlobalCutiApprove =
    isSuperAdmin || capSet.has("cuti:approve");

  const canViewOwnCuti =
    isSuperAdmin ||
    capSet.has("cuti:view") ||
    capSet.has("cuti:create");

  let saldoCutiScope: DashboardSaldoCutiScope = null;
  if (
    isSuperAdmin ||
    capSet.has("saldo_cuti:view_all") ||
    capSet.has("saldo_cuti:manage")
  ) {
    saldoCutiScope = "all";
  } else if (capSet.has("saldo_cuti:view")) {
    saldoCutiScope = "mine";
  }

  return {
    attendanceScope,
    hasGlobalCutiApprove,
    canViewOwnCuti,
    saldoCutiScope,
  };
}

export function hasAnyKepegawaianDashboardScope(
  scopes: IndependentKepegawaianScopes,
): boolean {
  return (
    scopes.attendanceScope !== null ||
    scopes.hasGlobalCutiApprove ||
    scopes.canViewOwnCuti ||
    scopes.saldoCutiScope !== null
  );
}

/**
 * Fingerprint stabil untuk cache key agar perubahan RBAC user tidak pernah
 * membaca hasil cache dari scope lama.
 */
export function buildKepegawaianScopeSignature(
  scopes: IndependentKepegawaianScopes,
): string {
  return [
    `att:${scopes.attendanceScope ?? "none"}`,
    `app:${scopes.hasGlobalCutiApprove ? "1" : "0"}`,
    `own:${scopes.canViewOwnCuti ? "1" : "0"}`,
    `sld:${scopes.saldoCutiScope ?? "none"}`,
  ].join("|");
}

function isVisibleEffectiveDayForDashboard(
  scope: "mine" | "all",
  d: EffectiveAttendanceDay,
): boolean {
  if (scope === "mine") return true;
  return (
    d.schedule.state !== "legacy" ||
    d.checkIn.at !== null ||
    d.checkOut.at !== null ||
    d.status !== null
  );
}

/**
 * Akumulasi murni hari absensi efektif tanpa double counting (PO-01):
 * Setiap `(userId, workDate)` menghasilkan tepat satu `EffectiveAttendanceDay`
 * dengan `status` tunggal (`"hadir" | "terlambat" | "dinas_luar" | "cuti" | "sakit" | "izin" | "alpha" | null`).
 */
export function summarizeEffectiveAttendanceDays(
  days: readonly EffectiveAttendanceDay[],
  scope: "mine" | "all",
): EffectiveDailyAttendanceCounts {
  const counts: EffectiveDailyAttendanceCounts = {
    hadirHariIni: 0,
    hadirTepatWaktuHariIni: 0,
    terlambatHariIni: 0,
    dinasLuarHariIni: 0,
    alphaHariIni: 0,
    cutiHariIni: 0,
    izinSakitHariIni: 0,
    konflikHariIni: 0,
  };

  const seenUserDates = new Set<string>();

  for (const day of days) {
    if (!isVisibleEffectiveDayForDashboard(scope, day)) continue;
    const dedupKey = `${day.userId}:${day.workDate}`;
    if (seenUserDates.has(dedupKey)) continue;
    seenUserDates.add(dedupKey);

    if (day.status === "hadir") {
      counts.hadirTepatWaktuHariIni += 1;
      counts.hadirHariIni += 1;
    } else if (day.status === "terlambat") {
      counts.terlambatHariIni += 1;
      counts.hadirHariIni += 1;
    } else if (day.status === "dinas_luar") {
      counts.dinasLuarHariIni += 1;
      counts.hadirHariIni += 1;
    } else if (day.status === "alpha") {
      counts.alphaHariIni += 1;
    } else if (day.status === "cuti") {
      counts.cutiHariIni += 1;
    } else if (day.status === "izin" || day.status === "sakit") {
      counts.izinSakitHariIni += 1;
    }

    if (day.conflictReason) {
      counts.konflikHariIni += 1;
    }
  }

  return counts;
}

async function loadCandidateUserIdsForDate(
  scope: "mine" | "all",
  selfUserId: string,
  workDate: string,
): Promise<string[]> {
  if (scope === "mine") {
    const [selfRow] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, selfUserId), eq(users.isActive, true)))
      .limit(1);
    return selfRow ? [selfRow.id] : [];
  }

  const expandedFrom = addDaysToIsoDate(workDate, -1);
  const expandedTo = addDaysToIsoDate(workDate, 1);

  const [memberRows, snapRows, localAttRows, cutiRows] = await Promise.all([
    db
      .select({ userId: attendanceGroupMemberships.userId })
      .from(attendanceGroupMemberships)
      .where(
        and(
          lte(attendanceGroupMemberships.effectiveFrom, workDate),
          or(
            isNull(attendanceGroupMemberships.effectiveTo),
            sql`${attendanceGroupMemberships.effectiveTo} > ${workDate}`,
          ),
        ),
      ),
    db
      .select({ userId: attendanceDaySnapshots.userId })
      .from(attendanceDaySnapshots)
      .where(eq(attendanceDaySnapshots.workDate, workDate)),
    db
      .select({ userId: absensiKaryawan.userId })
      .from(absensiKaryawan)
      .where(
        and(
          isNotNull(absensiKaryawan.userId),
          ne(absensiKaryawan.sumber, "dingtalk"),
          gte(absensiKaryawan.tanggal, expandedFrom),
          lte(absensiKaryawan.tanggal, expandedTo),
        ),
      ),
    db
      .select({ userId: pengajuanCuti.userId })
      .from(pengajuanCuti)
      .where(
        and(
          eq(pengajuanCuti.status, "disetujui"),
          lte(pengajuanCuti.tanggalMulai, workDate),
          gte(pengajuanCuti.tanggalSelesai, workDate),
        ),
      ),
  ]);

  const candidateIds = Array.from(
    new Set(
      [
        ...memberRows.map((r) => r.userId),
        ...snapRows.map((r) => r.userId),
        ...localAttRows
          .map((r) => r.userId)
          .filter((id): id is string => Boolean(id)),
        ...cutiRows.map((r) => r.userId),
      ].filter(Boolean),
    ),
  );

  if (candidateIds.length === 0) return [];

  const activeUsers = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isActive, true), inArray(users.id, candidateIds)))
    .orderBy(asc(users.id));

  return activeUsers.map((u) => u.id);
}

export async function computeEffectiveDailyAttendanceForDashboard(params: {
  scope: "mine" | "all";
  userId: string;
  workDate: string;
  now?: Date;
}): Promise<EffectiveDailyAttendanceCounts> {
  const { scope, userId, workDate, now = new Date() } = params;
  const targetUserIds = await loadCandidateUserIdsForDate(scope, userId, workDate);

  if (targetUserIds.length === 0) {
    return summarizeEffectiveAttendanceDays([], scope);
  }

  const allDays: EffectiveAttendanceDay[] = [];
  for (let i = 0; i < targetUserIds.length; i += EFFECTIVE_USER_CHUNK_SIZE) {
    const chunk = targetUserIds.slice(i, i + EFFECTIVE_USER_CHUNK_SIZE);
    const chunkDays = await resolveEffectiveAttendanceBatch({
      userIds: chunk,
      from: workDate,
      to: workDate,
      now,
    });
    allDays.push(...chunkDays);
  }

  return summarizeEffectiveAttendanceDays(allDays, scope);
}

export async function computeScopedKepegawaianMetrics(
  input: ScopedKepegawaianComputationInput,
): Promise<DashboardKepegawaianMetricsResult> {
  const { userId, scopes, now = new Date() } = input;
  const todayWib = getTodayIsoInJakarta(now);
  const { start: monthStart, end: monthEnd } = getMonthRangeInJakarta(now);
  const currentYear = getCurrentYearInJakarta(now);

  // Cek apakah user ditugaskan sebagai step approver cuti aktif walaupun tidak punya global `cuti:approve`
  const assignedStepPendingPromise = !scopes.hasGlobalCutiApprove
    ? db
        .select({ count: sql<number>`count(*)::int` })
        .from(pengajuanCuti)
        .where(pendingCutiForApprover(userId, false))
    : Promise.resolve([{ count: 0 }]);

  const [
    attendanceCounts,
    globalPendingCuti,
    globalApprovedMonthCuti,
    assignedStepPending,
    ownCutiAgg,
    ownSaldoRow,
  ] = await Promise.all([
    scopes.attendanceScope
      ? computeEffectiveDailyAttendanceForDashboard({
          scope: scopes.attendanceScope,
          userId,
          workDate: todayWib,
          now,
        })
      : Promise.resolve(null),
    scopes.hasGlobalCutiApprove
      ? db
          .select({ count: sql<number>`count(*)::int` })
          .from(pengajuanCuti)
          .where(eq(pengajuanCuti.status, "diajukan"))
      : Promise.resolve(null),
    scopes.hasGlobalCutiApprove
      ? db
          .select({ count: sql<number>`count(*)::int` })
          .from(pengajuanCuti)
          .where(
            and(
              eq(pengajuanCuti.status, "disetujui"),
              lte(pengajuanCuti.tanggalMulai, monthEnd),
              gte(pengajuanCuti.tanggalSelesai, monthStart),
            ),
          )
      : Promise.resolve(null),
    assignedStepPendingPromise,
    scopes.canViewOwnCuti
      ? db
          .select({
            pending: sql<number>`count(*) filter (where ${pengajuanCuti.status} = 'diajukan')::int`,
            approvedThisMonth: sql<number>`count(*) filter (where ${pengajuanCuti.status} = 'disetujui' and ${pengajuanCuti.tanggalMulai} <= ${monthEnd} and ${pengajuanCuti.tanggalSelesai} >= ${monthStart})::int`,
          })
          .from(pengajuanCuti)
          .where(eq(pengajuanCuti.userId, userId))
      : Promise.resolve(null),
    scopes.saldoCutiScope !== null
      ? db
          .select({ sisaCuti: saldoCutiTahunan.sisaCuti })
          .from(saldoCutiTahunan)
          .where(
            and(
              eq(saldoCutiTahunan.userId, userId),
              eq(saldoCutiTahunan.tahun, currentYear),
            ),
          )
          .limit(1)
      : Promise.resolve(null),
  ]);

  const assignedPendingCount = assignedStepPending[0]?.count ?? 0;
  const hasApprovalDuty = scopes.hasGlobalCutiApprove || assignedPendingCount > 0;

  let cutiScope: DashboardCutiScope = null;
  let cutiMenungguApproval = 0;
  let cutiDisetujuiBulanIni = 0;

  if (hasApprovalDuty) {
    cutiScope = "approval";
    cutiMenungguApproval = scopes.hasGlobalCutiApprove
      ? (globalPendingCuti?.[0]?.count ?? 0)
      : assignedPendingCount;
    cutiDisetujuiBulanIni = scopes.hasGlobalCutiApprove
      ? (globalApprovedMonthCuti?.[0]?.count ?? 0)
      : 0;
  } else if (scopes.canViewOwnCuti) {
    cutiScope = "mine";
    cutiMenungguApproval = ownCutiAgg?.[0]?.pending ?? 0;
    cutiDisetujuiBulanIni = ownCutiAgg?.[0]?.approvedThisMonth ?? 0;
  }

  return {
    attendanceScope: scopes.attendanceScope,
    absensiHadirHariIni: attendanceCounts?.hadirHariIni ?? 0,
    absensiHadirTepatWaktuHariIni: attendanceCounts?.hadirTepatWaktuHariIni ?? 0,
    absensiDinasLuarHariIni: attendanceCounts?.dinasLuarHariIni ?? 0,
    absensiTerlambatHariIni: attendanceCounts?.terlambatHariIni ?? 0,
    absensiAlphaHariIni: attendanceCounts?.alphaHariIni ?? 0,
    cutiScope,
    cutiMenungguApproval,
    cutiDisetujuiBulanIni,
    ownCutiMenunggu: scopes.canViewOwnCuti ? (ownCutiAgg?.[0]?.pending ?? 0) : null,
    ownCutiDisetujuiBulanIni: scopes.canViewOwnCuti
      ? (ownCutiAgg?.[0]?.approvedThisMonth ?? 0)
      : null,
    saldoCutiScope: scopes.saldoCutiScope,
    ownSisaCutiTahunan:
      scopes.saldoCutiScope !== null ? (ownSaldoRow?.[0]?.sisaCuti ?? null) : null,
  };
}

/**
 * Mengambil daftar pengajuan cuti yang menunggu persetujuan HANYA bagi user
 * yang berwenang melakukan approval (`cuti:approve` atau step approver aktif).
 * Pengguna yang hanya memiliki `saldo_cuti:view_all` tidak pernah menerima daftar ini (PO-01).
 */
export async function getScopedPendingCutiList(params: {
  userId: string;
  hasGlobalCutiApprove: boolean;
  limit?: number;
}): Promise<DashboardPendingCutiRow[] | null> {
  const { userId, hasGlobalCutiApprove, limit = 5 } = params;

  if (!hasGlobalCutiApprove) {
    // Cek apakah ada pengajuan yang secara eksplisit menunjuk user ini sebagai approver tahap berjalan
    const rows = await db
      .select({
        id: pengajuanCuti.id,
        userName: users.namaLengkap,
        jenisCuti: pengajuanCuti.jenisCuti,
        tanggalMulai: pengajuanCuti.tanggalMulai,
        tanggalSelesai: pengajuanCuti.tanggalSelesai,
        jumlahHari: pengajuanCuti.jumlahHari,
        alasan: pengajuanCuti.alasan,
        createdAt: pengajuanCuti.createdAt,
      })
      .from(pengajuanCuti)
      .innerJoin(
        cutiApprovalSteps,
        eq(cutiApprovalSteps.pengajuanCutiId, pengajuanCuti.id),
      )
      .leftJoin(users, eq(pengajuanCuti.userId, users.id))
      .where(
        and(
          eq(pengajuanCuti.status, "diajukan"),
          eq(cutiApprovalSteps.approverId, userId),
          eq(cutiApprovalSteps.status, "menunggu"),
          sql`${cutiApprovalSteps.stepOrder} = ${pengajuanCuti.currentStep}`,
          ne(pengajuanCuti.userId, userId),
        ),
      )
      .orderBy(desc(pengajuanCuti.createdAt))
      .limit(limit);

    if (rows.length === 0) return null;
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  const rows = await db
    .select({
      id: pengajuanCuti.id,
      userName: users.namaLengkap,
      jenisCuti: pengajuanCuti.jenisCuti,
      tanggalMulai: pengajuanCuti.tanggalMulai,
      tanggalSelesai: pengajuanCuti.tanggalSelesai,
      jumlahHari: pengajuanCuti.jumlahHari,
      alasan: pengajuanCuti.alasan,
      createdAt: pengajuanCuti.createdAt,
    })
    .from(pengajuanCuti)
    .leftJoin(users, eq(pengajuanCuti.userId, users.id))
    .where(eq(pengajuanCuti.status, "diajukan"))
    .orderBy(desc(pengajuanCuti.createdAt))
    .limit(limit);

  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}
