import "server-only";

import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, type DBTransaction } from "@/server/db";
import { konfigurasiCuti, pengajuanCuti, saldoCutiKompensasi, saldoCutiTahunan } from "@/server/db/schema";

export async function getKonfigurasiCutiInternal(tahun: number) {
  const [config] = await db
    .select()
    .from(konfigurasiCuti)
    .where(eq(konfigurasiCuti.tahun, tahun))
    .limit(1);

  return config ?? {
    id: 0,
    tahun,
    kuotaCutiTahunan: 12,
    kuotaCutiKompensasi: 2,
    maksimalPotongCutiBersama: 2,
    jumlahTahapApproval: 2,
    labelTahap1: "Atasan Langsung / Koordinator",
    labelTahap2: "HRD / Direktur Eksekutif",
    defaultApproverTahap2Id: null,
    updatedBy: null,
    updatedAt: null,
  };
}

/**
 * Validasi apakah saldo cuti mencukupi untuk pengajuan.
 * Dipanggil sebelum menyimpan pengajuan cuti.
 * Memperhitungkan pengajuan yang masih pending (status "diajukan").
 */
export async function validasiSaldoCuti(
  userId: string,
  jenisCuti: "tahunan" | "kompensasi",
  jumlahHari: number,
  tahun: number,
  executor: DBTransaction | typeof db = db,
): Promise<{ valid: boolean; error?: string; sisa?: number }> {
  // Hitung jumlah hari yang masih pending (diajukan tapi belum disetujui)

  const [pendingRow] = await executor
    .select({ total: sql<number>`COALESCE(SUM(jumlah_hari), 0)::int` })
    .from(pengajuanCuti)
    .where(
      and(
        eq(pengajuanCuti.userId, userId),
        eq(pengajuanCuti.jenisCuti, jenisCuti),
        eq(pengajuanCuti.status, "diajukan"),
        gte(pengajuanCuti.tanggalMulai, `${tahun}-01-01`),
        lte(pengajuanCuti.tanggalMulai, `${tahun}-12-31`),
      ),
    );

  const pendingHari = pendingRow?.total ?? 0;

  if (jenisCuti === "tahunan") {
    const [saldo] = await executor
      .select({ sisaCuti: saldoCutiTahunan.sisaCuti })
      .from(saldoCutiTahunan)
      .where(and(eq(saldoCutiTahunan.userId, userId), eq(saldoCutiTahunan.tahun, tahun)))
      .limit(1);

    if (!saldo) {
      return { valid: false, error: `Saldo cuti tahun ${tahun} belum di-generate. Hubungi admin.` };
    }

    const sisaEfektif = saldo.sisaCuti - pendingHari;

    if (sisaEfektif < jumlahHari) {
      return {
        valid: false,
        error: pendingHari > 0
          ? `Sisa cuti tahunan tidak mencukupi. Sisa: ${saldo.sisaCuti} hari, pending: ${pendingHari} hari, tersedia: ${sisaEfektif} hari.`
          : `Sisa cuti tahunan tidak mencukupi. Sisa: ${saldo.sisaCuti} hari, diajukan: ${jumlahHari} hari.`,
        sisa: sisaEfektif,
      };
    }

    return { valid: true, sisa: sisaEfektif };
  }

  if (jenisCuti === "kompensasi") {
    const [saldo] = await executor
      .select({ sisa: saldoCutiKompensasi.sisa })
      .from(saldoCutiKompensasi)
      .where(and(eq(saldoCutiKompensasi.userId, userId), eq(saldoCutiKompensasi.tahun, tahun)))
      .limit(1);

    if (!saldo) {
      return { valid: false, error: `Saldo cuti kompensasi tahun ${tahun} belum di-generate. Hubungi admin.` };
    }

    const sisaEfektif = saldo.sisa - pendingHari;

    if (sisaEfektif < jumlahHari) {
      return {
        valid: false,
        error: pendingHari > 0
          ? `Sisa cuti kompensasi tidak mencukupi. Sisa: ${saldo.sisa} hari, pending: ${pendingHari} hari, tersedia: ${sisaEfektif} hari.`
          : `Sisa cuti kompensasi tidak mencukupi. Sisa: ${saldo.sisa} hari, diajukan: ${jumlahHari} hari.`,
        sisa: sisaEfektif,
      };
    }

    return { valid: true, sisa: sisaEfektif };
  }

  // Jenis cuti lain tidak perlu validasi saldo
  return { valid: true };
}

