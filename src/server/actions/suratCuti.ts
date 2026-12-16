"use server";

import { eq, and, asc } from "drizzle-orm";
import { db } from "@/server/db";
import {
  cutiApprovalSteps,
  divisi,
  pengajuanCuti,
  saldoCutiTahunan,
  users,
} from "@/server/db/schema";
import { getCurrentUserAccess, requirePermission } from "@/server/actions/auth";
import { canViewAllCuti, cutiVisibleTo } from "@/server/lib/cuti-access";

export type SuratCutiApprovalStep = {
  stepOrder: number;
  stepLabel: string;
  approverNama: string;
  approverJabatan: string | null;
  status: string;
  actedAt: string | null;
};

export type DataSuratCuti = {
  // Data pengajuan
  id: string;
  tanggalPengajuan: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  jumlahHari: number;
  jenisCuti: string;
  alasan: string;
  status: string;
  approvalCode: string | null;
  approvedAt: string | null;
  // Data pemohon
  namaPemohon: string;
  jabatanPemohon: string | null;
  divisiPemohon: string;
  tahunBergabung: string;
  noHpPemohon: string;
  // Delegasi / PIC Pengganti
  namaDelegasi: string | null;
  jabatanDelegasi: string | null;
  delegasiCatatan: string | null;
  // Data approver tujuan (final step atau approvedBy)
  namaApprover: string | null;
  jabatanApprover: string | null;
  // Daftar tahap approval (1 atau 2 tahap)
  approvalSteps: SuratCutiApprovalStep[];
  // Rangkuman saldo tahunan
  tahunCuti: number;
  kuotaAwal: number;
  cutiBersamaTerpakai: number;
  cutiSudahDiambil: number;
  cutiDiambilSekarang: number;
  potonganSaldoTahunan: number;
  sisaCuti: number;
};

