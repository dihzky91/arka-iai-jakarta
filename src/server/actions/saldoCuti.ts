"use server";

import { eq, and, sql, gte, lte, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { revalidatePath, updateTag } from "next/cache";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { employeeExists, employeeIdentity } from "@/server/lib/employee-identity";
import { db } from "@/server/db";
import {
  saldoCutiTahunan,
  saldoCutiKompensasi,
  cutiBersama,
  nationalHolidays,
  konfigurasiCuti,
  pengajuanCuti,
  users,
  divisi,
} from "@/server/db/schema";
import { getTodayIsoInJakarta } from "@/lib/utils";
import { parseIcsHolidays, type ImportedHolidayJenis } from "@/lib/ics-holiday-parser";
import { getKonfigurasiCutiInternal } from "@/server/lib/saldo-cuti";
import { getEligibleApproverUsers } from "@/server/lib/cuti-approvers";
import { listEligibleLeaveUsers } from "@/server/lib/leave-eligibility";
import { requireAnyCapability, requirePermission, requireSession } from "@/server/actions/auth";
import { writeAuditLog } from "@/server/lib/audit";
import { recordHolidaySourceHistory } from "@/server/lib/attendance-holidays";
import { markAttendanceReminderScopeDirty } from "@/server/lib/attendance-reminders";
import {
  konfigurasiCutiSchema,
  generateSaldoSchema,
  cutiBersamaCreateSchema,
  cutiBersamaToggleSchema,
  koreksiSaldoSchema,
  koreksiSaldoBatchSchema,
} from "@/lib/validators/saldoCuti.schema";

// ─── KONFIGURASI CUTI ─────────────────────────────────────────────────────────

/** Internal helper — no permission check (used by other functions in this file) */
export async function getKonfigurasiCuti(tahun: number) {
  await requirePermission("saldoCuti", "view");
  return getKonfigurasiCutiInternal(tahun);
}

export type SaldoStatusTahun = {
  tahun: number;
  totalKaryawanAktif: number;
  totalSudahGenerate: number;
  totalBelumGenerate: number;
  sudahGenerateAwal: boolean;
};

export async function getSaldoStatusTahun(tahun: number): Promise<SaldoStatusTahun> {
  await requirePermission("saldoCuti", "view");

  const [eligibleUsers, generatedRows] = await Promise.all([
    listEligibleLeaveUsers(),
    db.select({ userId: saldoCutiTahunan.userId }).from(saldoCutiTahunan)
      .where(eq(saldoCutiTahunan.tahun, tahun)),
  ]);
  const generated = new Set(generatedRows.map((row) => row.userId));
  const totalKaryawanAktif = eligibleUsers.length;
  const totalSudahGenerate = eligibleUsers.filter((u) => generated.has(u.id)).length;

  return {
    tahun,
    totalKaryawanAktif,
    totalSudahGenerate,
    totalBelumGenerate: Math.max(0, totalKaryawanAktif - totalSudahGenerate),
    sudahGenerateAwal: generatedRows.length > 0,
  };
}

export async function getEligibleApproversForConfig() {
  await requirePermission("saldoCuti", "view");
  return getEligibleApproverUsers();
}

export async function upsertKonfigurasiCuti(input: unknown) {
  const session = await requirePermission("saldoCuti", "manage");

  const parsed = konfigurasiCutiSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const {
    tahun,
    kuotaCutiTahunan,
    kuotaCutiKompensasi,
    maksimalPotongCutiBersama,
    jumlahTahapApproval,
    labelTahap1,
    labelTahap2,
    defaultApproverTahap2Id,
  } = parsed.data;

  const normalizedApproverTahap2Id =
    jumlahTahapApproval === 2 ? (defaultApproverTahap2Id ?? null) : null;

  if (normalizedApproverTahap2Id) {
    const eligibleApprovers = await getEligibleApproverUsers();
    const isEligible = eligibleApprovers.some(
      (a) => a.id === normalizedApproverTahap2Id,
    );
    if (!isEligible) {
      return {
        ok: false as const,
        error:
          "Approver tahap 2 yang dipilih tidak aktif atau tidak memiliki izin approval cuti.",
      };
    }
  }

  const [existing] = await db
    .select({ id: konfigurasiCuti.id })
    .from(konfigurasiCuti)
    .where(eq(konfigurasiCuti.tahun, tahun))
    .limit(1);

  if (existing) {
    await db
      .update(konfigurasiCuti)
      .set({
        kuotaCutiTahunan,
        kuotaCutiKompensasi,
        maksimalPotongCutiBersama,
        jumlahTahapApproval,
        labelTahap1,
        labelTahap2,
        defaultApproverTahap2Id: normalizedApproverTahap2Id,
        updatedBy: session.user.id,
        updatedAt: new Date(),
      })
      .where(eq(konfigurasiCuti.id, existing.id));
  } else {
    await db.insert(konfigurasiCuti).values({
      tahun,
      kuotaCutiTahunan,
      kuotaCutiKompensasi,
      maksimalPotongCutiBersama,
      jumlahTahapApproval,
      labelTahap1,
      labelTahap2,
      defaultApproverTahap2Id: normalizedApproverTahap2Id,
      updatedBy: session.user.id,
    });
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "KONFIGURASI_CUTI_UPDATED",
    entitasType: "konfigurasi_cuti",
    entitasId: String(tahun),
    detail: {
      ...parsed.data,
      defaultApproverTahap2Id: normalizedApproverTahap2Id,
    },
  });

  revalidatePath("/cuti");
  revalidatePath("/cuti/kelola");
  return { ok: true as const };
}

