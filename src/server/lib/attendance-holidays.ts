import "server-only";

import { and, desc, eq, inArray, lte } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  attendanceHolidaySourceHistory,
  cutiBersama,
  nationalHolidays,
} from "@/server/db/schema";

export type HolidayLedgerExecutor = DB | DBTransaction;
export type HolidayLedgerSource = "national_holiday" | "cuti_bersama";
export type HolidayLedgerOperation = "upsert" | "delete";

export interface HolidayLedgerEntry {
  source: HolidayLedgerSource;
  workDate: string;
  operation: HolidayLedgerOperation;
  label?: string | null;
  changedBy?: string | null;
  changedAt?: Date;
}

export interface ResolvedSharedHoliday {
  nationalHoliday: { label: string } | null;
  cutiBersama: { label: string } | null;
}

/**
 * Mencatat revisi sumber libur bersama (`national_holidays` atau `cuti_bersama`)
 * ke ledger `attendance_holiday_source_history` di dalam transaksi penulis existing.
 */
export async function recordHolidaySourceHistory(
  entries: readonly HolidayLedgerEntry[],
  executor: HolidayLedgerExecutor = db,
): Promise<void> {
  if (entries.length === 0) return;

  const now = new Date();
  await executor.insert(attendanceHolidaySourceHistory).values(
    entries.map((entry) => ({
      id: `hsh_${nanoid(20)}`,
      source: entry.source,
      workDate: entry.workDate,
      operation: entry.operation,
      label: entry.label ?? null,
      changedBy: entry.changedBy ?? null,
      changedAt: entry.changedAt ?? now,
    })),
  );
}

/**
 * Membaca status libur nasional dan cuti bersama untuk satu `workDate`.
 * - Jika `asOf` disediakan (hari sudah mencapai cutoff pembekuan tanpa snapshot):
 *   baca revisi terbaru dengan `changedAt <= asOf` dari ledger `attendance_holiday_source_history`.
 *   Bila ledger belum memiliki histori untuk sumber tersebut (mis. sebelum cutover),
 *   fallback ke tabel sumber live.
 * - Jika `asOf` null/undefined (preview sebelum freeze): baca langsung tabel sumber terbaru.
 */
export async function resolveSharedHolidayForDate(
  workDate: string,
  options?: {
    asOf?: Date | null;
    executor?: HolidayLedgerExecutor;
  },
): Promise<ResolvedSharedHoliday> {
  const executor = options?.executor ?? db;
  const asOf = options?.asOf ?? null;

  if (!asOf) {
    const [natRows, cbRows] = await Promise.all([
      executor
        .select({ name: nationalHolidays.name })
        .from(nationalHolidays)
        .where(eq(nationalHolidays.date, workDate))
        .limit(1),
      executor
        .select({ keterangan: cutiBersama.keterangan })
        .from(cutiBersama)
        .where(eq(cutiBersama.tanggal, workDate))
        .limit(1),
    ]);

    return {
      nationalHoliday: natRows[0] ? { label: natRows[0].name } : null,
      cutiBersama: cbRows[0] ? { label: cbRows[0].keterangan } : null,
    };
  }

  const [historyRows, natLiveRows, cbLiveRows] = await Promise.all([
    executor
      .select({
        id: attendanceHolidaySourceHistory.id,
        source: attendanceHolidaySourceHistory.source,
        operation: attendanceHolidaySourceHistory.operation,
        label: attendanceHolidaySourceHistory.label,
        changedAt: attendanceHolidaySourceHistory.changedAt,
      })
      .from(attendanceHolidaySourceHistory)
      .where(
        and(
          eq(attendanceHolidaySourceHistory.workDate, workDate),
          lte(attendanceHolidaySourceHistory.changedAt, asOf),
        ),
      )
      .orderBy(
        desc(attendanceHolidaySourceHistory.changedAt),
        desc(attendanceHolidaySourceHistory.id),
      ),
    executor
      .select({ name: nationalHolidays.name })
      .from(nationalHolidays)
      .where(eq(nationalHolidays.date, workDate))
      .limit(1),
    executor
      .select({ keterangan: cutiBersama.keterangan })
      .from(cutiBersama)
      .where(eq(cutiBersama.tanggal, workDate))
      .limit(1),
  ]);

  // Jika ada histori perubahan SETELAH asOf namun belum ada sebelum asOf,
  // berarti tanggal tersebut baru dibuat setelah cutoff -> bukan libur saat asOf.
  const latestNat = historyRows.find((r) => r.source === "national_holiday");
  const latestCb = historyRows.find((r) => r.source === "cuti_bersama");

  let natResult: { label: string } | null = null;
  if (latestNat) {
    natResult =
      latestNat.operation === "upsert"
        ? { label: latestNat.label ?? "Libur Nasional" }
        : null;
  } else {
    const [anyNatHistory] = await executor
      .select({ id: attendanceHolidaySourceHistory.id })
      .from(attendanceHolidaySourceHistory)
      .where(
        and(
          eq(attendanceHolidaySourceHistory.workDate, workDate),
          eq(attendanceHolidaySourceHistory.source, "national_holiday"),
        ),
      )
      .limit(1);
    if (!anyNatHistory && natLiveRows[0]) {
      natResult = { label: natLiveRows[0].name };
    }
  }

  let cbResult: { label: string } | null = null;
  if (latestCb) {
    cbResult =
      latestCb.operation === "upsert"
        ? { label: latestCb.label ?? "Cuti Bersama" }
        : null;
  } else {
    const [anyCbHistory] = await executor
      .select({ id: attendanceHolidaySourceHistory.id })
      .from(attendanceHolidaySourceHistory)
      .where(
        and(
          eq(attendanceHolidaySourceHistory.workDate, workDate),
          eq(attendanceHolidaySourceHistory.source, "cuti_bersama"),
        ),
      )
      .limit(1);
    if (!anyCbHistory && cbLiveRows[0]) {
      cbResult = { label: cbLiveRows[0].keterangan };
    }
  }

  return {
    nationalHoliday: natResult,
    cutiBersama: cbResult,
  };
}