export async function getDataSuratCuti(pengajuanCutiId: string): Promise<{
  ok: boolean;
  data?: DataSuratCuti;
  error?: string;
}> {
  const session = await requirePermission("cuti", "view");
  const access = await getCurrentUserAccess();
  const visibility = cutiVisibleTo(session.user.id, access);


  const [cuti] = await db
    .select({
      id: pengajuanCuti.id,
      userId: pengajuanCuti.userId,
      jenisCuti: pengajuanCuti.jenisCuti,
      tanggalMulai: pengajuanCuti.tanggalMulai,
      tanggalSelesai: pengajuanCuti.tanggalSelesai,
      jumlahHari: pengajuanCuti.jumlahHari,
      alasan: pengajuanCuti.alasan,
      status: pengajuanCuti.status,
      approvalCode: pengajuanCuti.approvalCode,
      approvedBy: pengajuanCuti.approvedBy,
      approvedAt: pengajuanCuti.approvedAt,
      delegasiUserId: pengajuanCuti.delegasiUserId,
      delegasiCatatan: pengajuanCuti.delegasiCatatan,
      createdAt: pengajuanCuti.createdAt,
      namaPemohon: users.namaLengkap,
      jabatanPemohon: users.jabatan,
      divisiId: users.divisiId,
      tanggalMasuk: users.tanggalMasuk,
      noHp: users.noHp,
    })
    .from(pengajuanCuti)
    .leftJoin(users, eq(pengajuanCuti.userId, users.id))
    .where(and(eq(pengajuanCuti.id, pengajuanCutiId), visibility))
    .limit(1);

  if (!cuti) {
    return { ok: false, error: "Data cuti tidak ditemukan." };
  }

  const restrictedReader = !canViewAllCuti(access) && cuti.userId !== session.user.id;
  const tahunCuti = Number(cuti.tanggalMulai.slice(0, 4));

  const [divRow, stepRows, delegasiRow, saldoRow] = await Promise.all([
    cuti.divisiId
      ? db
          .select({ nama: divisi.nama })
          .from(divisi)
          .where(eq(divisi.id, cuti.divisiId))
          .limit(1)
      : Promise.resolve([]),
    db
      .select({
        stepOrder: cutiApprovalSteps.stepOrder,
        stepLabel: cutiApprovalSteps.stepLabel,
        approverNama: users.namaLengkap,
        approverJabatan: users.jabatan,
        status: cutiApprovalSteps.status,
        actedAt: cutiApprovalSteps.actedAt,
      })
      .from(cutiApprovalSteps)
      .leftJoin(users, eq(cutiApprovalSteps.approverId, users.id))
      .where(eq(cutiApprovalSteps.pengajuanCutiId, pengajuanCutiId))
      .orderBy(asc(cutiApprovalSteps.stepOrder)),
    cuti.delegasiUserId
      ? db
          .select({ nama: users.namaLengkap, jabatan: users.jabatan })
          .from(users)
          .where(eq(users.id, cuti.delegasiUserId))
          .limit(1)
      : Promise.resolve([]),
    db
      .select({
        kuotaAwal: saldoCutiTahunan.kuotaAwal,
        cutiTerpakai: saldoCutiTahunan.cutiTerpakai,
        cutiBersamaTerpakai: saldoCutiTahunan.cutiBersamaTerpakai,
        sisaCuti: saldoCutiTahunan.sisaCuti,
      })
      .from(saldoCutiTahunan)
      .where(
        and(
          eq(saldoCutiTahunan.userId, cuti.userId),
          eq(saldoCutiTahunan.tahun, tahunCuti),
        ),
      )
      .limit(1),
  ]);

  const divisiNama = divRow[0]?.nama ?? "-";
  const approvalSteps: SuratCutiApprovalStep[] = stepRows.map((s) => ({
    stepOrder: s.stepOrder,
    stepLabel: s.stepLabel,
    approverNama: s.approverNama ?? "Approver",
    approverJabatan: s.approverJabatan,
    status: s.status,
    actedAt: s.actedAt ? s.actedAt.toISOString() : null,
  }));

  // Tentukan approver tujuan surat (prioritas: tahap terakhir dari steps, lalu approvedBy)
  const finalStep = approvalSteps[approvalSteps.length - 1];
  let namaApprover: string | null = finalStep?.approverNama ?? null;
  let jabatanApprover: string | null = finalStep?.approverJabatan ?? null;

  if (!namaApprover && cuti.approvedBy) {
    const [approver] = await db
      .select({ nama: users.namaLengkap, jabatan: users.jabatan })
      .from(users)
      .where(eq(users.id, cuti.approvedBy))
      .limit(1);
    namaApprover = approver?.nama ?? null;
    jabatanApprover = approver?.jabatan ?? null;
  }

  const saldo = saldoRow[0];
  const kuotaAwal = saldo?.kuotaAwal ?? 12;
  const cutiBersamaTerpakai = saldo?.cutiBersamaTerpakai ?? 0;
  const cutiDiambilSekarang = cuti.jumlahHari;

  // Hindari double-count: saat sudah disetujui dan jenis tahunan, saldo.cutiTerpakai
  // sudah memasukkan pengajuan ini.
  const isTahunan = cuti.jenisCuti === "tahunan";
  const cutiSudahDiambil =
    cuti.status === "disetujui" && isTahunan
      ? Math.max(0, (saldo?.cutiTerpakai ?? 0) - cutiDiambilSekarang)
      : (saldo?.cutiTerpakai ?? 0);

  const sisaCuti =
    cuti.status === "disetujui" || !isTahunan
      ? (saldo?.sisaCuti ?? 0)
      : Math.max(0, (saldo?.sisaCuti ?? 0) - cutiDiambilSekarang);

  return {
    ok: true,
    data: {
      id: cuti.id,
      tanggalPengajuan: cuti.createdAt
        ? cuti.createdAt.toISOString()
        : new Date().toISOString(),
      tanggalMulai: cuti.tanggalMulai,
      tanggalSelesai: cuti.tanggalSelesai,
      jumlahHari: cuti.jumlahHari,
      jenisCuti: cuti.jenisCuti,
      alasan: restrictedReader && cuti.jenisCuti === "sakit" ? "Informasi pribadi" : (cuti.alasan ?? "-"),
      status: cuti.status,
      approvalCode: cuti.approvalCode,
      approvedAt: cuti.approvedAt ? cuti.approvedAt.toISOString() : null,
      namaPemohon: cuti.namaPemohon ?? "-",
      jabatanPemohon: cuti.jabatanPemohon ?? null,
      divisiPemohon: divisiNama,
      tahunBergabung: cuti.tanggalMasuk
        ? cuti.tanggalMasuk.slice(0, 4)
        : "-",
      noHpPemohon: restrictedReader ? "-" : (cuti.noHp ?? "-"),
      namaDelegasi: delegasiRow[0]?.nama ?? null,
      jabatanDelegasi: delegasiRow[0]?.jabatan ?? null,
      delegasiCatatan: restrictedReader && cuti.jenisCuti === "sakit" ? null : (cuti.delegasiCatatan ?? null),
      namaApprover,
      jabatanApprover,
      approvalSteps,
      tahunCuti,
      kuotaAwal,
      cutiBersamaTerpakai,
      cutiSudahDiambil,
      cutiDiambilSekarang,
      potonganSaldoTahunan: isTahunan && !["ditolak", "dibatalkan"].includes(cuti.status) ? cutiDiambilSekarang : 0,
      sisaCuti,
    },
  };
}