// ─── GENERATE SALDO TAHUNAN ───────────────────────────────────────────────────

export async function generateSaldoTahunan(input: unknown) {
  const session = await requirePermission("saldoCuti", "manage");

  const parsed = generateSaldoSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const { tahun } = parsed.data;
  const currentYear = Number(getTodayIsoInJakarta().slice(0, 4));
  if (tahun < currentYear || tahun > currentYear + 1) {
    return {
      ok: false as const,
      error: `Generate saldo hanya diperbolehkan untuk tahun berjalan (${currentYear}) atau tahun depan (${currentYear + 1}).`,
    };
  }

  // Cek apakah sudah ada saldo untuk tahun ini
  const [existingCount] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(saldoCutiTahunan)
    .where(eq(saldoCutiTahunan.tahun, tahun));

  if ((existingCount?.total ?? 0) > 0) {
    return { ok: false as const, error: `Saldo untuk tahun ${tahun} sudah di-generate sebelumnya.` };
  }

  // Ambil konfigurasi
  const config = await getKonfigurasiCutiInternal(tahun);

  // Hanya akun aktif dengan izin pengajuan cuti efektif.
  const activeUsers = await listEligibleLeaveUsers();

  if (activeUsers.length === 0) {
    return { ok: false as const, error: "Tidak ada karyawan aktif yang memiliki izin pengajuan cuti." };
  }

  // Batch insert saldo cuti tahunan
  const saldoTahunanValues = activeUsers.map((u) => ({
    userId: u.id,
    tahun,
    kuotaAwal: config.kuotaCutiTahunan,
    cutiTerpakai: 0,
    cutiBersamaTerpakai: 0,
    sisaCuti: config.kuotaCutiTahunan,
  }));

  // Batch insert saldo cuti kompensasi
  const saldoKompensasiValues = activeUsers.map((u) => ({
    userId: u.id,
    tahun,
    kuota: config.kuotaCutiKompensasi,
    terpakai: 0,
    sisa: config.kuotaCutiKompensasi,
  }));

  await db.transaction(async (tx) => {
    await tx.insert(saldoCutiTahunan).values(saldoTahunanValues);
    await tx.insert(saldoCutiKompensasi).values(saldoKompensasiValues);
  });

  await writeAuditLog({
    userId: session.user.id,
    aksi: "SALDO_CUTI_GENERATED",
    entitasType: "saldo_cuti_tahunan",
    entitasId: String(tahun),
    detail: {
      tahun,
      jumlahKaryawan: activeUsers.length,
      kuotaTahunan: config.kuotaCutiTahunan,
      kuotaKompensasi: config.kuotaCutiKompensasi,
    },
  });

  revalidatePath("/cuti/kelola");
  return { ok: true as const, data: { jumlahKaryawan: activeUsers.length } };
}

/**
 * Sync saldo cuti untuk karyawan aktif yang belum memiliki record saldo
 * pada tahun terpilih (misal: karyawan baru bergabung/diaktifkan setelah generate awal).
 * Tidak menimpa saldo karyawan yang sudah ada.
 */
export async function syncSaldoKaryawanBaru(input: unknown) {
  const session = await requirePermission("saldoCuti", "manage");

  const parsed = generateSaldoSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const { tahun } = parsed.data;
  const currentYear = Number(getTodayIsoInJakarta().slice(0, 4));
  if (tahun < currentYear || tahun > currentYear + 1) {
    return {
      ok: false as const,
      error: `Sync karyawan baru hanya diperbolehkan untuk tahun berjalan (${currentYear}) atau tahun depan (${currentYear + 1}).`,
    };
  }

  const config = await getKonfigurasiCutiInternal(tahun);

  const [activeUsers, existingTahunan, existingKompensasi, cutiBersamaPotongRow] =
    await Promise.all([
      listEligibleLeaveUsers(),
      db
        .select({ userId: saldoCutiTahunan.userId })
        .from(saldoCutiTahunan)
        .where(eq(saldoCutiTahunan.tahun, tahun)),
      db
        .select({ userId: saldoCutiKompensasi.userId })
        .from(saldoCutiKompensasi)
        .where(eq(saldoCutiKompensasi.tahun, tahun)),
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(cutiBersama)
        .where(and(eq(cutiBersama.tahun, tahun), eq(cutiBersama.memotongSaldo, true))),
    ]);

  if (existingTahunan.length === 0) {
    return {
      ok: false as const,
      error: `Saldo tahun ${tahun} belum di-generate. Gunakan "Generate Saldo Tahun ${tahun}" terlebih dahulu.`,
    };
  }

  const existingTahunanSet = new Set(existingTahunan.map((r) => r.userId));
  const existingKompensasiSet = new Set(existingKompensasi.map((r) => r.userId));
  const cutiBersamaTerpakai = cutiBersamaPotongRow[0]?.total ?? 0;

  const missingTahunan = activeUsers.filter((u) => !existingTahunanSet.has(u.id));
  const missingKompensasi = activeUsers.filter((u) => !existingKompensasiSet.has(u.id));

  if (missingTahunan.length === 0 && missingKompensasi.length === 0) {
    return {
      ok: true as const,
      data: { jumlahDitambahkan: 0, pesan: `Semua karyawan dengan hak pengajuan cuti sudah memiliki saldo tahun ${tahun}.` },
    };
  }

  if (missingTahunan.length > 0) {
    await db
      .insert(saldoCutiTahunan)
      .values(
        missingTahunan.map((u) => ({
          userId: u.id,
          tahun,
          kuotaAwal: config.kuotaCutiTahunan,
          cutiTerpakai: 0,
          cutiBersamaTerpakai,
          sisaCuti: Math.max(0, config.kuotaCutiTahunan - cutiBersamaTerpakai),
        })),
      )
      .onConflictDoNothing();
  }

  if (missingKompensasi.length > 0) {
    await db
      .insert(saldoCutiKompensasi)
      .values(
        missingKompensasi.map((u) => ({
          userId: u.id,
          tahun,
          kuota: config.kuotaCutiKompensasi,
          terpakai: 0,
          sisa: config.kuotaCutiKompensasi,
        })),
      )
      .onConflictDoNothing();
  }

  const jumlahDitambahkan = new Set([...missingTahunan, ...missingKompensasi].map((u) => u.id)).size;

  await writeAuditLog({
    userId: session.user.id,
    aksi: "SALDO_CUTI_SYNCED",
    entitasType: "saldo_cuti_tahunan",
    entitasId: String(tahun),
    detail: {
      tahun,
      missingTahunan: missingTahunan.length,
      missingKompensasi: missingKompensasi.length,
      cutiBersamaTerpakai,
    },
  });

  revalidatePath("/cuti/kelola");
  revalidatePath("/cuti");
  return {
    ok: true as const,
    data: {
      jumlahDitambahkan,
      pesan: `Berhasil menambahkan saldo tahun ${tahun} untuk ${jumlahDitambahkan} karyawan aktif.`,
    },
  };
}

