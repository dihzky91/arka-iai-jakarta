"use server";

import { unstable_cache, updateTag } from "next/cache";
import { db } from "@/server/db";
import {
  suratKeluar,
  suratMasuk,
  disposisi,
  users,
  divisi,
  events,
  participants,
  honorariumBatches,
  honorariumDeductions,
  honorariumItems,
  jadwalUjian,
  pengawas,
  projectTasks,
  projects,
  projectMembers,
  calendarEvents,
} from "@/server/db/schema";
import {
  count,
  eq,
  sql,
  and,
  gte,
  lte,
  ne,
  desc,
  inArray,
  or,
  asc,
} from "drizzle-orm";
import type { Capability } from "@/lib/rbac/capabilities";
import type { RoleDashboardSelection, ProjectDashboardSelection } from "@/lib/dashboard-fetch-plan";
import { addDaysToIsoDate, getTodayIsoInJakarta } from "@/lib/utils";
import {
  buildKepegawaianScopeSignature,
  computeScopedKepegawaianMetrics,
  getScopedPendingCutiList,
  hasAnyKepegawaianDashboardScope,
  resolveIndependentKepegawaianScopes,
  type DashboardAttendanceScope,
  type DashboardCutiScope,
  type DashboardSaldoCutiScope,
  type IndependentKepegawaianScopes,
} from "@/server/lib/dashboard-kepegawaian";
import { countUnreadAnnouncements } from "./announcements";
import { getAttendanceAccess, getCurrentUserAccess, requireAnyCapability, requireCapability, requireSession } from "./auth";

export interface DashboardStats {
  totalSuratKeluar: number;
  totalSuratMasuk: number;
  totalDisposisi: number;
  totalPegawai: number;
  suratKeluarByStatus: { status: string; count: number }[];
  suratMasukByStatus: { status: string; count: number }[];
  suratByJenis: { jenis: string; count: number }[];
  suratKeluarMonthly: { month: string; count: number }[];
  suratMasukMonthly: { month: string; count: number }[];
  disposisiByStatus: { status: string; count: number }[];
}

/** @internal — tanpa auth check, untuk dipakai di unstable_cache */
async function getDashboardStatsInternal(): Promise<DashboardStats> {
  const [
    totalSuratKeluarResult,
    totalSuratMasukResult,
    totalDisposisiResult,
    totalPegawaiResult,
  ] = await Promise.all([
    db.select({ count: count() }).from(suratKeluar),
    db.select({ count: count() }).from(suratMasuk),
    db.select({ count: count() }).from(disposisi),
    db.select({ count: count() }).from(users),
  ]);

  // Surat keluar by status
  const suratKeluarByStatus = await db
    .select({
      status: suratKeluar.status,
      count: count(),
    })
    .from(suratKeluar)
    .groupBy(suratKeluar.status);

  // Surat masuk by status
  const suratMasukByStatus = await db
    .select({
      status: suratMasuk.status,
      count: count(),
    })
    .from(suratMasuk)
    .groupBy(suratMasuk.status);

  // Surat by jenis (combined keluar and masuk)
  const suratKeluarByJenis = await db
    .select({
      jenis: suratKeluar.jenisSurat,
      count: count(),
    })
    .from(suratKeluar)
    .groupBy(suratKeluar.jenisSurat);

  const suratMasukByJenis = await db
    .select({
      jenis: suratMasuk.jenisSurat,
      count: count(),
    })
    .from(suratMasuk)
    .groupBy(suratMasuk.jenisSurat);

  const jenisMap = new Map<string, number>();
  [...suratKeluarByJenis, ...suratMasukByJenis].forEach((item) => {
    const current = jenisMap.get(item.jenis) || 0;
    jenisMap.set(item.jenis, current + item.count);
  });

  const suratByJenis = Array.from(jenisMap.entries()).map(([jenis, count]) => ({
    jenis,
    count,
  }));

  // Monthly stats for current year
  const currentYear = new Date().getFullYear();
  const startOfYear = new Date(currentYear, 0, 1);
  const endOfYear = new Date(currentYear, 11, 31, 23, 59, 59);

  const suratKeluarMonthlyRaw = await db
    .select({
      month: sql<string>`EXTRACT(MONTH FROM ${suratKeluar.createdAt})`,
      count: count(),
    })
    .from(suratKeluar)
    .where(
      and(
        gte(suratKeluar.createdAt, startOfYear),
        lte(suratKeluar.createdAt, endOfYear),
      ),
    )
    .groupBy(sql`EXTRACT(MONTH FROM ${suratKeluar.createdAt})`);

  const suratMasukMonthlyRaw = await db
    .select({
      month: sql<string>`EXTRACT(MONTH FROM ${suratMasuk.createdAt})`,
      count: count(),
    })
    .from(suratMasuk)
    .where(
      and(
        gte(suratMasuk.createdAt, startOfYear),
        lte(suratMasuk.createdAt, endOfYear),
      ),
    )
    .groupBy(sql`EXTRACT(MONTH FROM ${suratMasuk.createdAt})`);

  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "Mei",
    "Jun",
    "Jul",
    "Ags",
    "Sep",
    "Okt",
    "Nov",
    "Des",
  ];

  const suratKeluarMonthly = months.map((month, index) => {
    const found = suratKeluarMonthlyRaw.find(
      (r) => parseInt(r.month) === index + 1,
    );
    return { month, count: found?.count || 0 };
  });

  const suratMasukMonthly = months.map((month, index) => {
    const found = suratMasukMonthlyRaw.find(
      (r) => parseInt(r.month) === index + 1,
    );
    return { month, count: found?.count || 0 };
  });

  // Disposisi by status
  const disposisiByStatus = await db
    .select({
      status: disposisi.status,
      count: count(),
    })
    .from(disposisi)
    .groupBy(disposisi.status);

  return {
    totalSuratKeluar: totalSuratKeluarResult[0]?.count || 0,
    totalSuratMasuk: totalSuratMasukResult[0]?.count || 0,
    totalDisposisi: totalDisposisiResult[0]?.count || 0,
    totalPegawai: totalPegawaiResult[0]?.count || 0,
    suratKeluarByStatus: suratKeluarByStatus.map((s) => ({
      status: s.status || "unknown",
      count: s.count,
    })),
    suratMasukByStatus: suratMasukByStatus.map((s) => ({
      status: s.status || "unknown",
      count: s.count,
    })),
    suratByJenis,
    suratKeluarMonthly,
    suratMasukMonthly,
    disposisiByStatus: disposisiByStatus.map((s) => ({
      status: s.status || "unknown",
      count: s.count,
    })),
  };
}

