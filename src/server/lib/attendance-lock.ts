import "server-only";

import { and, asc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { DBTransaction } from "@/server/db";
import {
  attendanceGroups,
  attendanceGroupMemberships,
  users,
} from "@/server/db/schema";

export interface AttendanceLockPair {
  userId: string;
  workDate: string;
}

/**
 * Error sentinel internal: konteks work date clock berubah setelah lock.
 * Action pemanggil WAJIB rollback transaksi dan mengulang dengan transaksi baru.
 */
export class AttendanceContextChangedError extends Error {
  constructor(message = "Konteks tanggal kerja berubah setelah lock.") {
    super(message);
    this.name = "AttendanceContextChangedError";
  }
}

/**
 * Mengekstrak SQLSTATE PostgreSQL yang mungkin dibungkus driver (Drizzle/
 * node-postgres menaruh error asli pada `cause`). Menelusuri rantai `cause`
 * dengan proteksi siklus.
 */
export function extractPgErrorCode(error: unknown): string | undefined {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const record = current as { code?: unknown; cause?: unknown };
    if (typeof record.code === "string") return record.code;
    current = record.cause;
  }
  return undefined;
}

const RETRYABLE_SQLSTATES = new Set(["40001", "40P01", "55P03"]);

/**
 * Konflik serialization/deadlock/lock-timeout yang aman diulang pada transaksi
 * baru. Error lain tidak boleh diulang karena dapat menduplikasi efek.
 */
export function isRetryableAttendanceConflict(error: unknown): boolean {
  const code = extractPgErrorCode(error);
  if (code && RETRYABLE_SQLSTATES.has(code)) return true;
  return error instanceof AttendanceContextChangedError;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retry terbatas untuk transaksi yang sepenuhnya idempoten terhadap lock/retry.
 * Setiap percobaan harus membuat transaksi baru; jangan menahan transaksi lama.
 */
export async function withAttendanceRetry<T>(
  run: (attempt: number) => Promise<T>,
  attempts = 3,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await run(attempt);
    } catch (error) {
      lastError = error;
      if (!isRetryableAttendanceConflict(error) || attempt === attempts - 1) {
        throw error;
      }
      await sleep(10 * (attempt + 1));
    }
  }
  throw lastError;
}

/** Urutkan dan deduplikasi pasangan `(user, workDate)` menurut tanggal lalu userId. */
export function sortAttendancePairs(
  pairs: readonly AttendanceLockPair[],
): AttendanceLockPair[] {
  return Array.from(
    new Map(
      pairs
        .filter((pair) => pair.userId && pair.workDate)
        .map((pair) => [`${pair.userId}\u0000${pair.workDate}`, pair] as const),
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
}

/**
 * Kunci baris `users` dengan `FOR NO KEY UPDATE` ascending.
 *
 * `FOR NO KEY UPDATE` memilih kekuatan yang cukup untuk serialisasi penulis
 * membership/override jadwal, tetapi TIDAK bertentangan dengan `FOR KEY SHARE`
 * yang diambil PostgreSQL saat FK `audit_log`/`absensi_karyawan`/override
 * mereferensikan `users`. Ini menghilangkan siklus deadlock antara writer clock
 * (day lock + FK key share pada users) dan writer jadwal (user row -> day lock).
 */
export async function lockAttendanceUserRows(
  tx: DBTransaction,
  userIds: readonly string[],
): Promise<void> {
  const ids = Array.from(new Set(userIds.filter(Boolean))).sort();
  if (ids.length === 0) return;
  const query = tx
    .select({ id: users.id })
    .from(users)
    .where(inArray(users.id, ids));
  await applyRowLock(query, ids.length > 1 ? asc(users.id) : null);
}

/**
 * Kunci baris `attendance_groups` dengan `FOR NO KEY UPDATE` ascending.
 * Digunakan semua penulis yang mengubah jadwal efektif suatu grup agar
 * penentuan affected set dan mutasi terserialkan tanpa bertentangan dengan FK
 * key-share.
 */
export async function lockAttendanceGroupRows(
  tx: DBTransaction,
  groupIds: readonly string[],
): Promise<void> {
  const ids = Array.from(new Set(groupIds.filter(Boolean))).sort();
  if (ids.length === 0) return;
  const query = tx
    .select({ id: attendanceGroups.id })
    .from(attendanceGroups)
    .where(inArray(attendanceGroups.id, ids));
  await applyRowLock(query, ids.length > 1 ? asc(attendanceGroups.id) : null);
}

/**
 * Menerapkan `FOR NO KEY UPDATE` (dengan ORDER BY untuk multi-row) tanpa
 * memaksa test-double executor menyediakan builder lengkap. Executor Drizzle
 * produksi selalu mendukung `.for()`.
 */
async function applyRowLock(
  query: unknown,
  orderColumn: unknown,
): Promise<void> {
  const builder = query as {
    orderBy?: (column: unknown) => { for: (mode: string) => unknown };
    for?: (mode: string) => unknown;
    then?: unknown;
  };
  if (typeof builder.orderBy === "function" && orderColumn) {
    await builder.orderBy(orderColumn).for("no key update");
    return;
  }
  if (typeof builder.for === "function") {
    await builder.for("no key update");
    return;
  }
  // Fallback test-double tanpa dukungan lock: jalankan query select biasa.
  await (query as PromiseLike<unknown>);
}

/**
 * Kunci advisory hari kerja untuk pasangan terurut (tanggal lalu userId).
 * Urutan deterministik mencegah deadlock antar transaksi multi-hari.
 */
export async function lockAttendanceDayPairs(
  tx: DBTransaction,
  pairs: readonly AttendanceLockPair[],
): Promise<void> {
  for (const pair of sortAttendancePairs(pairs)) {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('arka-attendance-day'), hashtext(${`${pair.userId}:${pair.workDate}`}))`,
    );
  }
}

/**
 * Membaca ulang anggota aktif grup pada `workDate` setelah lock. Dipakai untuk
 * memverifikasi affected set grup tidak berubah antara preload dan commit.
 */
export async function loadGroupMemberIdsForDate(
  tx: DBTransaction,
  groupId: string,
  workDate: string,
): Promise<string[]> {
  const rows = await tx
    .select({ userId: attendanceGroupMemberships.userId })
    .from(attendanceGroupMemberships)
    .where(
      and(
        eq(attendanceGroupMemberships.groupId, groupId),
        lte(attendanceGroupMemberships.effectiveFrom, workDate),
        or(
          isNull(attendanceGroupMemberships.effectiveTo),
          sql`${attendanceGroupMemberships.effectiveTo} > ${workDate}`,
        ),
      ),
    )
    .for("no key update");
  return Array.from(new Set(rows.map((row) => row.userId))).sort();
}

/**
 * Membandingkan dua set affected (mis. hasil preload vs hasil re-read di bawah
 * lock). Mengembalikan `true` bila identik.
 */
export function sameAttendanceSet(
  a: readonly string[],
  b: readonly string[],
): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  return left.every((value, index) => value === right[index]);
}