// ─── GET SALDO CUTI ───────────────────────────────────────────────────────────

export type SaldoCutiResponse = {
  tahunan: {
    kuotaAwal: number;
    cutiTerpakai: number;
    cutiBersamaTerpakai: number;
    sisaCuti: number;
    pendingHari: number;
  } | null;
  kompensasi: {
    kuota: number;
    terpakai: number;
    sisa: number;
    pendingHari: number;
  } | null;
};

export async function getSaldoCuti(userId: string, tahun: number): Promise<SaldoCutiResponse> {
  const session = await requireSession();
  if (userId === session.user.id) {
    await requirePermission("saldoCuti", "view");
  } else {
    await requireAnyCapability(["saldo_cuti:view_all", "saldo_cuti:manage"]);
  }

  if (!await employeeExists(userId)) return { tahunan: null, kompensasi: null };

  const [[tahunan], [kompensasi], pendingRows] = await Promise.all([
    db
      .select({
        kuotaAwal: saldoCutiTahunan.kuotaAwal,
        cutiTerpakai: saldoCutiTahunan.cutiTerpakai,
        cutiBersamaTerpakai: saldoCutiTahunan.cutiBersamaTerpakai,
        sisaCuti: saldoCutiTahunan.sisaCuti,
      })
      .from(saldoCutiTahunan)
      .where(and(eq(saldoCutiTahunan.userId, userId), eq(saldoCutiTahunan.tahun, tahun)))
      .limit(1),
    db
      .select({
        kuota: saldoCutiKompensasi.kuota,
        terpakai: saldoCutiKompensasi.terpakai,
        sisa: saldoCutiKompensasi.sisa,
      })
      .from(saldoCutiKompensasi)
      .where(and(eq(saldoCutiKompensasi.userId, userId), eq(saldoCutiKompensasi.tahun, tahun)))
      .limit(1),
    db
      .select({
        jenisCuti: pengajuanCuti.jenisCuti,
        total: sql<number>`COALESCE(SUM(${pengajuanCuti.jumlahHari}), 0)::int`,
      })
      .from(pengajuanCuti)
      .where(
        and(
          eq(pengajuanCuti.userId, userId),
          eq(pengajuanCuti.status, "diajukan"),
          gte(pengajuanCuti.tanggalMulai, `${tahun}-01-01`),
          lte(pengajuanCuti.tanggalMulai, `${tahun}-12-31`),
        ),
      )
      .groupBy(pengajuanCuti.jenisCuti),
  ]);

  let pendingTahunan = 0;
  let pendingKompensasi = 0;
  for (const r of pendingRows) {
    if (r.jenisCuti === "tahunan") pendingTahunan = r.total;
    if (r.jenisCuti === "kompensasi") pendingKompensasi = r.total;
  }

  return {
    tahunan: tahunan ? { ...tahunan, pendingHari: pendingTahunan } : null,
    kompensasi: kompensasi ? { ...kompensasi, pendingHari: pendingKompensasi } : null,
  };
}

// ─── GET ALL SALDO (ADMIN) ────────────────────────────────────────────────────

export type SaldoCutiRow = {
  userId: string;
  namaLengkap: string | null;
  jabatan: string | null;
  divisiNama: string | null;
  kuotaAwal: number;
  cutiTerpakai: number;
  cutiBersamaTerpakai: number;
  sisaCuti: number;
  kompensasiKuota: number | null;
  kompensasiTerpakai: number | null;
  kompensasiSisa: number | null;
};