export async function getSuratKeluarTrend(days: number = 30) {
  await requireCapability("surat_keluar:view");

  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(endDate.getDate() - days);

  const result = await db
    .select({
      date: sql<string>`DATE(${suratKeluar.createdAt})`,
      count: count(),
    })
    .from(suratKeluar)
    .where(
      and(
        gte(suratKeluar.createdAt, startDate),
        lte(suratKeluar.createdAt, endDate),
      ),
    )
    .groupBy(sql`DATE(${suratKeluar.createdAt})`)
    .orderBy(sql`DATE(${suratKeluar.createdAt})`);

  return result;
}

export async function getDivisiStats() {
  await requireCapability("pegawai:view");

  const result = await db
    .select({
      divisiId: users.divisiId,
      divisiName: divisi.nama,
      count: count(),
    })
    .from(users)
    .leftJoin(divisi, eq(users.divisiId, divisi.id))
    .where(eq(users.isActive, true))
    .groupBy(users.divisiId, divisi.nama);

  return result;
}

// ─── ROLE-BASED METRICS ──────────────────────────────────────────────────────

export interface PersuratanMetrics {
  canSuratMasuk: boolean;
  canSuratKeluar: boolean;
  disposisiScope: "all" | "mine" | null;
  suratMasukBaru: number;
  suratMasukDiproses: number;
  suratKeluarReview: number;
  suratKeluarArsip: number;
  disposisiAktif: number;
  disposisiBelumDibaca: number;
}

/** @internal — tanpa auth check, parameter scope eksplisit untuk dipakai di unstable_cache */
async function getPersuratanMetricsInternal(
  canSuratMasuk: boolean,
  canSuratKeluar: boolean,
  disposisiScope: "all" | "mine" | null,
  disposisiUserId: string | null,
): Promise<PersuratanMetrics> {
  const disposisiUserFilter =
    disposisiScope === "mine" && disposisiUserId
      ? eq(disposisi.kepadaUserId, disposisiUserId)
      : undefined;

  const [suratMasukAgg, suratKeluarAgg, disposisiAgg] = await Promise.all([
    canSuratMasuk
      ? db
          .select({
            baru: sql<number>`count(*) filter (where ${suratMasuk.status} = 'diterima')::int`,
            diproses: sql<number>`count(*) filter (where ${suratMasuk.status} = 'diproses')::int`,
          })
          .from(suratMasuk)
      : Promise.resolve(null),
    canSuratKeluar
      ? db
          .select({
            review: sql<number>`count(*) filter (where ${suratKeluar.status} IN ('permohonan_persetujuan', 'reviu'))::int`,
            arsip: sql<number>`count(*) filter (where ${suratKeluar.status} = 'pengarsipan')::int`,
          })
          .from(suratKeluar)
      : Promise.resolve(null),
    disposisiScope !== null
      ? db
          .select({
            aktif: sql<number>`count(*) filter (where ${disposisi.status} != 'selesai')::int`,
            belumDibaca: sql<number>`count(*) filter (where ${disposisi.status} = 'belum_dibaca')::int`,
          })
          .from(disposisi)
          .where(disposisiUserFilter)
      : Promise.resolve(null),
  ]);

  return {
    canSuratMasuk,
    canSuratKeluar,
    disposisiScope,
    suratMasukBaru: suratMasukAgg?.[0]?.baru ?? 0,
    suratMasukDiproses: suratMasukAgg?.[0]?.diproses ?? 0,
    suratKeluarReview: suratKeluarAgg?.[0]?.review ?? 0,
    suratKeluarArsip: suratKeluarAgg?.[0]?.arsip ?? 0,
    disposisiAktif: disposisiAgg?.[0]?.aktif ?? 0,
    disposisiBelumDibaca: disposisiAgg?.[0]?.belumDibaca ?? 0,
  };
}