/**
 * Batch loader untuk rentang tanggal (menghindari N+1 pada rekap efektif / preview).
 */
export async function loadSharedHolidayMapForDates(
  dates: readonly string[],
  executor: HolidayLedgerExecutor = db,
): Promise<{
  nationalByDate: Map<string, string>;
  cutiBersamaByDate: Map<string, string>;
  historyByKey: Map<
    string,
    Array<{
      id: string;
      operation: string;
      label: string | null;
      changedAt: Date;
    }>
  >;
}> {
  const uniqueDates = Array.from(new Set(dates.filter(Boolean)));
  const nationalByDate = new Map<string, string>();
  const cutiBersamaByDate = new Map<string, string>();
  const historyByKey = new Map<
    string,
    Array<{
      id: string;
      operation: string;
      label: string | null;
      changedAt: Date;
    }>
  >();

  if (uniqueDates.length === 0) {
    return { nationalByDate, cutiBersamaByDate, historyByKey };
  }

  const [natRows, cbRows, histRows] = await Promise.all([
    executor
      .select({ date: nationalHolidays.date, name: nationalHolidays.name })
      .from(nationalHolidays)
      .where(inArray(nationalHolidays.date, uniqueDates)),
    executor
      .select({
        tanggal: cutiBersama.tanggal,
        keterangan: cutiBersama.keterangan,
      })
      .from(cutiBersama)
      .where(inArray(cutiBersama.tanggal, uniqueDates)),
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
      .where(inArray(attendanceHolidaySourceHistory.workDate, uniqueDates))
      .orderBy(
        desc(attendanceHolidaySourceHistory.changedAt),
        desc(attendanceHolidaySourceHistory.id),
      ),
  ]);

  for (const row of natRows) nationalByDate.set(row.date, row.name);
  for (const row of cbRows) cutiBersamaByDate.set(row.tanggal, row.keterangan);
  for (const row of histRows) {
    const key = `${row.source}:${row.workDate}`;
    const list = historyByKey.get(key) ?? [];
    list.push({
      id: row.id,
      operation: row.operation,
      label: row.label,
      changedAt: row.changedAt,
    });
    historyByKey.set(key, list);
  }

  return { nationalByDate, cutiBersamaByDate, historyByKey };
}

export function evaluateSharedHolidayFromLoaded(
  workDate: string,
  loaded: Awaited<ReturnType<typeof loadSharedHolidayMapForDates>>,
  asOf?: Date | null,
): ResolvedSharedHoliday {
  if (!asOf) {
    const nat = loaded.nationalByDate.get(workDate);
    const cb = loaded.cutiBersamaByDate.get(workDate);
    return {
      nationalHoliday: nat ? { label: nat } : null,
      cutiBersama: cb ? { label: cb } : null,
    };
  }

  const resolveSource = (
    source: HolidayLedgerSource,
    liveMap: Map<string, string>,
    fallbackLabel: string,
  ): { label: string } | null => {
    const hist = loaded.historyByKey.get(`${source}:${workDate}`);
    if (!hist || hist.length === 0) {
      const live = liveMap.get(workDate);
      return live ? { label: live } : null;
    }
    const latestAsOf = hist.find((h) => h.changedAt.getTime() <= asOf.getTime());
    if (!latestAsOf) return null;
    return latestAsOf.operation === "upsert"
      ? { label: latestAsOf.label ?? fallbackLabel }
      : null;
  };

  return {
    nationalHoliday: resolveSource(
      "national_holiday",
      loaded.nationalByDate,
      "Libur Nasional",
    ),
    cutiBersama: resolveSource(
      "cuti_bersama",
      loaded.cutiBersamaByDate,
      "Cuti Bersama",
    ),
  };
}