export async function getAllSaldoCuti(tahun: number, opts?: { page?: number; pageSize?: number }) {
  await requirePermission("saldoCuti", "manage");

  const page = Math.max(1, opts?.page ?? 1);
  const pageSize = opts?.pageSize ?? 50;
  const offset = (page - 1) * pageSize;

  const [[totalRow], rows, existingUserIds, eligibleUsers] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(saldoCutiTahunan)
      .innerJoin(users, eq(saldoCutiTahunan.userId, users.id))
      .where(and(eq(saldoCutiTahunan.tahun, tahun), employeeIdentity())),
    db
      .select({
        userId: saldoCutiTahunan.userId,
        namaLengkap: users.namaLengkap,
        jabatan: users.jabatan,
        divisiNama: divisi.nama,
        kuotaAwal: saldoCutiTahunan.kuotaAwal,
        cutiTerpakai: saldoCutiTahunan.cutiTerpakai,
        cutiBersamaTerpakai: saldoCutiTahunan.cutiBersamaTerpakai,
        sisaCuti: saldoCutiTahunan.sisaCuti,
        kompensasiKuota: saldoCutiKompensasi.kuota,
        kompensasiTerpakai: saldoCutiKompensasi.terpakai,
        kompensasiSisa: saldoCutiKompensasi.sisa,
      })
      .from(saldoCutiTahunan)
      .leftJoin(users, eq(saldoCutiTahunan.userId, users.id))
      .leftJoin(divisi, eq(users.divisiId, divisi.id))
      .leftJoin(
        saldoCutiKompensasi,
        and(
          eq(saldoCutiTahunan.userId, saldoCutiKompensasi.userId),
          eq(saldoCutiKompensasi.tahun, tahun),
        ),
      )
      .where(and(eq(saldoCutiTahunan.tahun, tahun), employeeIdentity()))
      .orderBy(users.namaLengkap)
      .limit(pageSize)
      .offset(offset),
    db
      .select({ userId: saldoCutiTahunan.userId })
      .from(saldoCutiTahunan)
      .where(eq(saldoCutiTahunan.tahun, tahun)),
    listEligibleLeaveUsers(),
  ]);

  const existingIds = new Set(existingUserIds.map((r) => r.userId));
  const missingActiveUsersCount = eligibleUsers.filter((u) => !existingIds.has(u.id)).length;

  return {
    rows,
    total: totalRow?.total ?? 0,
    missingActiveUsersCount,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil((totalRow?.total ?? 0) / pageSize)),
  };
}

// ─── KOREKSI SALDO (ADMIN) ────────────────────────────────────────────────────

export async function koreksiSaldo(input: unknown) {
  const session = await requirePermission("saldoCuti", "manage");

  const parsed = koreksiSaldoSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const { userId, tahun, jenis, field, value } = parsed.data;
  if (!await employeeExists(userId)) return { ok: false as const, error: "Target bukan pegawai." };

  if (jenis === "tahunan") {
    const [existing] = await db
      .select()
      .from(saldoCutiTahunan)
      .where(and(eq(saldoCutiTahunan.userId, userId), eq(saldoCutiTahunan.tahun, tahun)))
      .limit(1);

    if (!existing) {
      return { ok: false as const, error: "Saldo cuti tahunan tidak ditemukan." };
    }

    const updates: Record<string, number> = { [field]: value };

    // Recalculate sisaCuti
    const kuotaAwal = field === "kuotaAwal" ? value : existing.kuotaAwal;
    const cutiTerpakai = field === "cutiTerpakai" ? value : existing.cutiTerpakai;
    const cutiBersamaTerpakai = field === "cutiBersamaTerpakai" ? value : existing.cutiBersamaTerpakai;
    updates.sisaCuti = Math.max(0, kuotaAwal - cutiTerpakai - cutiBersamaTerpakai);

    await db
      .update(saldoCutiTahunan)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(eq(saldoCutiTahunan.userId, userId), eq(saldoCutiTahunan.tahun, tahun)));
  } else {
    const [existing] = await db
      .select()
      .from(saldoCutiKompensasi)
      .where(and(eq(saldoCutiKompensasi.userId, userId), eq(saldoCutiKompensasi.tahun, tahun)))
      .limit(1);

    if (!existing) {
      return { ok: false as const, error: "Saldo cuti kompensasi tidak ditemukan." };
    }

    const updates: Record<string, number> = { [field]: value };

    // Recalculate sisa
    const kuota = field === "kuota" ? value : existing.kuota;
    const terpakai = field === "terpakai" ? value : existing.terpakai;
    updates.sisa = Math.max(0, kuota - terpakai);

    await db
      .update(saldoCutiKompensasi)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(eq(saldoCutiKompensasi.userId, userId), eq(saldoCutiKompensasi.tahun, tahun)));
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "SALDO_CUTI_KOREKSI",
    entitasType: jenis === "tahunan" ? "saldo_cuti_tahunan" : "saldo_cuti_kompensasi",
    entitasId: `${userId}_${tahun}`,
    detail: { userId, tahun, jenis, field, value },
  });

  revalidatePath("/cuti/kelola");
  revalidatePath("/cuti");
  return { ok: true as const };
}

/**
 * Koreksi sekaligus seluruh komponen saldo cuti tahunan & kompensasi satu karyawan.
 */