export interface KepegawaianMetrics {
  attendanceScope: DashboardAttendanceScope;
  /** PO-01: hadir tepat waktu + terlambat + dinas luar (tanpa double counting) */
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

/** @internal — tanpa auth check, menerima userId, workDateWib & scope eksplisit untuk dipakai di unstable_cache */
async function getKepegawaianMetricsInternal(
  userId: string,
  _todayWibKey: string,
  _scopeSignature: string,
  scopes: IndependentKepegawaianScopes,
): Promise<KepegawaianMetrics> {
  return computeScopedKepegawaianMetrics({
    userId,
    scopes,
  });
}

export interface SertifikatMetrics {
  kegiatanAktif: number;
  totalPeserta: number;
  kegiatanByKategori: { kategori: string; count: number }[];
  kegiatanTerbaru: {
    id: number;
    namaKegiatan: string;
    kategori: string;
    tanggalMulai: string;
    pesertaCount: number;
  }[];
}

/** @internal — tanpa auth check, untuk dipakai di unstable_cache */
async function getSertifikatMetricsInternal(): Promise<SertifikatMetrics> {
  const todayStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const [activeCount, pesertaCount, byKategori, recentEvents] =
    await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(events)
        .where(gte(events.tanggalSelesai, todayStr)),
      db.select({ count: sql<number>`count(*)::int` }).from(participants),
      db
        .select({
          kategori: events.kategori,
          count: sql<number>`count(*)::int`,
        })
        .from(events)
        .groupBy(events.kategori),
      db
        .select({
          id: events.id,
          namaKegiatan: events.namaKegiatan,
          kategori: events.kategori,
          tanggalMulai: events.tanggalMulai,
          pesertaCount: sql<number>`0::int`,
        })
        .from(events)
        .where(gte(events.tanggalSelesai, todayStr))
        .orderBy(events.tanggalMulai)
        .limit(5),
    ]);

  // Get participant counts for recent events
  if (recentEvents.length > 0) {
    const eventIds = recentEvents.map((e) => e.id);
    const pesertaByEvent = await db
      .select({
        eventId: participants.eventId,
        count: sql<number>`count(*)::int`,
      })
      .from(participants)
      .where(sql`${participants.eventId} = ANY(${eventIds})`)
      .groupBy(participants.eventId);

    const pesertaMap = new Map(pesertaByEvent.map((r) => [r.eventId, r.count]));
    for (const ev of recentEvents) {
      ev.pesertaCount = pesertaMap.get(ev.id) ?? 0;
    }
  }

  return {
    kegiatanAktif: activeCount[0]?.count ?? 0,
    totalPeserta: pesertaCount[0]?.count ?? 0,
    kegiatanByKategori: byKategori.map((k) => ({
      kategori: k.kategori,
      count: k.count,
    })),
    kegiatanTerbaru: recentEvents,
  };
}

export interface KeuanganMetrics {
  batchDraft: number;
  batchDikirimKeuangan: number;
  batchDiprosesKeuangan: number;
  batchDibayar: number;
  batchLocked: number;
  totalNominalDibayar: number;
}

/** @internal — tanpa auth check, untuk dipakai di unstable_cache */
async function getKeuanganMetricsInternal(): Promise<KeuanganMetrics> {
  const [byStatus, totalDibayar] = await Promise.all([
    db
      .select({
        status: honorariumBatches.status,
        count: sql<number>`count(*)::int`,
      })
      .from(honorariumBatches)
      .groupBy(honorariumBatches.status),
    db
      .select({
        total: sql<string>`COALESCE(SUM(${honorariumItems.amount}), 0)::text`,
      })
      .from(honorariumItems)
      .innerJoin(
        honorariumBatches,
        eq(honorariumItems.batchId, honorariumBatches.id),
      )
      .where(sql`${honorariumBatches.status} IN ('dibayar', 'locked')`),
  ]);

  const statusMap = new Map(byStatus.map((r) => [r.status, r.count]));

  return {
    batchDraft: statusMap.get("draft") ?? 0,
    batchDikirimKeuangan: statusMap.get("dikirim_ke_keuangan") ?? 0,
    batchDiprosesKeuangan: statusMap.get("diproses_keuangan") ?? 0,
    batchDibayar: statusMap.get("dibayar") ?? 0,
    batchLocked: statusMap.get("locked") ?? 0,
    totalNominalDibayar: Number(totalDibayar[0]?.total ?? 0),
  };
}

export interface KeuanganDashboardMetrics {
  statusCounts: {
    draft: number;
    dikirimKeuangan: number;
    diprosesKeuangan: number;
    dibayar: number;
    locked: number;
  };
  totals: {
    outstanding: number;
    bulanIni: number;
    ytd: number;
    paidAllTime: number;
  };
  monthlyTrend: { month: string; amount: number; count: number }[];
  oldestPending: {
    id: string;
    documentNumber: string;
    status: string;
    submittedAt: string | null;
    netAmount: number;
    waitingDays: number;
  } | null;
  agingAlerts: {
    id: string;
    documentNumber: string;
    status: string;
    submittedAt: string | null;
    netAmount: number;
    waitingDays: number;
  }[];
}

const FINANCE_DASHBOARD_STATUSES = [
  "dikirim_ke_keuangan",
  "diproses_keuangan",
  "dibayar",
  "locked",
] as const;

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Ags",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

function toJakartaDatePartsForMetrics(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  return {
    year: Number(parts.find((p) => p.type === "year")?.value ?? 0),
    month: Number(parts.find((p) => p.type === "month")?.value ?? 0),
    day: Number(parts.find((p) => p.type === "day")?.value ?? 0),
  };
}

function daysSinceJakarta(date: Date | null, now = new Date()) {
  if (!date) return 0;
  const start = toJakartaDatePartsForMetrics(date);
  const end = toJakartaDatePartsForMetrics(now);
  const startUtc = Date.UTC(start.year, start.month - 1, start.day);
  const endUtc = Date.UTC(end.year, end.month - 1, end.day);
  return Math.max(0, Math.floor((endUtc - startUtc) / 86_400_000));
}