/**
 * Kurangi saldo saat cuti disetujui.
 */
export class SaldoCutiTidakCukup extends Error {}

export async function kurangiSaldoCuti(
  tx: DBTransaction,
  userId: string,
  jenisCuti: "tahunan" | "kompensasi",
  jumlahHari: number,
  tahun: number,
) {
  const rows = jenisCuti === "tahunan"
    ? await tx.update(saldoCutiTahunan).set({
        cutiTerpakai: sql`${saldoCutiTahunan.cutiTerpakai} + ${jumlahHari}`,
        sisaCuti: sql`${saldoCutiTahunan.sisaCuti} - ${jumlahHari}`,
        updatedAt: new Date(),
      }).where(and(
        eq(saldoCutiTahunan.userId, userId),
        eq(saldoCutiTahunan.tahun, tahun),
        gte(saldoCutiTahunan.sisaCuti, jumlahHari),
      )).returning({ userId: saldoCutiTahunan.userId })
    : await tx.update(saldoCutiKompensasi).set({
        terpakai: sql`${saldoCutiKompensasi.terpakai} + ${jumlahHari}`,
        sisa: sql`${saldoCutiKompensasi.sisa} - ${jumlahHari}`,
        updatedAt: new Date(),
      }).where(and(
        eq(saldoCutiKompensasi.userId, userId),
        eq(saldoCutiKompensasi.tahun, tahun),
        gte(saldoCutiKompensasi.sisa, jumlahHari),
      )).returning({ userId: saldoCutiKompensasi.userId });
  if (!rows.length) {
    throw new SaldoCutiTidakCukup("Saldo cuti tidak mencukupi atau belum tersedia untuk tahun pengajuan.");
  }
}

/**
 * Kembalikan saldo saat cuti yang disetujui dibatalkan.
 */
export async function kembalikanSaldoCuti(
  tx: DBTransaction,
  userId: string,
  jenisCuti: "tahunan" | "kompensasi",
  jumlahHari: number,
  tahun: number,
) {
  if (jenisCuti === "tahunan") {
    await tx
      .update(saldoCutiTahunan)
      .set({
        cutiTerpakai: sql`GREATEST(0, ${saldoCutiTahunan.cutiTerpakai} - ${jumlahHari})`,
        sisaCuti: sql`LEAST(${saldoCutiTahunan.kuotaAwal}, ${saldoCutiTahunan.sisaCuti} + LEAST(${saldoCutiTahunan.cutiTerpakai}, ${jumlahHari}))`,
        updatedAt: new Date(),
      })
      .where(and(eq(saldoCutiTahunan.userId, userId), eq(saldoCutiTahunan.tahun, tahun)));
  } else if (jenisCuti === "kompensasi") {
    await tx
      .update(saldoCutiKompensasi)
      .set({
        terpakai: sql`GREATEST(0, ${saldoCutiKompensasi.terpakai} - ${jumlahHari})`,
        sisa: sql`LEAST(${saldoCutiKompensasi.kuota}, ${saldoCutiKompensasi.sisa} + LEAST(${saldoCutiKompensasi.terpakai}, ${jumlahHari}))`,
        updatedAt: new Date(),
      })
      .where(and(eq(saldoCutiKompensasi.userId, userId), eq(saldoCutiKompensasi.tahun, tahun)));
  }
}