export async function koreksiSaldoBatch(input: unknown) {
  const session = await requirePermission("saldoCuti", "manage");

  const parsed = koreksiSaldoBatchSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const {
    userId,
    tahun,
    kuotaAwal,
    cutiTerpakai,
    cutiBersamaTerpakai,
    kompensasiKuota,
    kompensasiTerpakai,
    catatan,
  } = parsed.data;

  if (!await employeeExists(userId)) return { ok: false as const, error: "Target bukan pegawai." };
  const sisaCuti = Math.max(0, kuotaAwal - cutiTerpakai - cutiBersamaTerpakai);
  const kompensasiSisa = Math.max(0, kompensasiKuota - kompensasiTerpakai);

  const [existingTahunan] = await db
    .select({ id: saldoCutiTahunan.id })
    .from(saldoCutiTahunan)
    .where(and(eq(saldoCutiTahunan.userId, userId), eq(saldoCutiTahunan.tahun, tahun)))
    .limit(1);

  const [existingKomp] = await db
    .select({ id: saldoCutiKompensasi.id })
    .from(saldoCutiKompensasi)
    .where(and(eq(saldoCutiKompensasi.userId, userId), eq(saldoCutiKompensasi.tahun, tahun)))
    .limit(1);

  // A new balance (either type) requires current entitlement.
  // Existing historical balances remain editable for an employee.
  if ((!existingTahunan || !existingKomp) && !(await listEligibleLeaveUsers()).some((row) => row.id === userId)) {
    return { ok: false as const, error: "Pegawai tidak memiliki hak saldo cuti." };
  }

  if (existingTahunan) {
    await db
      .update(saldoCutiTahunan)
      .set({
        kuotaAwal,
        cutiTerpakai,
        cutiBersamaTerpakai,
        sisaCuti,
        updatedAt: new Date(),
      })
      .where(eq(saldoCutiTahunan.id, existingTahunan.id));
  } else {
    await db.insert(saldoCutiTahunan).values({
      userId,
      tahun,
      kuotaAwal,
      cutiTerpakai,
      cutiBersamaTerpakai,
      sisaCuti,
    });
  }

  if (existingKomp) {
    await db
      .update(saldoCutiKompensasi)
      .set({
        kuota: kompensasiKuota,
        terpakai: kompensasiTerpakai,
        sisa: kompensasiSisa,
        updatedAt: new Date(),
      })
      .where(eq(saldoCutiKompensasi.id, existingKomp.id));
  } else {
    await db.insert(saldoCutiKompensasi).values({
      userId,
      tahun,
      kuota: kompensasiKuota,
      terpakai: kompensasiTerpakai,
      sisa: kompensasiSisa,
    });
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "SALDO_CUTI_KOREKSI",
    entitasType: "saldo_cuti_tahunan",
    entitasId: `${userId}_${tahun}`,
    detail: {
      userId,
      tahun,
      kuotaAwal,
      cutiTerpakai,
      cutiBersamaTerpakai,
      sisaCuti,
      kompensasiKuota,
      kompensasiTerpakai,
      kompensasiSisa,
      catatan: catatan || null,
    },
  });

  revalidatePath("/cuti/kelola");
  revalidatePath("/cuti");
  return { ok: true as const };
}

// ─── CUTI BERSAMA ─────────────────────────────────────────────────────────────

export async function listCutiBersama(tahun: number) {
  await requirePermission("saldoCuti", "view");

  const rows = await db
    .select()
    .from(cutiBersama)
    .where(eq(cutiBersama.tahun, tahun))
    .orderBy(cutiBersama.tanggal);

  return rows;
}

export async function createCutiBersama(input: unknown) {
  const session = await requirePermission("saldoCuti", "manage");

  const parsed = cutiBersamaCreateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const { tahun, tanggal, keterangan } = parsed.data;

  // Cek batas maksimal pemotongan di luar tx (konfigurasi statis per tahun)
  const config = await getKonfigurasiCutiInternal(tahun);

  const txResult = await db.transaction(async (tx) => {
    // Cek duplikat tanggal di dalam transaksi
    const [existing] = await tx
      .select({ id: cutiBersama.id })
      .from(cutiBersama)
      .where(eq(cutiBersama.tanggal, tanggal))
      .limit(1);

    if (existing) {
      return {
        ok: false as const,
        error: `Tanggal ${tanggal} sudah terdaftar sebagai cuti bersama.`,
      };
    }

    const [countPotong] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(cutiBersama)
      .where(and(eq(cutiBersama.tahun, tahun), eq(cutiBersama.memotongSaldo, true)));

    const sudahPotong = countPotong?.total ?? 0;
    const bisaPotong = sudahPotong < config.maksimalPotongCutiBersama;

    const [inserted] = await tx
      .insert(cutiBersama)
      .values({
        tahun,
        tanggal,
        keterangan,
        memotongSaldo: bisaPotong,
        createdBy: session.user.id,
      })
      .returning({ id: cutiBersama.id, memotongSaldo: cutiBersama.memotongSaldo });

    if (bisaPotong) {
      await tx
        .update(saldoCutiTahunan)
        .set({
          cutiBersamaTerpakai: sql`${saldoCutiTahunan.cutiBersamaTerpakai} + 1`,
          sisaCuti: sql`GREATEST(0, ${saldoCutiTahunan.sisaCuti} - 1)`,
          updatedAt: new Date(),
        })
        .where(and(eq(saldoCutiTahunan.tahun, tahun), sql`EXISTS (SELECT 1 FROM ${users} WHERE ${users.id} = ${saldoCutiTahunan.userId} AND ${employeeIdentity()})`));
    }

    await recordHolidaySourceHistory(
      [
        {
          source: "cuti_bersama",
          workDate: tanggal,
          operation: "upsert",
          label: keterangan,
          changedBy: session.user.id,
        },
      ],
      tx,
    );

    // F4.1-REV-04: cuti bersama baru mengubah eligibility reminder tanggal ini.
    await markAttendanceReminderScopeDirty(tx, {
      workDates: [tanggal],
      reason: "shared_holiday_upserted",
    });

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "CUTI_BERSAMA_CREATED",
        entitasType: "cuti_bersama",
        entitasId: String(inserted?.id),
        detail: { tahun, tanggal, keterangan, memotongSaldo: bisaPotong },
      },
      tx,
    );

    return {
      ok: true as const,
      data: {
        id: inserted?.id,
        memotongSaldo: bisaPotong,
        pesan: bisaPotong
          ? "Cuti bersama ditambahkan dan memotong saldo seluruh karyawan."
          : "Cuti bersama ditambahkan sebagai libur (tidak memotong saldo — batas maksimal tercapai).",
      },
    };
  });

  if (txResult.ok) {
    revalidatePath("/cuti/kelola");
    revalidatePath("/cuti");
    revalidatePath("/absensi");
    revalidatePath("/absensi/kelola");
    updateTag(DASHBOARD_TAGS.agenda);
  }
  return txResult;
}