export async function getKeuanganDashboardMetrics(): Promise<KeuanganDashboardMetrics> {
  await requireAnyCapability(["keuangan:view", "honorarium:view"]);

  const now = new Date();
  const current = toJakartaDatePartsForMetrics(now);

  const [byStatus, batchRows] = await Promise.all([
    db
      .select({
        status: honorariumBatches.status,
        count: sql<number>`count(*)::int`,
      })
      .from(honorariumBatches)
      .groupBy(honorariumBatches.status),
    db
      .select({
        id: honorariumBatches.id,
        documentNumber: honorariumBatches.documentNumber,
        status: honorariumBatches.status,
        submittedAt: honorariumBatches.submittedAt,
        paidAt: honorariumBatches.paidAt,
        createdAt: honorariumBatches.createdAt,
      })
      .from(honorariumBatches)
      .where(inArray(honorariumBatches.status, [...FINANCE_DASHBOARD_STATUSES]))
      .orderBy(
        asc(honorariumBatches.submittedAt),
        asc(honorariumBatches.createdAt),
      ),
  ]);

  const statusMap = new Map(byStatus.map((r) => [r.status, r.count]));

  if (batchRows.length === 0) {
    return {
      statusCounts: {
        draft: statusMap.get("draft") ?? 0,
        dikirimKeuangan: statusMap.get("dikirim_ke_keuangan") ?? 0,
        diprosesKeuangan: statusMap.get("diproses_keuangan") ?? 0,
        dibayar: statusMap.get("dibayar") ?? 0,
        locked: statusMap.get("locked") ?? 0,
      },
      totals: { outstanding: 0, bulanIni: 0, ytd: 0, paidAllTime: 0 },
      monthlyTrend: MONTH_LABELS.map((month) => ({
        month,
        amount: 0,
        count: 0,
      })),
      oldestPending: null,
      agingAlerts: [],
    };
  }

  const batchIds = batchRows.map((row) => row.id);
  const [aggregateRows, deductionRows] = await Promise.all([
    db
      .select({
        batchId: honorariumItems.batchId,
        totalAmount: sql<string>`COALESCE(SUM(${honorariumItems.amount}), 0)::text`,
      })
      .from(honorariumItems)
      .where(inArray(honorariumItems.batchId, batchIds))
      .groupBy(honorariumItems.batchId),
    db
      .select({
        batchId: honorariumDeductions.batchId,
        totalDeduction: sql<string>`COALESCE(SUM(${honorariumDeductions.amount}), 0)::text`,
      })
      .from(honorariumDeductions)
      .where(inArray(honorariumDeductions.batchId, batchIds))
      .groupBy(honorariumDeductions.batchId),
  ]);

  const grossByBatch = new Map(
    aggregateRows.map((row) => [row.batchId, Number(row.totalAmount)]),
  );
  const deductionByBatch = new Map(
    deductionRows.map((row) => [row.batchId, Number(row.totalDeduction)]),
  );

  const rows = batchRows.map((row) => {
    const gross = grossByBatch.get(row.id) ?? 0;
    const deduction = deductionByBatch.get(row.id) ?? 0;
    return {
      ...row,
      netAmount: Math.max(0, gross - deduction),
      waitingDays: daysSinceJakarta(row.submittedAt, now),
    };
  });

  const monthlyTrend = MONTH_LABELS.map((month) => ({
    month,
    amount: 0,
    count: 0,
  }));

  let outstanding = 0;
  let bulanIni = 0;
  let ytd = 0;
  let paidAllTime = 0;

  for (const row of rows) {
    if (
      row.status === "dikirim_ke_keuangan" ||
      row.status === "diproses_keuangan"
    ) {
      outstanding += row.netAmount;
    }

    if ((row.status === "dibayar" || row.status === "locked") && row.paidAt) {
      paidAllTime += row.netAmount;
      const paid = toJakartaDatePartsForMetrics(row.paidAt);
      if (paid.year === current.year) {
        ytd += row.netAmount;
        const trend = monthlyTrend[paid.month - 1];
        if (trend) {
          trend.amount += row.netAmount;
          trend.count += 1;
        }
      }
      if (paid.year === current.year && paid.month === current.month) {
        bulanIni += row.netAmount;
      }
    }
  }

  const pendingRows = rows.filter(
    (row) =>
      row.status === "dikirim_ke_keuangan" ||
      row.status === "diproses_keuangan",
  );
  const toPendingItem = (row: (typeof pendingRows)[number]) => ({
    id: row.id,
    documentNumber: row.documentNumber,
    status: row.status,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    netAmount: row.netAmount,
    waitingDays: row.waitingDays,
  });

  return {
    statusCounts: {
      draft: statusMap.get("draft") ?? 0,
      dikirimKeuangan: statusMap.get("dikirim_ke_keuangan") ?? 0,
      diprosesKeuangan: statusMap.get("diproses_keuangan") ?? 0,
      dibayar: statusMap.get("dibayar") ?? 0,
      locked: statusMap.get("locked") ?? 0,
    },
    totals: { outstanding, bulanIni, ytd, paidAllTime },
    monthlyTrend,
    oldestPending: pendingRows[0] ? toPendingItem(pendingRows[0]) : null,
    agingAlerts: pendingRows
      .filter((row) => row.waitingDays > 7)
      .slice(0, 5)
      .map(toPendingItem),
  };
}

// ─── RECENT ITEMS (untuk dashboard list real, bukan dummy) ───────────────────

export interface RecentSuratMasukItem {
  id: string;
  perihal: string;
  pengirim: string;
  tanggalDiterima: string;
  status: string | null;
  jenisSurat: string;
  createdAt: string | null;
}

export interface RecentDisposisiItem {
  id: string;
  perihal: string;
  catatan: string | null;
  batasWaktu: string | null;
  status: string | null;
  tanggalDisposisi: string | null;
  dariUserName: string | null;
}

export interface PendingCutiItem {
  id: string;
  userName: string | null;
  jenisCuti: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  jumlahHari: number;
  alasan: string | null;
  createdAt: string;
}

export interface PendingBatchItem {
  id: string;
  documentNumber: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  submittedAt: string | null;
}

