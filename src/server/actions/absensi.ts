"use server";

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
import { gpsTable } from "@/server/lib/attendance-gps";
import { z } from "zod";
import { buildTable, legend } from "@/lib/attendance-report";
import { writeAuditLog } from "@/server/lib/audit";
import { db } from "@/server/db";
import {
  absensiKaryawan,
  attendanceDaySnapshots,
  attendanceGroupMemberships,
  pengajuanCuti,
  users,
} from "@/server/db/schema";
import { getAttendanceAccess } from "@/server/actions/auth";
import {
  effectiveAttendanceStatsSchema,
  listEffectiveAttendanceSchema,
} from "@/lib/validators/attendance-management.schema";
import {
  resolveEffectiveAttendanceBatch,
  type EffectiveAttendanceDay,
} from "@/server/lib/attendance-effective";
import { addDaysToIsoDate, parseIsoDateInJakarta } from "@/lib/utils";

export type AbsensiRow = {
  id: string;
  userId: string | null;
  namaUser: string | null;
  dingtalkNama: string | null;
  tanggal: string;
  jamMasuk: Date | null;
  jamPulang: Date | null;
  status: string;
  modeKerja: string;
  keterlambatanMenit: number | null;
  sumber: string;
};

async function requireAttendanceReadAccess() {
  const access = await getAttendanceAccess();
  if (!access) throw new Error("Unauthorized");
  if (!access.isActive) throw new Error("Forbidden");
  return access;
}

function resolveReportUserId(
  access: Awaited<ReturnType<typeof requireAttendanceReadAccess>>,
  scope: "mine" | "all",
  requestedUserId?: string,
): string | undefined {
  if (requestedUserId != null && typeof requestedUserId !== "string") {
    throw new Error("Forbidden");
  }
  if (scope === "all") {
    if (!access.canViewAllAttendanceReport) throw new Error("Forbidden");
    return requestedUserId || undefined;
  }
  if (!access.canViewAbsensi || (requestedUserId && requestedUserId !== access.userId)) {
    throw new Error("Forbidden");
  }
  return access.userId;
}

/**
 * Rekap raw mengikutsertakan histori DingTalk. Baris tanpa pemilik hanya muncul
 * dalam rekap lintas pegawai tanpa filter userId.
 */
export async function listAbsensiKaryawan(opts?: {
  userId?: string;
  tanggalMulai?: string;
  tanggalSelesai?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}) {
  const access = await requireAttendanceReadAccess();
  const scope = access.canViewAllAttendanceReport ? "all" : "mine";
  const userId = resolveReportUserId(access, scope, opts?.userId);

  const page = Math.max(1, opts?.page ?? 1);
  const pageSize = Math.min(500, Math.max(1, opts?.pageSize ?? 50));
  const offset = (page - 1) * pageSize;

  const conditions: ReturnType<typeof eq>[] = [];

  if (userId !== undefined) conditions.push(eq(absensiKaryawan.userId, userId));
  if (opts?.status)
    conditions.push(
      eq(
        absensiKaryawan.status,
        opts.status as typeof absensiKaryawan.$inferSelect.status,
      ),
    );
  if (opts?.tanggalMulai)
    conditions.push(gte(absensiKaryawan.tanggal, opts.tanggalMulai));
  if (opts?.tanggalSelesai)
    conditions.push(lte(absensiKaryawan.tanggal, opts.tanggalSelesai));

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [totalRow, rows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(absensiKaryawan)
      .where(where),
    db
      .select({
        id: absensiKaryawan.id,
        userId: absensiKaryawan.userId,
        namaUser: users.namaLengkap,
        dingtalkNama: absensiKaryawan.dingtalkNama,
        tanggal: absensiKaryawan.tanggal,
        jamMasuk: absensiKaryawan.jamMasuk,
        jamPulang: absensiKaryawan.jamPulang,
        status: absensiKaryawan.status,
        modeKerja: absensiKaryawan.modeKerja,
        keterlambatanMenit: absensiKaryawan.keterlambatanMenit,
        sumber: absensiKaryawan.sumber,
      })
      .from(absensiKaryawan)
      .leftJoin(users, eq(absensiKaryawan.userId, users.id))
      .where(where)
      .orderBy(desc(absensiKaryawan.tanggal), desc(absensiKaryawan.id))
      .limit(pageSize)
      .offset(offset),
  ]);

  return {
    rows,
    total: totalRow[0]?.total ?? 0,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil((totalRow[0]?.total ?? 0) / pageSize)),
  };
}