export async function deleteCutiBersama(id: number) {
  const session = await requirePermission("saldoCuti", "manage");

  const txResult = await db.transaction(async (tx) => {
    const [record] = await tx
      .select()
      .from(cutiBersama)
      .where(eq(cutiBersama.id, id))
      .for("update");

    if (!record) {
      return { ok: false as const, error: "Data cuti bersama tidak ditemukan." };
    }

    if (record.memotongSaldo) {
      await tx
        .update(saldoCutiTahunan)
        .set({
          cutiBersamaTerpakai: sql`GREATEST(0, ${saldoCutiTahunan.cutiBersamaTerpakai} - 1)`,
          sisaCuti: sql`LEAST(${saldoCutiTahunan.kuotaAwal}, ${saldoCutiTahunan.sisaCuti} + 1)`,
          updatedAt: new Date(),
        })
        .where(and(eq(saldoCutiTahunan.tahun, record.tahun), sql`EXISTS (SELECT 1 FROM ${users} WHERE ${users.id} = ${saldoCutiTahunan.userId} AND ${employeeIdentity()})`));
    }

    await tx.delete(cutiBersama).where(eq(cutiBersama.id, id));

    await recordHolidaySourceHistory(
      [
        {
          source: "cuti_bersama",
          workDate: record.tanggal,
          operation: "delete",
          label: record.keterangan,
          changedBy: session.user.id,
        },
      ],
      tx,
    );

    // F4.1-REV-04: tanggal yang kembali menjadi hari kerja perlu dibangun ulang.
    await markAttendanceReminderScopeDirty(tx, {
      workDates: [record.tanggal],
      reason: "shared_holiday_deleted",
    });

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "CUTI_BERSAMA_DELETED",
        entitasType: "cuti_bersama",
        entitasId: String(id),
        detail: {
          tanggal: record.tanggal,
          keterangan: record.keterangan,
          memotongSaldo: record.memotongSaldo,
        },
      },
      tx,
    );

    return { ok: true as const };
  });

  if (txResult.ok) {
    revalidatePath("/cuti/kelola");
    revalidatePath("/cuti");
    revalidatePath("/absensi");
    revalidatePath("/absensi/kelola");
    updateTag(DASHBOARD_TAGS.agenda);
  }
  return txResult;
}