/** @internal — tanpa auth check, untuk dipakai di unstable_cache */
async function getRecentSuratMasukInternal(
  limit = 5,
): Promise<RecentSuratMasukItem[]> {
  const rows = await db
    .select({
      id: suratMasuk.id,
      perihal: suratMasuk.perihal,
      pengirim: suratMasuk.pengirim,
      tanggalDiterima: suratMasuk.tanggalDiterima,
      status: suratMasuk.status,
      jenisSurat: suratMasuk.jenisSurat,
      createdAt: suratMasuk.createdAt,
    })
    .from(suratMasuk)
    .orderBy(desc(suratMasuk.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt?.toISOString() ?? null,
  }));
}

/** @internal — tanpa auth check, untuk dipakai di unstable_cache */
async function getRecentDisposisiForUserInternal(
  userId: string,
  limit = 5,
): Promise<RecentDisposisiItem[]> {
  const rows = await db
    .select({
      id: disposisi.id,
      perihal: suratMasuk.perihal,
      catatan: disposisi.catatan,
      batasWaktu: disposisi.batasWaktu,
      status: disposisi.status,
      tanggalDisposisi: disposisi.tanggalDisposisi,
      dariUserName: users.namaLengkap,
    })
    .from(disposisi)
    .innerJoin(suratMasuk, eq(disposisi.suratMasukId, suratMasuk.id))
    .leftJoin(users, eq(disposisi.dariUserId, users.id))
    .where(
      and(eq(disposisi.kepadaUserId, userId), ne(disposisi.status, "selesai")),
    )
    .orderBy(desc(disposisi.tanggalDisposisi))
    .limit(limit);

  return rows.map((r) => ({
    ...r,
    tanggalDisposisi: r.tanggalDisposisi?.toISOString() ?? null,
  }));
}

/** @internal — tanpa auth check, untuk dipakai di unstable_cache */
async function getPendingBatchListInternal(
  limit = 5,
): Promise<PendingBatchItem[]> {
  const rows = await db
    .select({
      id: honorariumBatches.id,
      documentNumber: honorariumBatches.documentNumber,
      periodStart: honorariumBatches.periodStart,
      periodEnd: honorariumBatches.periodEnd,
      status: honorariumBatches.status,
      submittedAt: honorariumBatches.submittedAt,
    })
    .from(honorariumBatches)
    .where(
      sql`${honorariumBatches.status} IN ('dikirim_ke_keuangan', 'diproses_keuangan')`,
    )
    .orderBy(
      desc(honorariumBatches.submittedAt),
      desc(honorariumBatches.createdAt),
    )
    .limit(limit);

  return rows.map((r) => ({
    ...r,
    submittedAt: r.submittedAt?.toISOString() ?? null,
  }));
}

import { DASHBOARD_TAGS, type DashboardTag } from "@/lib/dashboard-cache-tags";

export async function revalidateDashboardTag(tag: DashboardTag) {
  updateTag(tag);
}

const cachedPersuratanMetrics = unstable_cache(
  (
    canSuratMasuk: boolean,
    canSuratKeluar: boolean,
    disposisiScope: "all" | "mine" | null,
    disposisiUserId: string | null,
  ) =>
    getPersuratanMetricsInternal(
      canSuratMasuk,
      canSuratKeluar,
      disposisiScope,
      disposisiUserId,
    ),
  [DASHBOARD_TAGS.persuratan, "scoped-v2"],
  { tags: [DASHBOARD_TAGS.persuratan], revalidate: 300 },
);

const cachedKepegawaianMetrics = unstable_cache(
  (
    userId: string,
    todayWibKey: string,
    scopeSignature: string,
    scopes: IndependentKepegawaianScopes,
  ) =>
    getKepegawaianMetricsInternal(
      userId,
      todayWibKey,
      scopeSignature,
      scopes,
    ),
  [DASHBOARD_TAGS.kepegawaian, "effective-attendance-po01-v3"],
  { tags: [DASHBOARD_TAGS.kepegawaian], revalidate: 300 },
);

const cachedSertifikatMetrics = unstable_cache(
  getSertifikatMetricsInternal,
  [DASHBOARD_TAGS.sertifikat],
  { tags: [DASHBOARD_TAGS.sertifikat], revalidate: 300 },
);

const cachedKeuanganMetrics = unstable_cache(
  getKeuanganMetricsInternal,
  [DASHBOARD_TAGS.keuangan],
  { tags: [DASHBOARD_TAGS.keuangan], revalidate: 300 },
);

const cachedDashboardStats = unstable_cache(
  getDashboardStatsInternal,
  [`${DASHBOARD_TAGS.persuratan}-stats`],
  { tags: [DASHBOARD_TAGS.persuratan], revalidate: 300 },
);

const cachedRecentSuratMasuk = unstable_cache(
  (limit: number) => getRecentSuratMasukInternal(limit),
  [`${DASHBOARD_TAGS.persuratan}-recent-surat-masuk`],
  { tags: [DASHBOARD_TAGS.persuratan], revalidate: 300 },
);

const cachedRecentDisposisi = unstable_cache(
  (userId: string, limit: number) => getRecentDisposisiForUserInternal(userId, limit),
  [`${DASHBOARD_TAGS.persuratan}-recent-disposisi`],
  { tags: [DASHBOARD_TAGS.persuratan], revalidate: 300 },
);

const cachedPendingCutiList = unstable_cache(
  (userId: string, hasGlobalCutiApprove: boolean, limit: number) =>
    getScopedPendingCutiList({ userId, hasGlobalCutiApprove, limit }),
  [`${DASHBOARD_TAGS.kepegawaian}-pending-cuti-scoped-v2`],
  { tags: [DASHBOARD_TAGS.kepegawaian], revalidate: 300 },
);

const cachedPendingBatchList = unstable_cache(
  (limit: number) => getPendingBatchListInternal(limit),
  [`${DASHBOARD_TAGS.keuangan}-pending-batch`],
  { tags: [DASHBOARD_TAGS.keuangan], revalidate: 300 },
);

