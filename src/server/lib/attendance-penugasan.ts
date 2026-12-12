import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import type { DB, DBTransaction } from "@/server/db";
import { attendancePenugasanSessions, pengajuanPenugasan } from "@/server/db/schema";
import type { AttendanceScheduleState } from "@/server/db/schema";
import { parseIsoDateTimeInJakarta } from "@/lib/utils";

/**
 * C2: absensi di luar jadwal tetap (off, libur, jadwal belum tersedia) wajib
 * merujuk Penugasan milik pegawai pada work date yang sama. Status Penugasan
 * selain `dibatalkan` diterima karena approval PIC/HRD umumnya terjadi setelah
 * kegiatan (BR-05).
 */
export function isOutsideScheduleState(state: AttendanceScheduleState): boolean {
  return state === "off" || state === "holiday" || state === "unresolved_roster";
}

export interface ClockPenugasanOption {
  id: string;
  kode: string;
  jenis: "pengawas_ujian" | "admin_jaga" | "lainnya";
  judulKegiatan: string;
  tanggal: string;
  jamMulai: string;
  jamSelesai: string;
  lokasi: string | null;
  status: "menunggu_pic" | "perlu_koreksi" | "menunggu_hrd" | "direkap" | "dibatalkan";
}

const optionColumns = {
  id: pengajuanPenugasan.id,
  kode: pengajuanPenugasan.kode,
  jenis: pengajuanPenugasan.jenis,
  judulKegiatan: pengajuanPenugasan.judulKegiatan,
  tanggal: pengajuanPenugasan.tanggal,
  jamMulai: pengajuanPenugasan.jamMulai,
  jamSelesai: pengajuanPenugasan.jamSelesai,
  lokasi: pengajuanPenugasan.lokasi,
  status: pengajuanPenugasan.status,
};

/** Penugasan aktif milik pegawai pada work date, urut jam mulai. */
export async function listClockPenugasanOptions(
  userId: string,
  workDate: string,
  executor: DB | DBTransaction,
): Promise<ClockPenugasanOption[]> {
  return executor
    .select(optionColumns)
    .from(pengajuanPenugasan)
    .where(
      and(
        eq(pengajuanPenugasan.userId, userId),
        eq(pengajuanPenugasan.tanggal, workDate),
        ne(pengajuanPenugasan.status, "dibatalkan"),
      ),
    )
    .orderBy(asc(pengajuanPenugasan.jamMulai), asc(pengajuanPenugasan.id));
}

/**
 * Verifikasi server atas referensi pilihan pegawai. Pesan dibuat generik untuk
 * Penugasan milik orang lain agar keberadaannya tidak bocor.
 */
export async function verifyClockPenugasan(
  executor: DB | DBTransaction,
  params: { userId: string; workDate: string; penugasanId: string },
): Promise<{ ok: true; penugasan: ClockPenugasanOption } | { ok: false; error: string }> {
  const [row] = await executor
    .select({ ...optionColumns, userId: pengajuanPenugasan.userId })
    .from(pengajuanPenugasan)
    .where(eq(pengajuanPenugasan.id, params.penugasanId))
    .limit(1);

  if (!row || row.userId !== params.userId) {
    return { ok: false, error: "Penugasan tidak ditemukan." };
  }
  if (row.status === "dibatalkan") {
    return { ok: false, error: `Penugasan ${row.kode} sudah dibatalkan.` };
  }
  if (row.tanggal !== params.workDate) {
    return {
      ok: false,
      error: `Penugasan ${row.kode} bertanggal ${row.tanggal}, bukan ${params.workDate}.`,
    };
  }
  const { userId: _owner, ...penugasan } = row;
  void _owner;
  return { ok: true, penugasan };
}

/** Penugasan yang sudah terhubung ke absensi, termasuk yang kemudian dibatalkan. */
export async function loadClockPenugasanById(
  executor: DB | DBTransaction,
  penugasanId: string,
): Promise<ClockPenugasanOption | null> {
  const [row] = await executor
    .select(optionColumns)
    .from(pengajuanPenugasan)
    .where(eq(pengajuanPenugasan.id, penugasanId))
    .limit(1);
  return row ?? null;
}

/** Clock In sesi Penugasan dibuka 60 menit sebelum jam mulai sampai jam selesai. */
export const PENUGASAN_CLOCK_IN_LEAD_MS = 60 * 60 * 1000;

export function getPenugasanClockInWindow(option: {
  tanggal: string;
  jamMulai: string;
  jamSelesai: string;
}): { start: Date; end: Date } {
  const start = parseIsoDateTimeInJakarta(option.tanggal, option.jamMulai);
  return {
    start: new Date(start.getTime() - PENUGASAN_CLOCK_IN_LEAD_MS),
    end: parseIsoDateTimeInJakarta(option.tanggal, option.jamSelesai),
  };
}

export type PenugasanSessionRow = typeof attendancePenugasanSessions.$inferSelect;

/** Sesi Penugasan yang masih terbuka (maksimal satu per pegawai, dijaga unique index). */
export async function findOpenPenugasanSession(
  executor: DB | DBTransaction,
  userId: string,
): Promise<PenugasanSessionRow | null> {
  const [row] = await executor
    .select()
    .from(attendancePenugasanSessions)
    .where(
      and(
        eq(attendancePenugasanSessions.userId, userId),
        isNull(attendancePenugasanSessions.jamPulang),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function listPenugasanSessions(
  executor: DB | DBTransaction,
  userId: string,
  penugasanIds: readonly string[],
): Promise<PenugasanSessionRow[]> {
  if (penugasanIds.length === 0) return [];
  return executor
    .select()
    .from(attendancePenugasanSessions)
    .where(
      and(
        eq(attendancePenugasanSessions.userId, userId),
        inArray(attendancePenugasanSessions.penugasanId, [...penugasanIds]),
      ),
    );
}

/** Batas akhir Clock Out sesi di luar jadwal: jam selesai Penugasan + 8 jam. */
export function getPenugasanCheckoutDeadline(option: {
  tanggal: string;
  jamSelesai: string;
}): Date {
  const end = parseIsoDateTimeInJakarta(option.tanggal, option.jamSelesai);
  return new Date(end.getTime() + 8 * 60 * 60 * 1000);
}