export type AbsensiStats = {
  hadir: number;
  terlambat: number;
  alpha: number;
  cuti: number;
  sakit: number;
  total: number;
};

export async function getAbsensiStats(opts?: {
  userId?: string;
  tanggalMulai?: string;
  tanggalSelesai?: string;
}): Promise<AbsensiStats> {
  const access = await requireAttendanceReadAccess();
  const scope = access.canViewAllAttendanceReport ? "all" : "mine";
  const userId = resolveReportUserId(access, scope, opts?.userId);

  const conditions: ReturnType<typeof eq | typeof gte | typeof lte>[] = [];

  if (userId !== undefined) conditions.push(eq(absensiKaryawan.userId, userId));
  if (opts?.tanggalMulai)
    conditions.push(gte(absensiKaryawan.tanggal, opts.tanggalMulai));
  if (opts?.tanggalSelesai)
    conditions.push(lte(absensiKaryawan.tanggal, opts.tanggalSelesai));

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db
    .select({
      status: absensiKaryawan.status,
      count: sql<number>`count(*)::int`,
    })
    .from(absensiKaryawan)
    .where(where)
    .groupBy(absensiKaryawan.status);

  const stats: AbsensiStats = {
    hadir: 0,
    terlambat: 0,
    alpha: 0,
    cuti: 0,
    sakit: 0,
    total: 0,
  };

  for (const row of rows) {
    if (row.status === "hadir") stats.hadir = row.count;
    else if (row.status === "terlambat") stats.terlambat = row.count;
    else if (row.status === "alpha") stats.alpha = row.count;
    else if (row.status === "cuti") stats.cuti = row.count;
    else if (row.status === "sakit") stats.sakit = row.count;
    stats.total += row.count;
  }

  return stats;
}

export async function getAttendanceLocationDetail(recordId: string) {
  const access = await requireAttendanceReadAccess();
  if (!access.canViewAbsensi && !access.canViewOtherAttendanceLocation) {
    throw new Error("Forbidden");
  }
  if (typeof recordId !== "string" || !recordId.trim() || recordId.length > 256) {
    throw new Error("Not Found");
  }

  const [detail] = await db
    .select({
      tanggal: absensiKaryawan.tanggal,
      latMasuk: absensiKaryawan.latMasuk,
      lngMasuk: absensiKaryawan.lngMasuk,
      jarakMasukMeter: absensiKaryawan.jarakMasukMeter,
      latPulang: absensiKaryawan.latPulang,
      lngPulang: absensiKaryawan.lngPulang,
      jarakPulangMeter: absensiKaryawan.jarakPulangMeter,
      catatan: absensiKaryawan.catatan,
    })
    .from(absensiKaryawan)
    .where(and(
      eq(absensiKaryawan.id, recordId),
      access.canViewOtherAttendanceLocation
        ? undefined
        : eq(absensiKaryawan.userId, access.userId),
    ))
    .limit(1);

  if (!detail) throw new Error("Not Found");
  return detail;
}

// ─── FASE 2 (F2.3): REKAP ABSENSI EFEKTIF BEROTORISASI (MINE / ALL) ──────────

export interface EffectiveAttendanceRowDto {
  userId: string;
  namaUser: string;
  workDate: string;
  schedule: {
    state: string;
    groupName: string | null;
    shiftName: string | null;
    startTime: string | null;
    endTime: string | null;
    endDayOffset: 0 | 1 | null;
    holidayLabel: string | null;
    fromSnapshot: boolean;
  };
  checkIn: {
    at: string | null;
    source: "arka" | "manual" | "correction" | null;
    evidenceId: string | null;
  };
  checkOut: {
    at: string | null;
    source: "arka" | "manual" | "correction" | null;
    evidenceId: string | null;
  };
  status: string | null;
  modeKerja: string;
  lateMinutes: number;
  conflictReason: string | null;
}

export interface EffectiveAttendanceStatsDto {
  hadir: number;
  terlambat: number;
  dinasLuar: number;
  cuti: number;
  sakit: number;
  izin: number;
  alpha: number;
  konflik: number;
  total: number;
}

export interface EffectiveAttendanceListResponse {
  scope: "mine" | "all";
  from: string;
  to: string;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
  rows: EffectiveAttendanceRowDto[];
  stats: EffectiveAttendanceStatsDto | null;
}