const cachedStatistikUjian = unstable_cache(
  getStatistikUjianInternal,
  [DASHBOARD_TAGS.ujian],
  { tags: [DASHBOARD_TAGS.ujian], revalidate: 300 },
);

// ─── CAPABILITY-GATED DASHBOARD DATA ─────────────────────────────────────────

export interface RoleDashboardData {
  persuratan: PersuratanMetrics | null;
  kepegawaian: KepegawaianMetrics | null;
  sertifikat: SertifikatMetrics | null;
  keuangan: KeuanganMetrics | null;
  stats: DashboardStats | null;
  statistikUjian: {
    totalHariIni: number;
    totalMingguIni: number;
    totalBulanIni: number;
    totalPengawasAktif: number;
  } | null;
  unreadAnnouncements: number;
  // Recent items (Fase 2) — list real dari DB, bukan dummy.
  recentSuratMasuk: RecentSuratMasukItem[] | null;
  recentDisposisi: RecentDisposisiItem[] | null;
  pendingCuti: PendingCutiItem[] | null;
  pendingBatches: PendingBatchItem[] | null;
}

const PERSURATAN_CAPS: Capability[] = [
  "surat_masuk:view",
  "surat_keluar:view",
  "disposisi:view",
];
const SERTIFIKAT_CAPS: Capability[] = ["sertifikat:view"];
const KEUANGAN_CAPS: Capability[] = ["keuangan:view"];
const UJIAN_CAPS: Capability[] = ["jadwal_ujian:view"];

function hasAnyCapability(
  userCaps: Capability[],
  required: Capability[],
): boolean {
  return userCaps.some((c) => required.includes(c));
}

export async function getRoleDashboardData(selection?: RoleDashboardSelection): Promise<RoleDashboardData> {
  const wants = (key: keyof RoleDashboardSelection) => selection === undefined || selection[key] === true;
  const session = await requireSession();
  const [access, attendanceAccess] = await Promise.all([
    getCurrentUserAccess(),
    getAttendanceAccess(),
  ]);
  if (!access) throw new Error("Forbidden");

  const userId = session.user.id;
  const capabilities = access.capabilities;
  const allAccess = access.isSuperAdmin;
  const todayWib = getTodayIsoInJakarta(new Date());

  const canSuratMasuk = allAccess || capabilities.includes("surat_masuk:view");
  const canSuratKeluar = allAccess || capabilities.includes("surat_keluar:view");
  const canDisposisi = allAccess || capabilities.includes("disposisi:view");
  const canManageDisposisi =
    allAccess || capabilities.includes("disposisi:manage");
  const disposisiScope: "all" | "mine" | null = canManageDisposisi
    ? "all"
    : canDisposisi
      ? "mine"
      : null;
  const canPersuratan =
    allAccess || hasAnyCapability(capabilities, PERSURATAN_CAPS);
  const canFullPersuratanAnalytics =
    canSuratMasuk &&
    canSuratKeluar &&
    canDisposisi &&
    (allAccess || capabilities.includes("pegawai:view"));

  const kepegawaianScopes = resolveIndependentKepegawaianScopes({
    capabilities,
    isSuperAdmin: allAccess,
    attendanceAccess,
  });
  const canKepegawaian = hasAnyKepegawaianDashboardScope(kepegawaianScopes);
  const kepegawaianScopeSig = buildKepegawaianScopeSignature(kepegawaianScopes);

  const canSertifikat =
    allAccess || hasAnyCapability(capabilities, SERTIFIKAT_CAPS);
  const canKeuangan =
    allAccess || hasAnyCapability(capabilities, KEUANGAN_CAPS);
  const canUjian = allAccess || hasAnyCapability(capabilities, UJIAN_CAPS);
  const canAnnouncements =
    allAccess || capabilities.includes("announcement:view");

  const [
    persuratan,
    kepegawaian,
    sertifikat,
    keuangan,
    stats,
    statistikUjian,
    unreadAnnouncements,
    recentSuratMasuk,
    recentDisposisi,
    pendingCuti,
    pendingBatches,
  ] = await Promise.all([
    canPersuratan && wants("persuratan")
      ? cachedPersuratanMetrics(
          canSuratMasuk,
          canSuratKeluar,
          disposisiScope,
          disposisiScope === "mine" ? userId : null,
        )
      : Promise.resolve(null),
    canKepegawaian && wants("kepegawaian")
      ? cachedKepegawaianMetrics(
          userId,
          todayWib,
          kepegawaianScopeSig,
          kepegawaianScopes,
        )
      : Promise.resolve(null),
    canSertifikat && wants("sertifikat") ? cachedSertifikatMetrics() : Promise.resolve(null),
    canKeuangan && wants("keuangan") ? cachedKeuanganMetrics() : Promise.resolve(null),
    canFullPersuratanAnalytics && wants("stats")
      ? cachedDashboardStats()
      : Promise.resolve(null),
    canUjian && wants("ujian") ? cachedStatistikUjian() : Promise.resolve(null),
    canAnnouncements && wants("announcements") ? countUnreadAnnouncements() : Promise.resolve(0),
    canSuratMasuk && wants("recentSuratMasuk") ? cachedRecentSuratMasuk(5) : Promise.resolve(null),
    canDisposisi && userId && wants("recentDisposisi")
      ? cachedRecentDisposisi(userId, 5)
      : Promise.resolve(null),
    canKepegawaian && wants("pendingCuti")
      ? cachedPendingCutiList(
          userId,
          kepegawaianScopes.hasGlobalCutiApprove,
          5,
        )
      : Promise.resolve(null),
    canKeuangan && wants("pendingBatches") ? cachedPendingBatchList(5) : Promise.resolve(null),
  ]);

  return {
    persuratan,
    kepegawaian,
    sertifikat,
    keuangan,
    stats,
    statistikUjian,
    unreadAnnouncements,
    recentSuratMasuk,
    recentDisposisi,
    pendingCuti,
    pendingBatches,
  };
}