export async function toggleMemotongSaldo(input: unknown) {
  const session = await requirePermission("saldoCuti", "manage");

  const parsed = cutiBersamaToggleSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const { id, memotongSaldo } = parsed.data;

  const [initialRecord] = await db
    .select({ tahun: cutiBersama.tahun })
    .from(cutiBersama)
    .where(eq(cutiBersama.id, id))
    .limit(1);

  if (!initialRecord) {
    return { ok: false as const, error: "Data cuti bersama tidak ditemukan." };
  }

  const config = memotongSaldo
    ? await getKonfigurasiCutiInternal(initialRecord.tahun)
    : null;

  const txResult = await db.transaction(async (tx) => {
    const [record] = await tx
      .select()
      .from(cutiBersama)
      .where(eq(cutiBersama.id, id))
      .for("update");

    if (!record) {
      return { ok: false as const, error: "Data cuti bersama tidak ditemukan." };
    }

    if (record.memotongSaldo === memotongSaldo) {
      return { ok: true as const }; // Tidak ada perubahan
    }

    let melebihiBatasKonfigurasi = false;
    if (memotongSaldo && config) {
      const [countPotong] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(cutiBersama)
        .where(and(eq(cutiBersama.tahun, record.tahun), eq(cutiBersama.memotongSaldo, true)));

      melebihiBatasKonfigurasi = (countPotong?.total ?? 0) >= config.maksimalPotongCutiBersama;

      await tx
        .update(saldoCutiTahunan)
        .set({
          cutiBersamaTerpakai: sql`${saldoCutiTahunan.cutiBersamaTerpakai} + 1`,
          sisaCuti: sql`GREATEST(0, ${saldoCutiTahunan.sisaCuti} - 1)`,
          updatedAt: new Date(),
        })
        .where(and(eq(saldoCutiTahunan.tahun, record.tahun), sql`EXISTS (SELECT 1 FROM ${users} WHERE ${users.id} = ${saldoCutiTahunan.userId} AND ${employeeIdentity()})`));
    } else {
      await tx
        .update(saldoCutiTahunan)
        .set({
          cutiBersamaTerpakai: sql`GREATEST(0, ${saldoCutiTahunan.cutiBersamaTerpakai} - 1)`,
          sisaCuti: sql`LEAST(${saldoCutiTahunan.kuotaAwal}, ${saldoCutiTahunan.sisaCuti} + 1)`,
          updatedAt: new Date(),
        })
        .where(and(eq(saldoCutiTahunan.tahun, record.tahun), sql`EXISTS (SELECT 1 FROM ${users} WHERE ${users.id} = ${saldoCutiTahunan.userId} AND ${employeeIdentity()})`));
    }

    await tx
      .update(cutiBersama)
      .set({ memotongSaldo })
      .where(eq(cutiBersama.id, id));

    await recordHolidaySourceHistory(
      [
        {
          source: "cuti_bersama",
          workDate: record.tanggal,
          operation: "upsert",
          label: record.keterangan,
          changedBy: session.user.id,
        },
      ],
      tx,
    );

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "CUTI_BERSAMA_TOGGLE_POTONG",
        entitasType: "cuti_bersama",
        entitasId: String(id),
        detail: {
          tanggal: record.tanggal,
          memotongSaldo,
          melebihiBatasKonfigurasi,
          maksimalPotongCutiBersama: config?.maksimalPotongCutiBersama ?? null,
        },
      },
      tx,
    );

    return { ok: true as const };
  });

  if (txResult.ok) {
    revalidatePath("/cuti/kelola");
    revalidatePath("/cuti");
    revalidatePath("/absensi");
    revalidatePath("/absensi/kelola");
    updateTag(DASHBOARD_TAGS.agenda);
  }
  return txResult;
}

// ─── PREVIEW & IMPORT KALENDER LIBUR ──────────────────────────────────────────

const GOOGLE_ID_HOLIDAY_ICS_URL =
  "https://calendar.google.com/calendar/ical/id.indonesian%23holiday%40group.v.calendar.google.com/public/basic.ics";

const previewKalenderLiburSchema = z.discriminatedUnion("source", [
  z.object({
    tahun: z.number().int().min(2020).max(2100),
    source: z.literal("google_id"),
  }),
  z.object({
    tahun: z.number().int().min(2020).max(2100),
    source: z.literal("ics_text"),
    icsContent: z.string().min(1, "Konten file .ics tidak boleh kosong.").max(2_000_000),
  }),
]);

export type PreviewKalenderLiburItem = {
  tanggal: string;
  keterangan: string;
  jenis: ImportedHolidayJenis;
  memotongSaldo: boolean;
  sudahTerdaftar: boolean;
  existingSource: ImportedHolidayJenis | null;
};

export async function previewKalenderLibur(input: unknown) {
  await requirePermission("saldoCuti", "manage");

  const parsed = previewKalenderLiburSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Input preview kalender tidak valid.",
    };
  }

  let rawIcs = "";
  if (parsed.data.source === "google_id") {
    try {
      const res = await fetch(GOOGLE_ID_HOLIDAY_ICS_URL, {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        return {
          ok: false as const,
          error: `Gagal mengambil kalender Google (HTTP ${res.status}). Silakan coba upload file .ics secara manual.`,
        };
      }
      rawIcs = await res.text();
    } catch {
      return {
        ok: false as const,
        error: "Tidak dapat terhubung ke Google Calendar. Pastikan koneksi internet tersedia atau gunakan upload file .ics.",
      };
    }
  } else {
    rawIcs = parsed.data.icsContent;
  }

  const parsedItems = parseIcsHolidays(rawIcs, parsed.data.tahun);
  if (parsedItems.length === 0) {
    return {
      ok: false as const,
      error: `Tidak ada data libur yang ditemukan untuk tahun ${parsed.data.tahun}.`,
    };
  }

  const [existingNat, existingCb] = await Promise.all([
    db
      .select({ date: nationalHolidays.date })
      .from(nationalHolidays)
      .where(eq(nationalHolidays.year, parsed.data.tahun)),
    db
      .select({ tanggal: cutiBersama.tanggal })
      .from(cutiBersama)
      .where(eq(cutiBersama.tahun, parsed.data.tahun)),
  ]);

  const natSet = new Set(existingNat.map((r) => r.date));
  const cbSet = new Set(existingCb.map((r) => r.tanggal));

  const items: PreviewKalenderLiburItem[] = parsedItems.map((item) => {
    const existingSource: ImportedHolidayJenis | null = cbSet.has(item.tanggal)
      ? "cuti_bersama"
      : natSet.has(item.tanggal)
        ? "national_holiday"
        : null;

    return {
      tanggal: item.tanggal,
      keterangan: item.keterangan,
      jenis: existingSource ?? item.suggestedJenis,
      memotongSaldo: false,
      sudahTerdaftar: existingSource !== null,
      existingSource,
    };
  });

  return { ok: true as const, items };
}