const MAX_EFFECTIVE_RANGE_DAYS = 31;
const EFFECTIVE_USER_CHUNK_SIZE = 20;

function isVisibleEffectiveDay(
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

function mapEffectiveDayToDto(
  d: EffectiveAttendanceDay,
  nameById: ReadonlyMap<string, string>,
): EffectiveAttendanceRowDto {
  return {
    userId: d.userId,
    namaUser: nameById.get(d.userId) ?? "-",
    workDate: d.workDate,
    schedule: {
      state: d.schedule.state,
      groupName: d.schedule.groupName,
      shiftName: d.schedule.shiftName,
      startTime: d.schedule.startTime,
      endTime: d.schedule.endTime,
      endDayOffset: d.schedule.endDayOffset,
      holidayLabel: d.schedule.holidayLabel,
      fromSnapshot: d.schedule.fromSnapshot,
    },
    checkIn: {
      at: d.checkIn.at ? d.checkIn.at.toISOString() : null,
      source: d.checkIn.source,
      evidenceId: d.checkIn.evidenceId,
    },
    checkOut: {
      at: d.checkOut.at ? d.checkOut.at.toISOString() : null,
      source: d.checkOut.source,
      evidenceId: d.checkOut.evidenceId,
    },
    status: d.status,
    modeKerja: d.modeKerja,
    lateMinutes: d.lateMinutes,
    conflictReason: d.conflictReason,
  };
}

/**
 * Mengambil kandidat pegawai aktif yang relevan untuk rentang `[from, to]` pada `scope: "all"`
 * agar pegawai tanpa membership/snapshot/catatan lokal/cuti tidak memicu resolusi sia-sia (F2-REV-06).
 */
async function loadEffectiveTargetUsers(params: {
  scope: "mine" | "all";
  selfUserId: string;
  filterUserId?: string;
  from: string;
  to: string;
}): Promise<Array<{ id: string; namaLengkap: string }>> {
  const { scope, selfUserId, filterUserId, from, to } = params;

  if (scope === "mine") {
    const [selfRow] = await db
      .select({ id: users.id, namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, selfUserId))
      .limit(1);
    return selfRow ? [selfRow] : [];
  }

  if (filterUserId) {
    const [oneRow] = await db
      .select({ id: users.id, namaLengkap: users.namaLengkap })
      .from(users)
      .where(and(eq(users.id, filterUserId), eq(users.isActive, true)))
      .limit(1);
    return oneRow ? [oneRow] : [];
  }

  const expandedFrom = addDaysToIsoDate(from, -1);
  const expandedTo = addDaysToIsoDate(to, 1);

  const [memberRows, snapRows, localAttRows, cutiRows] = await Promise.all([
    db
      .select({ userId: attendanceGroupMemberships.userId })
      .from(attendanceGroupMemberships)
      .where(
        and(
          lte(attendanceGroupMemberships.effectiveFrom, to),
          or(
            isNull(attendanceGroupMemberships.effectiveTo),
            sql`${attendanceGroupMemberships.effectiveTo} > ${from}`,
          ),
        ),
      ),
    db
      .select({ userId: attendanceDaySnapshots.userId })
      .from(attendanceDaySnapshots)
      .where(
        and(
          gte(attendanceDaySnapshots.workDate, from),
          lte(attendanceDaySnapshots.workDate, to),
        ),
      ),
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
          lte(pengajuanCuti.tanggalMulai, to),
          gte(pengajuanCuti.tanggalSelesai, from),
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

  return db
    .select({ id: users.id, namaLengkap: users.namaLengkap })
    .from(users)
    .where(and(eq(users.isActive, true), inArray(users.id, candidateIds)))
    .orderBy(asc(users.namaLengkap), asc(users.id));
}

function accumulateStats(
  stats: EffectiveAttendanceStatsDto,
  day: EffectiveAttendanceDay,
): void {
  stats.total += 1;
  if (day.status === "hadir") stats.hadir += 1;
  else if (day.status === "terlambat") stats.terlambat += 1;
  else if (day.status === "dinas_luar") stats.dinasLuar += 1;
  else if (day.status === "cuti") stats.cuti += 1;
  else if (day.status === "sakit") stats.sakit += 1;
  else if (day.status === "izin") stats.izin += 1;
  else if (day.status === "alpha") stats.alpha += 1;
  if (day.conflictReason) stats.konflik += 1;
}

/**
 * Agregat terpisah untuk rekap absensi efektif (F2-REV-06) agar pengambilan halaman
 * (`includeStats: false`) tidak mengulang komputasi statistik seluruh pegawai di setiap klik halaman.
 */
export async function getEffectiveAttendanceStats(
  input: unknown,
): Promise<EffectiveAttendanceStatsDto> {
  const access = await requireAttendanceReadAccess();
  const parsed = effectiveAttendanceStatsSchema.parse(input);
  const { scope, from, to } = parsed;
  const userId = resolveReportUserId(access, scope, parsed.userId);

  const startMs = parseIsoDateInJakarta(from).getTime();
  const endMs = parseIsoDateInJakarta(to).getTime();
  const daySpan = Math.floor((endMs - startMs) / (24 * 60 * 60 * 1000)) + 1;
  if (daySpan > MAX_EFFECTIVE_RANGE_DAYS) {
    throw new Error(
      `Rentang laporan efektif maksimal ${MAX_EFFECTIVE_RANGE_DAYS} hari.`,
    );
  }

  const now = new Date();
  const targetUsers = await loadEffectiveTargetUsers({
    scope,
    selfUserId: access.userId,
    filterUserId: userId,
    from,
    to,
  });

  const stats: EffectiveAttendanceStatsDto = {
    hadir: 0,
    terlambat: 0,
    dinasLuar: 0,
    cuti: 0,
    sakit: 0,
    izin: 0,
    alpha: 0,
    konflik: 0,
    total: 0,
  };

  for (let i = 0; i < targetUsers.length; i += EFFECTIVE_USER_CHUNK_SIZE) {
    const chunk = targetUsers.slice(i, i + EFFECTIVE_USER_CHUNK_SIZE);
    const days = await resolveEffectiveAttendanceBatch({
      userIds: chunk.map((u) => u.id),
      from,
      to,
      now,
    });
    for (const d of days) {
      if (isVisibleEffectiveDay(scope, d)) {
        accumulateStats(stats, d);
      }
    }
  }

  return stats;
}

/**
 * Pembacaan absensi efektif sesuai D-05 & F2-REV-06:
 * - Akun nonaktif selalu ditolak (`Forbidden`).
 * - `scope: "mine"` memerlukan `absensi:view` dan menolak `userId` milik orang lain.
 * - `scope: "all"` memerlukan Super Admin atau grant eksplisit `absensi:report_all`
 *   (admin biasa tanpa grant eksplisit & admin legacy `absensi:sync` saja ditolak).
 * - Jangkauan tanggal dibatasi maks 31 hari & `pageSize` maks 100.
 * - Baris historis DingTalk dikecualikan sepenuhnya.
 * - Pra-filter kandidat user berindeks + pemrosesan chunk bertahap dengan early-exit
 *   saat `includeStats: false` agar navigasi halaman tidak mengulang komputasi seluruh organisasi.
 */
export async function listEffectiveAttendance(
  input: unknown,
): Promise<EffectiveAttendanceListResponse> {
  return loadEffectiveList(input, false);
}

async function loadEffectiveList(input: unknown, fullReport: boolean): Promise<EffectiveAttendanceListResponse> {
  const access = await requireAttendanceReadAccess();
  const parsed = listEffectiveAttendanceSchema.parse(input);
  const { scope, from, to, page, pageSize, includeStats } = parsed;
  const userId = resolveReportUserId(access, scope, parsed.userId);

  const startMs = parseIsoDateInJakarta(from).getTime();
  const endMs = parseIsoDateInJakarta(to).getTime();
  const daySpan = Math.floor((endMs - startMs) / (24 * 60 * 60 * 1000)) + 1;
  if (daySpan > MAX_EFFECTIVE_RANGE_DAYS) {
    throw new Error(
      `Rentang laporan efektif maksimal ${MAX_EFFECTIVE_RANGE_DAYS} hari.`,
    );
  }

  const now = new Date();
  // Self scope is authorized above. Read the name and month concurrently.
  const [targetUsers, personalDays] = await Promise.all([
    loadEffectiveTargetUsers({
      scope,
      selfUserId: access.userId,
      filterUserId: userId,
      from,
      to,
    }),
    scope === "mine" && includeStats
      ? resolveEffectiveAttendanceBatch({ userIds: [access.userId], from, to, now })
      : null,
  ]);

  const nameById = new Map(targetUsers.map((u) => [u.id, u.namaLengkap]));
  const userOrderRank = new Map(targetUsers.map((u, idx) => [u.id, idx]));

  // F2-REV-09: Satu urutan global eksplisit & stabil untuk KEDUA jalur `includeStats`:
  // `workDate DESC`, lalu urutan pegawai (`namaLengkap ASC, id ASC`).
  const compareGlobalOrder = (
    a: EffectiveAttendanceDay,
    b: EffectiveAttendanceDay,
  ): number => {
    if (a.workDate !== b.workDate) {
      return b.workDate.localeCompare(a.workDate);
    }
    const rankA = userOrderRank.get(a.userId) ?? Number.MAX_SAFE_INTEGER;
    const rankB = userOrderRank.get(b.userId) ?? Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    return a.userId.localeCompare(b.userId);
  };

  const offset = (page - 1) * pageSize;

  if (!includeStats) {
    // Iterasi tanggal dari terbaru (`to`) ke terlama (`from`), dan pada setiap tanggal
    // proses kandidat pegawai per chunk (sudah terurut `namaLengkap ASC, id ASC`),
    // lalu berhenti segera setelah `offset + pageSize + 1` baris terkumpul.
    // Hasil urutan 100% identik dengan jalur `includeStats: true` tanpa memproses seluruh dataset.
    const needed = offset + pageSize + 1;
    const collected: EffectiveAttendanceDay[] = [];

    const datesDesc: string[] = [];
    for (let cursor = to; cursor >= from; cursor = addDaysToIsoDate(cursor, -1)) {
      datesDesc.push(cursor);
    }

    // Jika jumlah user kecil (mis. scope="mine" = 1 user), kelompokkan beberapa tanggal sekaligus
    // agar tetap 1 panggilan batch tanpa memecah urutan global.
    const dateBatchSize =
      targetUsers.length <= 1
        ? datesDesc.length
        : Math.max(1, Math.min(datesDesc.length, Math.floor(Math.max(EFFECTIVE_USER_CHUNK_SIZE, Math.min(needed, 124)) / targetUsers.length)));

    for (let dIdx = 0; dIdx < datesDesc.length; dIdx += dateBatchSize) {
      const dateSlice = datesDesc.slice(dIdx, dIdx + dateBatchSize);
      const sliceTo = dateSlice[0]!;
      const sliceFrom = dateSlice[dateSlice.length - 1]!;

      if (dateSlice.length === 1) {
        // Satu tanggal -> chunk user berurutan sudah menjaga urutan global `workDate DESC, nama ASC, id ASC`
        for (let i = 0; i < targetUsers.length; i += EFFECTIVE_USER_CHUNK_SIZE) {
          const chunk = targetUsers.slice(i, i + EFFECTIVE_USER_CHUNK_SIZE);
          const days = await resolveEffectiveAttendanceBatch({
            userIds: chunk.map((u) => u.id),
            from: sliceFrom,
            to: sliceTo,
            now,
          });
          days.sort(compareGlobalOrder);
          for (const d of days) {
            if (isVisibleEffectiveDay(scope, d)) {
              collected.push(d);
              if (collected.length >= needed) break;
            }
          }
          if (collected.length >= needed) break;
        }
      } else {
        // Sedikit user (<= EFFECTIVE_USER_CHUNK_SIZE): semua user dalam 1 batch untuk slice tanggal ini
        const days = await resolveEffectiveAttendanceBatch({
          userIds: targetUsers.map((u) => u.id),
          from: sliceFrom,
          to: sliceTo,
          now,
        });
        days.sort(compareGlobalOrder);
        for (const d of days) {
          if (isVisibleEffectiveDay(scope, d)) {
            collected.push(d);
            if (collected.length >= needed) break;
          }
        }
      }

      if (collected.length >= needed) break;
    }

    const hasMore = collected.length > offset + pageSize;
    const paged = collected.slice(offset, offset + pageSize);
    const total = hasMore ? offset + pageSize + 1 : collected.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return {
      scope,
      from,
      to,
      page,
      pageSize,
      total,
      totalPages,
      hasMore,
      stats: null,
      rows: paged.map((d) => mapEffectiveDayToDto(d, nameById)),
    };
  }

  const visibleDays: EffectiveAttendanceDay[] = [];
  const stats: EffectiveAttendanceStatsDto = {
    hadir: 0,
    terlambat: 0,
    dinasLuar: 0,
    cuti: 0,
    sakit: 0,
    izin: 0,
    alpha: 0,
    konflik: 0,
    total: 0,
  };

  for (let i = 0; i < targetUsers.length; i += EFFECTIVE_USER_CHUNK_SIZE) {
    const chunk = targetUsers.slice(i, i + EFFECTIVE_USER_CHUNK_SIZE);
    const days = personalDays ?? await resolveEffectiveAttendanceBatch({
      userIds: chunk.map((u) => u.id),
      from,
      to,
      now,
    });
    for (const d of days) {
      if (isVisibleEffectiveDay(scope, d)) {
        visibleDays.push(d);
        accumulateStats(stats, d);
      }
    }
  }

  // F2-REV-09: Urutkan global `workDate DESC, namaLengkap ASC, id ASC` sama persis dengan jalur `includeStats: false`
  visibleDays.sort(compareGlobalOrder);

  const total = visibleDays.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const safeOffset = (safePage - 1) * pageSize;
  const paged = fullReport ? visibleDays : visibleDays.slice(safeOffset, safeOffset + pageSize);

  return {
    scope,
    from,
    to,
    page: safePage,
    pageSize,
    total,
    totalPages,
    hasMore: safeOffset + paged.length < total,
    stats,
    rows: paged.map((d) => mapEffectiveDayToDto(d, nameById)),
  };
}



const reportInput = z.object({
  scope: z.enum(["mine","all"]),
  view: z.enum(["detail","matrix","anomaly","gps"]),
  from: z.string().trim(), to: z.string().trim(), download: z.boolean(),
}).strict();

export async function attendanceReport(input: unknown) {
  const {scope,view,from,to,download} = reportInput.parse(input);
  const access = await requireAttendanceReadAccess();
  resolveReportUserId(access,scope);
  if ((view === "gps" && ((scope === "all" && !access.canViewOtherAttendanceLocation) ||
      (download && !access.export_location))) ||
      (view === "matrix" && !access.view_matrix) ||
      (view === "anomaly" && !access.view_anomaly) ||
      (download && !(scope === "mine" ? access.export_self : access.export_all))) {
    throw new Error("Forbidden");
  }
  listEffectiveAttendanceSchema.parse({scope,from,to});
  if (parseIsoDateInJakarta(to).getTime()-parseIsoDateInJakarta(from).getTime()>30*86400000)
    throw new Error("Maksimal 31 hari.");
  const dates: string[] = [];
  for (let i=0; i<31; i++) {
    const d = addDaysToIsoDate(from,i);
    dates.push(d);
    if (d === to) break;
  }
  const table = view==="gps" ? await gpsTable(from,to,scope==="mine"?access.userId:undefined)
    : buildTable((await loadEffectiveList({scope,from,to,includeStats:true}, true)).rows,dates,view,Date.now());
  if (!download) return {table, file:null};
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  const cells = [table.columns,...table.rows].map(row => row.map(v =>
    typeof v === "string" && /^[\s\u0000-\u001f]*[=+@-]/.test(v) ? "'"+v : v));
  const sheet = XLSX.utils.aoa_to_sheet(cells);
  sheet["!cols"] = table.columns.map((label,i)=>({wch:i===0 ? 32 : label==="Perlu ditinjau" ? 54 : view==="matrix"?14:21}));
  sheet["!autofilter"] = {ref:sheet["!ref"]!};
  if (view==="gps") {
    table.rows.forEach((row,i)=>{
      const url = row[6];
      if (typeof url==="string" && url.startsWith("https://www.google.com/maps/")) {
        sheet["G"+(i+2)] = {t:"s",v:"Lihat lokasi",l:{Target:url}};
      }
    });
  }
  const title = view==="gps"?"Lokasi GPS":view==="matrix"?"Matriks":view==="anomaly"?"Anomali":"Detail";
  XLSX.utils.book_append_sheet(book,sheet,title);
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
    ["ARKA","Laporan absensi"],["Periode",from+" s.d. "+to],
    ["Cakupan",scope==="mine"?"Pribadi":"Semua pegawai"],["Zona waktu","WIB"],
    ...(view==="matrix"?legend.split(" · ").map(item=>[item]):[]),
  ]),"Keterangan");
  const file = XLSX.write(book,{type:"base64",bookType:"xlsx",compression:true}) as string;
  await writeAuditLog({userId:access.userId,aksi:"EXPORT",entitasType:"absensi",
    entitasId:from+"_"+to,detail:{scope,view,from,to,rows:table.rows.length}});
  return {table:null,file};
}