async function getStatistikUjianInternal() {
  const now = new Date();
  const todayStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

  const weekday = new Date(
    now.toLocaleString("en-US", { timeZone: "Asia/Jakarta" }),
  ).getDay();
  const weekStart = new Date(now);
  weekStart.setDate(weekStart.getDate() - weekday);
  const weekStartStr = weekStart.toISOString().slice(0, 10);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);
  const weekEndStr = weekEnd.toISOString().slice(0, 10);

  const monthStartStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const monthEndStr = `${monthEnd.getFullYear()}-${String(monthEnd.getMonth() + 1).padStart(2, "0")}-${String(monthEnd.getDate()).padStart(2, "0")}`;

  const [hariIni, mingguIni, bulanIni, pengawasAktif] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(jadwalUjian)
      .where(eq(jadwalUjian.tanggalUjian, todayStr)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(jadwalUjian)
      .where(
        and(
          gte(jadwalUjian.tanggalUjian, weekStartStr),
          lte(jadwalUjian.tanggalUjian, weekEndStr),
        ),
      ),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(jadwalUjian)
      .where(
        and(
          gte(jadwalUjian.tanggalUjian, monthStartStr),
          lte(jadwalUjian.tanggalUjian, monthEndStr),
        ),
      ),
    db.select({ count: sql<number>`count(*)::int` }).from(pengawas),
  ]);

  return {
    totalHariIni: hariIni[0]?.count ?? 0,
    totalMingguIni: mingguIni[0]?.count ?? 0,
    totalBulanIni: bulanIni[0]?.count ?? 0,
    totalPengawasAktif: pengawasAktif[0]?.count ?? 0,
  };
}

// ─── PROJECT-CENTRIC DASHBOARD DATA ──────────────────────────────────────────

export interface ProjectCentricData {
  // Quick Stats
  overdueTasks: number;
  myOpenTasks: number;
  eventsToday: number;
  unreadAnnouncements: number;

  // Projects Overview
  projectStats: {
    open: number;
    completed: number;
    hold: number;
    totalProgress: number;
  };

  // Tasks Overview
  taskStats: {
    todo: number;
    inProgress: number;
    done: number;
    overdue: number;
  };

  // My Tasks (5 terbaru)
  myTasks: {
    id: string;
    title: string;
    projectId: string;
    projectTitle: string;
    status: "todo" | "in_progress" | "done";
    dueDate: string | null;
    isOverdue: boolean;
  }[];

  // Upcoming Events (7 hari ke depan)
  upcomingEvents: {
    id: string;
    title: string;
    startDate: string;
    type: string;
  }[];
}