const importKalenderLiburSchema = z.object({
  tahun: z.number().int().min(2020).max(2100),
  items: z
    .array(
      z.object({
        tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD"),
        keterangan: z.string().trim().min(1, "Keterangan wajib diisi").max(200),
        jenis: z.enum(["national_holiday", "cuti_bersama"]),
        memotongSaldo: z.boolean(),
      }),
    )
    .min(1, "Pilih minimal satu tanggal untuk diimpor.")
    .max(200),
});

export async function importKalenderLibur(input: unknown) {
  const session = await requirePermission("saldoCuti", "manage");

  const parsed = importKalenderLiburSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data import kalender tidak valid.",
    };
  }

  const { tahun, items } = parsed.data;
  for (const item of items) {
    if (Number(item.tanggal.slice(0, 4)) !== tahun) {
      return {
        ok: false as const,
        error: `Tanggal ${item.tanggal} tidak sesuai dengan tahun ${tahun}.`,
      };
    }
  }

  const dates = Array.from(new Set(items.map((i) => i.tanggal)));

  const txResult = await db.transaction(async (tx) => {
    const [existingNat, existingCb] = await Promise.all([
      tx
        .select({ date: nationalHolidays.date })
        .from(nationalHolidays)
        .where(inArray(nationalHolidays.date, dates)),
      tx
        .select({ tanggal: cutiBersama.tanggal })
        .from(cutiBersama)
        .where(inArray(cutiBersama.tanggal, dates)),
    ]);

    const existingDates = new Set([
      ...existingNat.map((r) => r.date),
      ...existingCb.map((r) => r.tanggal),
    ]);

    const natToInsert: Array<{ id: string; date: string; name: string; year: number }> = [];
    const cbToInsert: Array<{
      tahun: number;
      tanggal: string;
      keterangan: string;
      memotongSaldo: boolean;
      createdBy: string;
    }> = [];
    const historyEntries: Parameters<typeof recordHolidaySourceHistory>[0][number][] = [];

    for (const item of items) {
      if (existingDates.has(item.tanggal)) continue;
      existingDates.add(item.tanggal);

      if (item.jenis === "national_holiday") {
        natToInsert.push({
          id: nanoid(),
          date: item.tanggal,
          name: item.keterangan,
          year: tahun,
        });
        historyEntries.push({
          source: "national_holiday",
          workDate: item.tanggal,
          operation: "upsert",
          label: item.keterangan,
          changedBy: session.user.id,
        });
      } else {
        cbToInsert.push({
          tahun,
          tanggal: item.tanggal,
          keterangan: item.keterangan,
          memotongSaldo: item.memotongSaldo,
          createdBy: session.user.id,
        });
        historyEntries.push({
          source: "cuti_bersama",
          workDate: item.tanggal,
          operation: "upsert",
          label: item.keterangan,
          changedBy: session.user.id,
        });
      }
    }

    if (natToInsert.length > 0) {
      await tx.insert(nationalHolidays).values(natToInsert).onConflictDoNothing();
    }
    if (cbToInsert.length > 0) {
      await tx.insert(cutiBersama).values(cbToInsert).onConflictDoNothing();
    }

    const totalPotongBaru = cbToInsert.filter((c) => c.memotongSaldo).length;
    if (totalPotongBaru > 0) {
      await tx
        .update(saldoCutiTahunan)
        .set({
          cutiBersamaTerpakai: sql`${saldoCutiTahunan.cutiBersamaTerpakai} + ${totalPotongBaru}`,
          sisaCuti: sql`GREATEST(0, ${saldoCutiTahunan.sisaCuti} - ${totalPotongBaru})`,
          updatedAt: new Date(),
        })
        .where(and(eq(saldoCutiTahunan.tahun, tahun), sql`EXISTS (SELECT 1 FROM ${users} WHERE ${users.id} = ${saldoCutiTahunan.userId} AND ${employeeIdentity()})`));
    }

    const insertedDates = [
      ...natToInsert.map((n) => n.date),
      ...cbToInsert.map((c) => c.tanggal),
    ];

    if (historyEntries.length > 0) {
      await recordHolidaySourceHistory(historyEntries, tx);
    }
    if (insertedDates.length > 0) {
      await markAttendanceReminderScopeDirty(tx, {
        workDates: insertedDates,
        reason: "shared_holiday_upserted",
      });
    }

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "KALENDER_LIBUR_IMPORTED",
        entitasType: "cuti_bersama",
        entitasId: String(tahun),
        detail: {
          tahun,
          nationalHolidaysAdded: natToInsert.length,
          cutiBersamaAdded: cbToInsert.length,
          cutiBersamaPotongSaldo: totalPotongBaru,
          skippedCount: items.length - insertedDates.length,
        },
      },
      tx,
    );

    return {
      ok: true as const,
      data: {
        nationalHolidaysAdded: natToInsert.length,
        cutiBersamaAdded: cbToInsert.length,
        cutiBersamaPotongSaldo: totalPotongBaru,
        skippedCount: items.length - insertedDates.length,
      },
    };
  });

  if (txResult.ok) {
    revalidatePath("/cuti/kelola");
    revalidatePath("/cuti");
    revalidatePath("/absensi");
    revalidatePath("/absensi/kelola");
    revalidatePath("/jadwal-otomatis/master-data");
    updateTag(DASHBOARD_TAGS.agenda);
  }

  return txResult;
}