async function getProjectCentricDataInternal(
  userId: string,
  todayStr: string,
  canCalendar: boolean,
  selection: ProjectDashboardSelection,
): Promise<ProjectCentricData> {
  const todayStart = new Date(`${todayStr}T00:00:00+07:00`);
  const tomorrow = new Date(`${addDaysToIsoDate(todayStr, 1)}T00:00:00+07:00`);
  const endIso = addDaysToIsoDate(todayStr, 7);
  const endExclusive = new Date(`${addDaysToIsoDate(todayStr, 8)}T00:00:00+07:00`);

  const [
    eventsTodayResult,
    projectStatusResult,
    taskStatusResult,
    myTasksResult,
    upcomingCalendarResult,
    upcomingProjectsResult,
  ] = await Promise.all([
    // Never query calendar data without its own capability.
    canCalendar && selection.agenda ? db
      .select({ count: sql<number>`count(*)::int` })
      .from(calendarEvents)
      .where(
        and(
          gte(calendarEvents.startDate, todayStart),
          or(eq(calendarEvents.isPublic, true), eq(calendarEvents.userId, userId)),
          sql`${calendarEvents.startDate} < ${tomorrow}`,
          sql`${calendarEvents.entitasType} IS DISTINCT FROM 'project'`,
        ),
      ) : Promise.resolve([]),
    // Project stats (user's projects)
    selection.projects ? db
      .select({
        status: projects.status,
        count: sql<number>`count(*)::int`,
        avgProgress: sql<number>`COALESCE(AVG(${projects.progress}), 0)::int`,
      })
      .from(projects)
      .innerJoin(projectMembers, eq(projects.id, projectMembers.projectId))
      .where(eq(projectMembers.userId, userId))
      .groupBy(projects.status) : Promise.resolve([]),
    // One grouped query replaces separate open-task and duplicate overdue counts.
    selection.tasks ? db
      .select({
        status: projectTasks.status,
        count: sql<number>`count(*)::int`,
        overdue: sql<number>`(count(*) FILTER (WHERE ${projectTasks.status} != 'done' AND ${projectTasks.dueDate} < ${todayStr}))::int`,
      })
      .from(projectTasks)
      .where(eq(projectTasks.assigneeId, userId))
      .groupBy(projectTasks.status) : Promise.resolve([]),
    // My tasks (5 terbaru, open, sorted by due date)
    selection.myTasks ? db
      .select({
        id: projectTasks.id,
        title: projectTasks.title,
        projectId: projectTasks.projectId,
        projectTitle: projects.title,
        status: projectTasks.status,
        dueDate: projectTasks.dueDate,
      })
      .from(projectTasks)
      .innerJoin(projects, eq(projectTasks.projectId, projects.id))
      .where(
        and(
          eq(projectTasks.assigneeId, userId),
          sql`${projectTasks.status} != 'done'`,
        ),
      )
      .orderBy(
        sql`CASE WHEN ${projectTasks.dueDate} IS NULL THEN 1 ELSE 0 END`,
        asc(projectTasks.dueDate),
        desc(projectTasks.createdAt),
      )
      .limit(5) : Promise.resolve([]),
    // Upcoming calendar events (7 days)
    canCalendar && selection.agenda ? db
      .select({
        id: calendarEvents.id,
        title: calendarEvents.title,
        startDate: calendarEvents.startDate,
        eventType: calendarEvents.eventType,
      })
      .from(calendarEvents)
      .where(
        and(
          gte(calendarEvents.startDate, todayStart),
          or(eq(calendarEvents.isPublic, true), eq(calendarEvents.userId, userId)),
          sql`${calendarEvents.startDate} < ${endExclusive}`,
          sql`${calendarEvents.entitasType} IS DISTINCT FROM 'project'`,
        ),
      )
      .orderBy(asc(calendarEvents.startDate))
      .limit(5) : Promise.resolve([]),
    // Upcoming project start dates (7 days)
    canCalendar && selection.agenda ? db
      .select({
        id: projects.id,
        title: projects.title,
        startDate: projects.startDate,
      })
      .from(projects)
      .innerJoin(projectMembers, eq(projects.id, projectMembers.projectId))
      .where(
        and(
          eq(projectMembers.userId, userId),
          eq(projects.isTemplate, false),
          gte(projects.startDate, todayStr),
          lte(projects.startDate, endIso),
        ),
      )
      .orderBy(asc(projects.startDate))
      .limit(5) : Promise.resolve([]),
  ]);

  // Process project stats
  const statusMap = new Map(
    projectStatusResult.map((r) => [r.status, { count: r.count, avg: r.avgProgress }]),
  );
  const openStatuses = ["not_started", "in_progress"];
  const openCount = openStatuses.reduce(
    (sum, s) => sum + (statusMap.get(s)?.count ?? 0),
    0,
  );
  const completedCount = statusMap.get("completed")?.count ?? 0;
  const holdCount = statusMap.get("on_hold")?.count ?? 0;

  // Calculate average progress across all active projects
  const allCounts = projectStatusResult.reduce((sum, r) => sum + r.count, 0);
  const weightedProgress =
    allCounts > 0
      ? Math.round(
          projectStatusResult.reduce((sum, r) => sum + r.avgProgress * r.count, 0) /
            allCounts,
        )
      : 0;

  // Process task stats
  const taskMap = new Map(taskStatusResult.map((r) => [r.status, r.count]));
  const overdueTasks = taskStatusResult.reduce((sum, r) => sum + r.overdue, 0);
  const myOpenTasks = taskStatusResult.reduce((sum, r) => sum + (r.status === "done" ? 0 : r.count), 0);

  // Process my tasks
  const myTasks = myTasksResult.map((t) => ({
    id: t.id,
    title: t.title,
    projectId: t.projectId,
    projectTitle: t.projectTitle,
    status: t.status as "todo" | "in_progress" | "done",
    dueDate: t.dueDate,
    isOverdue: t.dueDate ? t.dueDate < todayStr : false,
  }));

  // Merge upcoming events
  const upcomingEvents: ProjectCentricData["upcomingEvents"] = [
    ...upcomingCalendarResult.map((e) => ({
      id: e.id,
      title: e.title,
      startDate: e.startDate.toISOString(),
      type: e.eventType ?? "calendar",
    })),
    ...upcomingProjectsResult.map((p) => ({
      id: p.id,
      title: p.title,
      startDate: p.startDate ? new Date(`${p.startDate}T00:00:00+07:00`).toISOString() : "",
      type: "project",
    })),
  ]
    .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime())
    .slice(0, 5);

  return {
    overdueTasks,
    myOpenTasks,
    eventsToday: eventsTodayResult[0]?.count ?? 0,
    unreadAnnouncements: 0, // Will be filled from layout-level count
    projectStats: {
      open: openCount,
      completed: completedCount,
      hold: holdCount,
      totalProgress: weightedProgress,
    },
    taskStats: {
      todo: taskMap.get("todo") ?? 0,
      inProgress: taskMap.get("in_progress") ?? 0,
      done: taskMap.get("done") ?? 0,
      overdue: overdueTasks,
    },
    myTasks,
    upcomingEvents,
  };
}

const cachedProjectCentricData = unstable_cache(
  (userId: string, todayWib: string, canCalendar: boolean, selection: ProjectDashboardSelection) => getProjectCentricDataInternal(userId, todayWib, canCalendar, selection),
  [DASHBOARD_TAGS.projects, "scoped-dv04-v1"],
  { tags: [DASHBOARD_TAGS.projects, DASHBOARD_TAGS.agenda], revalidate: 300 },
);

export async function getProjectCentricData(selection?: ProjectDashboardSelection): Promise<ProjectCentricData> {
  const selected = { tasks: selection === undefined || selection.tasks === true, projects: selection === undefined || selection.projects === true, myTasks: selection === undefined || selection.myTasks === true, agenda: selection === undefined || selection.agenda === true, announcements: selection === undefined || selection.announcements === true };
  const session = await requireCapability("projects:view");
  const access = await getCurrentUserAccess();
  if (!access) throw new Error("Forbidden");
  const canCalendar = access.isSuperAdmin || access.capabilities.includes("calendar:view");
  const canAnnouncements = Boolean(
    access?.isSuperAdmin || access?.capabilities.includes("announcement:view"),
  );
  const [projectData, unreadAnnouncements] = await Promise.all([
    cachedProjectCentricData(session.user.id, getTodayIsoInJakarta(new Date()), canCalendar, selected),
    canAnnouncements && selected.announcements ? countUnreadAnnouncements() : Promise.resolve(0),
  ]);
  return {
    ...projectData,
    unreadAnnouncements,
  };
}
