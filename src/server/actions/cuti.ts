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
  like,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { getTodayIsoInJakarta } from "@/lib/utils";
import { validOperationalDate } from "@/lib/date-input-id";
import { revalidatePath } from "next/cache";
import { employeeExists, activeEmployeeIdentity } from "@/server/lib/employee-identity";
import { db, type DBTransaction } from "@/server/db";
import {
  CUTI_ATTACHMENT_MAX_BYTES,
  CUTI_ATTACHMENT_MIME_TYPES,
  canApproveCuti,
  canViewAllCuti,
  cutiAttachmentFolder,
  cutiCcForUser,
  cutiVisibleTo,
  isOwnCutiAttachmentUrl,
  pendingCutiForApprover,
} from "@/server/lib/cuti-access";
import { lockAttendanceDayPairs } from "@/server/lib/attendance-lock";
import { getEffectiveLeaveWorkDates } from "@/server/lib/leave-workdates";
import { userHasExplicitCapability } from "@/server/lib/user-capabilities";
import { HybridStorageProvider } from "@/lib/storage/providers/hybrid";
import {
  absenceReports,
  absensiKaryawan,
  attendanceCorrectionEffective,
  cutiApprovalSteps,
  cutiBersama,
  divisi,
  nationalHolidays,
  pengajuanCuti,
  saldoCutiKompensasi,
  saldoCutiTahunan,
  users,
} from "@/server/db/schema";
import {
  getEligibleApproverUsers,
  resolveCutiApprovalRule,
} from "@/server/lib/cuti-approvers";
import {
  getCurrentUserAccess,
  requirePermission,
  requireSession,
} from "@/server/actions/auth";
import {
  getSaldoCuti,
  type SaldoCutiResponse,
} from "@/server/actions/saldoCuti";
import {
  getKonfigurasiCutiInternal,
  kembalikanSaldoCuti,
  kurangiSaldoCuti,
  validasiSaldoCuti,
  SaldoCutiTidakCukup,
} from "@/server/lib/saldo-cuti";
import {
  buildNotificationEventKey,
  emitNotification,
  revalidateNotificationPaths,
} from "@/server/lib/notifications";
import { writeAuditLog } from "@/server/lib/audit";
import { revalidateDashboardTag } from "@/server/lib/dashboard-revalidate";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import {
  enumerateDates,
  calculateWorkingDays,
  formatIsoDateShortId,
  JENIS_CUTI_LABEL,
} from "@/lib/cuti-utils";
import {
  cancelCutiSchema,
  createCutiSchema,
  processCutiApprovalSchema,
} from "@/lib/validators/cuti.schema";
import { getStorageProvider } from "@/lib/storage";
import { validateMagicBytes } from "@/lib/storage/utils";
import { enforceUploadRateLimit } from "@/lib/rate-limit/upload-guard";

// ─── TYPES ────────────────────────────────────────────────────────────────────

export type CutiUserOption = {
  id: string;
  namaLengkap: string;
  jabatan: string | null;
  divisiNama: string | null;
};

export type CutiApprovalStepInfo = {
  id: number;
  stepOrder: number;
  stepLabel: string;
  approverId: string;
  approverNama: string;
  approverJabatan: string | null;
  status: "menunggu" | "disetujui" | "ditolak" | "dibatalkan";
  catatan: string | null;
  actedAt: Date | null;
};

export type CutiRow = {
  id: string;
  userId: string;
  namaUser: string | null;
  jabatanUser: string | null;
  divisiNama: string | null;
  jenisCuti: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  jumlahHari: number;
  alasan: string | null;
  status: "draft" | "diajukan" | "disetujui" | "ditolak" | "dibatalkan";
  approvalCode: string | null;
  approvedBy: string | null;
  namaApproverFinal: string | null;
  approvedAt: Date | null;
  rejectedReason: string | null;
  lampiranUrl: string | null;
  lampiranNama: string | null;
  delegasiUserId: string | null;
  namaDelegasi: string | null;
  delegasiCatatan: string | null;
  currentStep: number;
  totalSteps: number;
  cancelledBy: string | null;
  namaCancelledBy: string | null;
  cancelledAt: Date | null;
  cancelledReason: string | null;
  createdAt: Date | null;
  steps: CutiApprovalStepInfo[];
  canApproveNow: boolean;
  canCancel: boolean;
  sisaSaldoTahunanPemohon: number | null;
  sisaSaldoKompensasiPemohon: number | null;
};

export type CutiFormOptions = {
  konfigurasi: {
    tahun: number;
    jumlahTahapApproval: number;
    labelTahap1: string;
    labelTahap2: string;
    lockedApproverStep2: CutiUserOption | null;
    isSelfLockedApprover2: boolean;
  };
  approvers: CutiUserOption[];
  colleagues: CutiUserOption[];
  cutiBersamaDates: string[];
  saldo: SaldoCutiResponse;
};

export type CutiSummaryCounts = {
  pendingMyApprovalCount: number;
  myPendingCount: number;
  totalPendingAll: number;
  canApprove: boolean;
  canViewAll: boolean;
  canCreate: boolean;
};

// ─── INTERNAL HELPERS ─────────────────────────────────────────────────────────

async function emitCutiNotificationInTx(
  params: {
    userId: string;
    type: "cuti_approval" | "cuti_status";
    title: string;
    message: string;
    cutiId: string;
    eventKey: string;
  },
  tx: DBTransaction,
) {
  await emitNotification(
    {
      userId: params.userId,
      type: params.type,
      title: params.title,
      message: params.message,
      entitasType: "pengajuan_cuti",
      entitasId: params.cutiId,
      eventKey: params.eventKey,
    },
    tx,
  );
}

async function generateApprovalCode(tx: DBTransaction, tahun: number): Promise<string> {
  // Kode persetujuan dinomori lintas pemohon dalam tahun yang sama.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('arka-cuti-approval'), ${tahun})`);
  const prefix = `APR-${tahun}-`;
  const [row] = await tx
    .select({ last: sql<string | null>`max(substring(${pengajuanCuti.approvalCode} from 10)::bigint)::text` })
    .from(pengajuanCuti)
    .where(sql`${pengajuanCuti.approvalCode} ~ ${"^" + prefix + "[0-9]+$"}`);
  const seq = Number(row?.last ?? 0) + 1;
  return `${prefix}${String(seq).padStart(5, "0")}`;
}

async function lockCutiRequester(tx: DBTransaction, userId: string) {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("no key update");
}

async function getHolidayDatesForYears(years: number[], executor: DBTransaction | typeof db = db): Promise<string[]> {
  const uniqueYears = Array.from(new Set(years));
  if (uniqueYears.length === 0) return [];
  const [cbRows, natRows] = await Promise.all([
    executor
      .select({ tanggal: cutiBersama.tanggal })
      .from(cutiBersama)
      .where(inArray(cutiBersama.tahun, uniqueYears)),
    executor
      .select({ date: nationalHolidays.date })
      .from(nationalHolidays)
      .where(inArray(nationalHolidays.year, uniqueYears)),
  ]);
  return Array.from(
    new Set([
      ...cbRows.map((r) => r.tanggal),
      ...natRows.map((r) => r.date),
    ]),
  );
}

/**
 * Sinkronkan tanggal cuti yang sudah disetujui ke tabel absensi_karyawan.
 * Hanya mengisi hari kerja (Senin-Jumat, di luar cuti bersama) dan tidak menimpa
 * record absensi yang sudah memiliki jamMasuk.
 */
async function syncApprovedCutiToAbsensi(tx: DBTransaction, params: {
  cutiId: string;
  userId: string;
  jenisCuti: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  approvalCode: string;
  effectiveWorkDates?: string[] | null;
}) {
  const startYear = Number(params.tanggalMulai.slice(0, 4));
  const endYear = Number(params.tanggalSelesai.slice(0, 4));
  const holidays = await getHolidayDatesForYears([startYear, endYear], tx);
  const workDates = params.effectiveWorkDates ?? calculateWorkingDays(params.tanggalMulai, params.tanggalSelesai, holidays).workingDateList;

  if (workDates.length === 0) return;

  const absensiStatus: "cuti" | "sakit" =
    params.jenisCuti === "sakit" ? "sakit" : "cuti";
  const jenisLabel = JENIS_CUTI_LABEL[params.jenisCuti] ?? params.jenisCuti;
  const catatan = `${jenisLabel} disetujui (${params.approvalCode}) [cuti:${params.cutiId}]`;

  await tx.insert(absensiKaryawan).values(
    workDates.map((tanggal) => ({
      id: crypto.randomUUID(),
      userId: params.userId,
      tanggal,
      status: absensiStatus,
      sumber: "arka" as const,
      modeKerja: "wfo" as const,
      keterlambatanMenit: 0,
      catatan,
    })),
  ).onConflictDoUpdate({
    target: [absensiKaryawan.userId, absensiKaryawan.tanggal, absensiKaryawan.sumber],
    targetWhere: sql`user_id IS NOT NULL`,
    set: { status: absensiStatus, catatan, updatedAt: new Date() },
    setWhere: and(isNull(absensiKaryawan.jamMasuk), isNull(absensiKaryawan.jamPulang)),
  });
}

async function removeSyncedCutiAbsensi(tx: DBTransaction, userId: string, cutiId: string) {
  await tx
    .delete(absensiKaryawan)
    .where(
      and(
        eq(absensiKaryawan.userId, userId),
        eq(absensiKaryawan.sumber, "arka"),
        isNull(absensiKaryawan.jamMasuk),
        isNull(absensiKaryawan.jamPulang),
        like(absensiKaryawan.catatan, `%[cuti:${cutiId}]%`),
      ),
    );
}

// ─── FORM OPTIONS ─────────────────────────────────────────────────────────────

export async function getCutiFormOptions(tahunInput?: number): Promise<CutiFormOptions> {
  const session = await requirePermission("cuti", "view");
  await requirePermission("cuti", "create");
  if (!await employeeExists(session.user.id, true) || !await userHasExplicitCapability(session.user.id,"cuti:create")) throw new Error("Tidak memiliki hak cuti.");
  const tahun = tahunInput ?? Number(getTodayIsoInJakarta(new Date()).slice(0,4));
  if (!Number.isInteger(tahun) || tahun<1900 || tahun>9999) throw new Error("Tahun tidak valid.");

  const [config, approvers, colleagueRows, cutiBersamaDates, saldo] =
    await Promise.all([
      getKonfigurasiCutiInternal(tahun),
      getEligibleApproverUsers(session.user.id),
      db
        .select({
          id: users.id,
          namaLengkap: users.namaLengkap,
          jabatan: users.jabatan,
          divisiNama: divisi.nama,
        })
        .from(users)
        .leftJoin(divisi, eq(users.divisiId, divisi.id))
        .where(eq(users.isActive, true))
        .orderBy(asc(users.namaLengkap)),
      getHolidayDatesForYears([tahun, tahun + 1]),
      getSaldoCuti(session.user.id, tahun).catch(() => ({
        tahunan: null,
        kompensasi: null,
      })),
    ]);

  const colleagues: CutiUserOption[] = colleagueRows
    .filter((u) => u.id !== session.user.id)
    .map((u) => ({
      id: u.id,
      namaLengkap: u.namaLengkap,
      jabatan: u.jabatan,
      divisiNama: u.divisiNama,
    }));

  const rule = resolveCutiApprovalRule({
    requesterId: session.user.id,
    jumlahTahapApproval: config.jumlahTahapApproval,
    labelTahap1: config.labelTahap1,
    labelTahap2: config.labelTahap2,
    defaultApproverTahap2Id: config.defaultApproverTahap2Id,
    eligibleApprovers: approvers,
  });

  return {
    konfigurasi: {
      tahun,
      jumlahTahapApproval: rule.effectiveTotalSteps,
      labelTahap1: rule.effectiveLabelTahap1,
      labelTahap2: rule.labelTahap2,
      lockedApproverStep2: rule.lockedApproverStep2,
      isSelfLockedApprover2: rule.isSelfLockedApprover2,
    },
    approvers,
    colleagues,
    cutiBersamaDates,
    saldo,
  };
}

// ─── UPLOAD LAMPIRAN CUTI ─────────────────────────────────────────────────────

export async function uploadLampiranCuti(formData: FormData) {
  const session = await requirePermission("cuti", "create");
  if (!await employeeExists(session.user.id, true) || !await userHasExplicitCapability(session.user.id,"cuti:create")) return {ok:false as const,error:"Tidak memiliki hak cuti."};

  try {
    enforceUploadRateLimit(session.user.id);
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Terlalu banyak upload.",
    };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false as const, error: "File lampiran tidak ditemukan." };
  }

  if (file.size > CUTI_ATTACHMENT_MAX_BYTES) {
    return {
      ok: false as const,
      error: "Ukuran file lampiran maksimal 5 MB.",
    };
  }

  const mime = (file.type || "").toLowerCase();
  if (!CUTI_ATTACHMENT_MIME_TYPES.has(mime)) {
    return {
      ok: false as const,
      error: "Format lampiran harus PDF, JPG, PNG, atau WebP.",
    };
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    if (!validateMagicBytes(buffer, mime)) {
      return { ok: false as const, error: "Isi file lampiran tidak sesuai format." };
    }
    const storage = getStorageProvider();
    const folder = cutiAttachmentFolder(session.user.id);
    if (storage.kind === "cloudinary" ||
      (storage instanceof HybridStorageProvider && storage.resolveUploadTarget({ folder }) === "cloudinary")) {
      return { ok: false as const, error: "Penyimpanan privat lampiran cuti belum dikonfigurasi." };
    }
    const uploaded = await storage.upload({
      body: buffer,
      fileName: file.name,
      contentType: mime,
      folder,
    });

    return {
      ok: true as const,
      data: {
        url: `/api/files/${uploaded.key}`,
        fileName: file.name,
      },
    };
  } catch (err) {
    console.error("[cuti/uploadLampiranCuti]", err);
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal mengunggah lampiran.",
    };
  }
}

// ─── CREATE PENGAJUAN CUTI ────────────────────────────────────────────────────

export async function previewEffectiveCutiDates(start: string,end: string) {
  const session=await requireSession();
  if (!await employeeExists(session.user.id, true) || !await userHasExplicitCapability(session.user.id,"cuti:create")) return {ok:false as const,error:"Tidak memiliki hak cuti."};
  if (!validOperationalDate(start)||!validOperationalDate(end)||end<start||start.slice(0,4)!==end.slice(0,4)) return {ok:false as const,error:"Rentang tanggal tidak valid atau berbeda tahun saldo."};
  try {return {ok:true as const,dates:await getEffectiveLeaveWorkDates(session.user.id,start,end)};}
  catch (err) {const message=err instanceof Error?err.message:"";const allowed=["Jadwal kerja belum lengkap. Hubungi pengelola absensi.","Rentang bertumpang tindih dengan kehadiran atau izin yang sudah tercatat.","Rentang tanggal tidak valid atau melebihi 366 hari."];return {ok:false as const,error:allowed.includes(message)?message:"Jadwal belum dapat diverifikasi. Hubungi pengelola absensi."};}
}
export async function createPengajuanCuti(input: unknown) {
  const session = await requirePermission("cuti", "create");
  if (!await employeeExists(session.user.id, true) || !await userHasExplicitCapability(session.user.id,"cuti:create")) return {ok:false as const,error:"Tidak memiliki hak cuti."};

  const parsed = createCutiSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data pengajuan cuti tidak valid.",
    };
  }

  const data = parsed.data;
  if (data.lampiranUrl && !isOwnCutiAttachmentUrl(data.lampiranUrl, session.user.id)) {
    return { ok: false as const, error: "Lampiran cuti tidak valid." };
  }
  const startYear = Number(data.tanggalMulai.slice(0, 4));
  const endYear = Number(data.tanggalSelesai.slice(0, 4));

  // Ambil konfigurasi & hitung hari kerja (Senin-Jumat, kecualikan cuti bersama)
  if (startYear !== endYear) return {ok:false as const,error:"Ajukan cuti terpisah untuk setiap tahun saldo."};
  const [config, eligibleApprovers, [requester]] = await Promise.all([
    getKonfigurasiCutiInternal(startYear),
    getEligibleApproverUsers(session.user.id),
    db
      .select({ id: users.id, namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, session.user.id))
      .limit(1),
  ]);

  if (!requester) {
    return { ok: false as const, error: "Data akun pemohon tidak ditemukan." };
  }

  let workDates: string[];
  try { workDates = await getEffectiveLeaveWorkDates(session.user.id,data.tanggalMulai,data.tanggalSelesai); }
  catch(e) { return {ok:false as const,error:e instanceof Error ? e.message : "Jadwal tidak tersedia."}; }
  const calc = {workingDays:workDates.length,workingDateList:workDates};
  if (calc.workingDays < 1) {
    return {
      ok: false as const,
      error:
        "Rentang tanggal yang dipilih tidak memiliki hari kerja (hanya akhir pekan, hari libur nasional, atau cuti bersama).",
    };
  }

  // Validasi approver tahap 1 & 2 sesuai konfigurasi (+ kunci tahap 2 & Opsi A self-requester)
  const rule = resolveCutiApprovalRule({
    requesterId: session.user.id,
    jumlahTahapApproval: config.jumlahTahapApproval,
    labelTahap1: config.labelTahap1,
    labelTahap2: config.labelTahap2,
    defaultApproverTahap2Id: config.defaultApproverTahap2Id,
    eligibleApprovers,
  });
  const totalSteps = rule.effectiveTotalSteps;
  const eligibleMap = new Map(eligibleApprovers.map((a) => [a.id, a]));

  if (data.approverStep1Id === session.user.id) {
    return {
      ok: false as const,
      error: "Anda tidak dapat memilih diri sendiri sebagai approver.",
    };
  }

  const approver1 = eligibleMap.get(data.approverStep1Id);
  if (!approver1) {
    return {
      ok: false as const,
      error: "Approver tahap 1 yang dipilih tidak valid atau tidak memiliki izin approval.",
    };
  }

  let approver2: CutiUserOption | null = null;
  if (totalSteps === 2) {
    if (rule.lockedApproverStep2) {
      if (approver1.id === rule.lockedApproverStep2.id) {
        return {
          ok: false as const,
          error:
            "Approver tahap 1 tidak boleh sama dengan approver tahap 2 yang sudah ditetapkan.",
        };
      }
      approver2 = rule.lockedApproverStep2;
    } else {
      if (!data.approverStep2Id) {
        return {
          ok: false as const,
          error: `Approver tahap 2 (${rule.labelTahap2}) wajib dipilih.`,
        };
      }
      if (data.approverStep2Id === session.user.id) {
        return {
          ok: false as const,
          error: "Anda tidak dapat memilih diri sendiri sebagai approver tahap 2.",
        };
      }
      if (data.approverStep2Id === data.approverStep1Id) {
        return {
          ok: false as const,
          error: "Approver tahap 1 dan tahap 2 harus orang yang berbeda.",
        };
      }
      approver2 = eligibleMap.get(data.approverStep2Id) ?? null;
      if (!approver2) {
        return {
          ok: false as const,
          error: "Approver tahap 2 yang dipilih tidak valid atau tidak memiliki izin approval.",
        };
      }
    }
  }

  // Validasi delegasi / PIC pengganti jika diisi
  const delegasiUserId = data.delegasiUserId?.trim() || null;
  if (delegasiUserId) {
    if (delegasiUserId === session.user.id) {
      return {
        ok: false as const,
        error: "PIC pengganti tidak boleh diri sendiri.",
      };
    }
    const [delegasiRow] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, delegasiUserId), activeEmployeeIdentity()))
      .limit(1);
    if (!delegasiRow) {
      return { ok: false as const, error: "PIC pengganti tidak ditemukan atau nonaktif." };
    }
  }

  const ccUserIds = Array.from(
    new Set((data.ccUserIds ?? []).filter((id) => id && id !== session.user.id)),
  );

  const cutiId = crypto.randomUUID();
  const saved = await db.transaction(async (tx) => {
    await lockCutiRequester(tx, session.user.id);
    if (!await employeeExists(session.user.id, true, tx) || !await userHasExplicitCapability(session.user.id,"cuti:create",tx)) return {ok:false as const,error:"Tidak memiliki hak cuti."};
    await lockAttendanceDayPairs(tx,enumerateDates(data.tanggalMulai,data.tanggalSelesai).map(workDate=>({userId:session.user.id,workDate})));
    const [absence] = await tx.select({id:absenceReports.id}).from(absenceReports).where(and(
      eq(absenceReports.userId,session.user.id),
      inArray(absenceReports.status,["pending","approved"]),
      lte(absenceReports.startDate,data.tanggalSelesai),
      gte(absenceReports.endDate,data.tanggalMulai),
    )).limit(1);
    if (absence) return {ok:false as const,error:"Tanggal bertumpang tindih dengan laporan sakit/izin."};
    const currentDates = await getEffectiveLeaveWorkDates(session.user.id,data.tanggalMulai,data.tanggalSelesai,tx);
    if (JSON.stringify(currentDates)!==JSON.stringify(workDates)) return {ok:false as const,error:"Jadwal berubah. Perbarui formulir."};
    // Validasi bentrok tanggal (overlap) dengan pengajuan cuti aktif milik user
    const overlapping = await tx
      .select({
        id: pengajuanCuti.id,
        tanggalMulai: pengajuanCuti.tanggalMulai,
        tanggalSelesai: pengajuanCuti.tanggalSelesai,
        status: pengajuanCuti.status,
      })
      .from(pengajuanCuti)
      .where(
        and(
          eq(pengajuanCuti.userId, session.user.id),
          inArray(pengajuanCuti.status, ["diajukan", "disetujui"]),
          lte(pengajuanCuti.tanggalMulai, data.tanggalSelesai),
          gte(pengajuanCuti.tanggalSelesai, data.tanggalMulai),
        ),
      )
      .limit(1);

    if (overlapping.length > 0) {
      const ov = overlapping[0]!;
      return {
        ok: false as const,
        error: `Tanggal cuti bentrok dengan pengajuan Anda pada ${formatIsoDateShortId(ov.tanggalMulai)} – ${formatIsoDateShortId(ov.tanggalSelesai)}.`,
      };
    }

    // Validasi saldo cuti jika jenis = tahunan atau kompensasi
    if (data.jenisCuti === "tahunan" || data.jenisCuti === "kompensasi") {
      const validasi = await validasiSaldoCuti(
        session.user.id,
        data.jenisCuti,
        calc.workingDays,
        startYear,
        tx,
      );
      if (!validasi.valid) {
        return { ok: false as const, error: validasi.error ?? "Saldo cuti tidak mencukupi." };
      }
    }

    await tx.insert(pengajuanCuti).values({
      id: cutiId,
      userId: session.user.id,
      jenisCuti: data.jenisCuti,
      tanggalMulai: data.tanggalMulai,
      tanggalSelesai: data.tanggalSelesai,
      jumlahHari: calc.workingDays,
      effectiveWorkDates:workDates,
      alasan: data.alasan,
      status: "diajukan",
      lampiranUrl: data.lampiranUrl || null,
      lampiranNama: data.lampiranNama || null,
      delegasiUserId,
      delegasiCatatan: delegasiUserId ? data.delegasiCatatan || null : null,
      ccUserIds,
      currentStep: 1,
      totalSteps,
    });

    const stepValues = [
      {
        pengajuanCutiId: cutiId,
        stepOrder: 1,
        stepLabel: rule.effectiveLabelTahap1,
        approverId: approver1.id,
        status: "menunggu" as const,
      },
      ...(totalSteps === 2 && approver2
        ? [
            {
              pengajuanCutiId: cutiId,
              stepOrder: 2,
              stepLabel: rule.labelTahap2,
              approverId: approver2.id,
              status: "menunggu" as const,
            },
          ]
        : []),
    ];

    await tx.insert(cutiApprovalSteps).values(stepValues);
    await writeAuditLog({
      userId: session.user.id,
      aksi: "CUTI_DIAJUKAN",
      entitasType: "pengajuan_cuti",
      entitasId: cutiId,
      detail: {
        jenisCuti: data.jenisCuti,
        tanggalMulai: data.tanggalMulai,
        tanggalSelesai: data.tanggalSelesai,
        jumlahHari: calc.workingDays,
        totalSteps,
        approverStep1Id: approver1.id,
        approverStep2Id: approver2?.id ?? null,
        delegasiUserId,
      },
    }, tx);

    const jenisLabel = JENIS_CUTI_LABEL[data.jenisCuti] ?? data.jenisCuti;
    const rentangLabel =
      data.tanggalMulai === data.tanggalSelesai
        ? formatIsoDateShortId(data.tanggalMulai)
        : `${formatIsoDateShortId(data.tanggalMulai)} – ${formatIsoDateShortId(data.tanggalSelesai)}`;

    // Notifikasi ke Approver Tahap 1 dalam transaksi yang sama
    await emitCutiNotificationInTx(
      {
        userId: approver1.id,
        type: "cuti_approval",
        title: "Pengajuan Cuti Menunggu Persetujuan",
        message: `**${requester.namaLengkap}** mengajukan **${jenisLabel}** (${calc.workingDays} hari kerja, ${rentangLabel}) dan menunggu persetujuan Anda (${rule.effectiveLabelTahap1}).`,
        cutiId,
        eventKey: buildNotificationEventKey("cuti", cutiId, "step-1", "created-approver"),
      },
      tx,
    );

    if (delegasiUserId) {
      await emitCutiNotificationInTx(
        {
          userId: delegasiUserId,
          type: "cuti_status",
          title: "Penunjukan PIC Pengganti Cuti",
          message: `**${requester.namaLengkap}** menunjuk Anda sebagai PIC pengganti selama cuti (${rentangLabel}).`,
          cutiId,
          eventKey: buildNotificationEventKey("cuti", cutiId, "step-0", "created-delegasi"),
        },
        tx,
      );
    }

    const ccTargets = ccUserIds.filter(
      (uid) => uid !== approver1.id && uid !== approver2?.id && uid !== delegasiUserId,
    );
    for (const ccUid of ccTargets) {
      await emitCutiNotificationInTx(
        {
          userId: ccUid,
          type: "cuti_status",
          title: "CC: Pengajuan Cuti Rekan Kerja",
          message: `**${requester.namaLengkap}** mengajukan **${jenisLabel}** (${calc.workingDays} hari kerja, ${rentangLabel}). Anda di-CC sebagai informasi.`,
          cutiId,
          eventKey: buildNotificationEventKey("cuti", cutiId, "step-0", "created-cc"),
        },
        tx,
      );
    }

    return { ok: true as const };
  });
  if (!saved.ok) return saved;

  revalidateDashboardTag(DASHBOARD_TAGS.kepegawaian);
  revalidateDashboardTag(DASHBOARD_TAGS.agenda);
  revalidatePath("/cuti");
  revalidateNotificationPaths();

  return {
    ok: true as const,
    data: { id: cutiId, jumlahHari: calc.workingDays },
  };
}

// ─── LIST & SUMMARY COUNTS ────────────────────────────────────────────────────

export async function getCutiSummaryCounts(): Promise<CutiSummaryCounts> {
  const session = await requirePermission("cuti", "view");
  const access = await getCurrentUserAccess();

  const canApprove = canApproveCuti(access);
  const canViewAll = canViewAllCuti(access);
  const canCreate = await employeeExists(session.user.id, true) && await userHasExplicitCapability(session.user.id, "cuti:create");

  const [myPendingRow, totalPendingRow, steppedPendingRows, legacyPendingRows] =
    await Promise.all([
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(pengajuanCuti)
        .where(
          and(
            eq(pengajuanCuti.userId, session.user.id),
            eq(pengajuanCuti.status, "diajukan"),
          ),
        ),
      canViewAll
        ? db
            .select({ total: sql<number>`count(*)::int` })
            .from(pengajuanCuti)
            .where(eq(pengajuanCuti.status, "diajukan"))
        : Promise.resolve([{ total: 0 }]),
      // Pending yang secara eksplisit menunggu giliran user ini
      db
        .select({ id: pengajuanCuti.id })
        .from(cutiApprovalSteps)
        .innerJoin(
          pengajuanCuti,
          eq(cutiApprovalSteps.pengajuanCutiId, pengajuanCuti.id),
        )
        .where(
          and(
            eq(pengajuanCuti.status, "diajukan"),
            eq(cutiApprovalSteps.approverId, session.user.id),
            eq(cutiApprovalSteps.status, "menunggu"),
            sql`${cutiApprovalSteps.stepOrder} = ${pengajuanCuti.currentStep}`,
            sql`${pengajuanCuti.userId} <> ${session.user.id}`,
          ),
        ),
      // Legacy rows (sebelum revamp, belum punya cuti_approval_steps)
      canApprove
        ? db
            .select({ id: pengajuanCuti.id })
            .from(pengajuanCuti)
            .where(
              and(
                eq(pengajuanCuti.status, "diajukan"),
                sql`${pengajuanCuti.userId} <> ${session.user.id}`,
                sql`NOT EXISTS (SELECT 1 FROM cuti_approval_steps cas WHERE cas.pengajuan_cuti_id = ${pengajuanCuti.id})`,
              ),
            )
        : Promise.resolve([]),
    ]);

  const uniquePendingIds = new Set([
    ...steppedPendingRows.map((r) => r.id),
    ...legacyPendingRows.map((r) => r.id),
  ]);

  return {
    pendingMyApprovalCount: uniquePendingIds.size,
    myPendingCount: myPendingRow[0]?.total ?? 0,
    totalPendingAll: totalPendingRow[0]?.total ?? 0,
    canApprove: canApprove || uniquePendingIds.size > 0,
    canViewAll,
    canCreate,
  };
}

export async function listPengajuanCuti(opts?: {
  scope?: "mine" | "pending_my_approval" | "all" | "cc" | "visible";
  id?: string;
  userId?: string;
  status?: string;
  jenisCuti?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}) {
  const session = await requirePermission("cuti", "view");
  const access = await getCurrentUserAccess();

  const canApprove = canApproveCuti(access);
  const canViewAll = canViewAllCuti(access);
  const canManageCancel = Boolean(
    canApprove || access?.capabilities.includes("saldo_cuti:manage"),
  );

  const page = Math.max(1, opts?.page ?? 1);
  const pageSize = opts?.pageSize ?? 20;
  const offset = (page - 1) * pageSize;

  const requestedScope = opts?.scope ?? (canViewAll ? "all" : "mine");
  // Never let an unrecognised client scope fall through to unrestricted rows.
  const effectiveScope =
    requestedScope === "cc" || requestedScope === "pending_my_approval" ||
    (requestedScope === "all" && canViewAll) ||
    (requestedScope === "visible" && typeof opts?.id === "string" && opts.id.length > 0)
      ? requestedScope : "mine";

  const conditions = [];

  if (effectiveScope === "mine") {
    conditions.push(eq(pengajuanCuti.userId, session.user.id));
  } else if (effectiveScope === "pending_my_approval") {
    conditions.push(pendingCutiForApprover(session.user.id, canApprove));
  } else if (effectiveScope === "cc") {
    conditions.push(cutiCcForUser(session.user.id));
  } else if (effectiveScope === "visible") {
    const visibility = cutiVisibleTo(session.user.id, access);
    if (visibility) conditions.push(visibility);
  } else if (opts?.userId) {
    conditions.push(eq(pengajuanCuti.userId, opts.userId));
  }
  if (opts?.id) conditions.push(eq(pengajuanCuti.id, opts.id));

  if (opts?.status && opts.status !== "all" && effectiveScope !== "pending_my_approval") {
    conditions.push(
      eq(
        pengajuanCuti.status,
        opts.status as "draft" | "diajukan" | "disetujui" | "ditolak" | "dibatalkan",
      ),
    );
  }

  if (opts?.jenisCuti && opts.jenisCuti !== "all") {
    conditions.push(
      eq(
        pengajuanCuti.jenisCuti,
        opts.jenisCuti as
          | "tahunan"
          | "kompensasi"
          | "sakit"
          | "melahirkan"
          | "menikah"
          | "kematian"
          | "lainnya",
      ),
    );
  }

  if (opts?.search?.trim()) {
    const q = `%${opts.search.trim().toLowerCase()}%`;
    conditions.push(
      or(
        sql`LOWER(${users.namaLengkap}) LIKE ${q}`,
        ...(effectiveScope === "cc" ? [] : [sql`LOWER(COALESCE(${pengajuanCuti.alasan}, '')) LIKE ${q}`]),
        sql`LOWER(COALESCE(${pengajuanCuti.approvalCode}, '')) LIKE ${q}`,
      )!,
    );
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [totalRow, rawRows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(pengajuanCuti)
      .leftJoin(users, eq(pengajuanCuti.userId, users.id))
      .where(where),
    db
      .select({
        id: pengajuanCuti.id,
        userId: pengajuanCuti.userId,
        namaUser: users.namaLengkap,
        jabatanUser: users.jabatan,
        divisiNama: divisi.nama,
        jenisCuti: pengajuanCuti.jenisCuti,
        tanggalMulai: pengajuanCuti.tanggalMulai,
        tanggalSelesai: pengajuanCuti.tanggalSelesai,
        jumlahHari: pengajuanCuti.jumlahHari,
        alasan: pengajuanCuti.alasan,
        status: pengajuanCuti.status,
        approvalCode: pengajuanCuti.approvalCode,
        approvedBy: pengajuanCuti.approvedBy,
        approvedAt: pengajuanCuti.approvedAt,
        rejectedReason: pengajuanCuti.rejectedReason,
        lampiranUrl: pengajuanCuti.lampiranUrl,
        lampiranNama: pengajuanCuti.lampiranNama,
        delegasiUserId: pengajuanCuti.delegasiUserId,
        delegasiCatatan: pengajuanCuti.delegasiCatatan,
        currentStep: pengajuanCuti.currentStep,
        totalSteps: pengajuanCuti.totalSteps,
        cancelledBy: pengajuanCuti.cancelledBy,
        cancelledAt: pengajuanCuti.cancelledAt,
        cancelledReason: pengajuanCuti.cancelledReason,
        createdAt: pengajuanCuti.createdAt,
      })
      .from(pengajuanCuti)
      .leftJoin(users, eq(pengajuanCuti.userId, users.id))
      .leftJoin(divisi, eq(users.divisiId, divisi.id))
      .where(where)
      .orderBy(desc(pengajuanCuti.createdAt))
      .limit(pageSize)
      .offset(offset),
  ]);

  if (rawRows.length === 0) {
    return {
      rows: [] as CutiRow[],
      total: totalRow[0]?.total ?? 0,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil((totalRow[0]?.total ?? 0) / pageSize)),
    };
  }

  const cutiIds = rawRows.map((r) => r.id);
  const extraUserIds = Array.from(
    new Set(
      rawRows
        .flatMap((r) => [r.approvedBy, r.delegasiUserId, r.cancelledBy])
        .filter((v): v is string => Boolean(v)),
    ),
  );
  const pemohonIds = Array.from(new Set(rawRows.map((r) => r.userId)));
  const currentYear = new Date().getFullYear();

  const [stepRows, extraUserRows, saldoTahunanRows, saldoKompRows] = await Promise.all([
    db
      .select({
        id: cutiApprovalSteps.id,
        pengajuanCutiId: cutiApprovalSteps.pengajuanCutiId,
        stepOrder: cutiApprovalSteps.stepOrder,
        stepLabel: cutiApprovalSteps.stepLabel,
        approverId: cutiApprovalSteps.approverId,
        approverNama: users.namaLengkap,
        approverJabatan: users.jabatan,
        status: cutiApprovalSteps.status,
        catatan: cutiApprovalSteps.catatan,
        actedAt: cutiApprovalSteps.actedAt,
      })
      .from(cutiApprovalSteps)
      .leftJoin(users, eq(cutiApprovalSteps.approverId, users.id))
      .where(inArray(cutiApprovalSteps.pengajuanCutiId, cutiIds))
      .orderBy(asc(cutiApprovalSteps.stepOrder)),
    extraUserIds.length > 0
      ? db
          .select({ id: users.id, namaLengkap: users.namaLengkap })
          .from(users)
          .where(inArray(users.id, extraUserIds))
      : Promise.resolve([]),
    db
      .select({
        userId: saldoCutiTahunan.userId,
        sisaCuti: saldoCutiTahunan.sisaCuti,
      })
      .from(saldoCutiTahunan)
      .where(
        and(
          inArray(saldoCutiTahunan.userId, pemohonIds),
          eq(saldoCutiTahunan.tahun, currentYear),
        ),
      ),
    db
      .select({
        userId: saldoCutiKompensasi.userId,
        sisa: saldoCutiKompensasi.sisa,
      })
      .from(saldoCutiKompensasi)
      .where(
        and(
          inArray(saldoCutiKompensasi.userId, pemohonIds),
          eq(saldoCutiKompensasi.tahun, currentYear),
        ),
      ),
  ]);

  const userNameMap = new Map(extraUserRows.map((u) => [u.id, u.namaLengkap]));
  const saldoTahunanMap = new Map(saldoTahunanRows.map((s) => [s.userId, s.sisaCuti]));
  const saldoKompMap = new Map(saldoKompRows.map((s) => [s.userId, s.sisa]));

  const stepsByCutiId = new Map<string, CutiApprovalStepInfo[]>();
  for (const s of stepRows) {
    const arr = stepsByCutiId.get(s.pengajuanCutiId) ?? [];
    arr.push({
      id: s.id,
      stepOrder: s.stepOrder,
      stepLabel: s.stepLabel,
      approverId: s.approverId,
      approverNama: s.approverNama ?? "Approver",
      approverJabatan: s.approverJabatan,
      status: s.status,
      catatan: s.catatan,
      actedAt: s.actedAt,
    });
    stepsByCutiId.set(s.pengajuanCutiId, arr);
  }

  const rows: CutiRow[] = rawRows.map((r) => {
    const steps = stepsByCutiId.get(r.id) ?? [];
    const activeStep = steps.find(
      (s) => s.stepOrder === r.currentStep && s.status === "menunggu",
    );

    const isOwn = r.userId === session.user.id;
    const canApproveNow =
      r.status === "diajukan" &&
      !isOwn &&
      (steps.length > 0
        ? activeStep?.approverId === session.user.id
        : canApprove);

    const canCancel =
      (r.status === "diajukan" && (isOwn || canManageCancel)) ||
      (r.status === "disetujui" && canManageCancel);

    const restrictedReader = !canViewAll && !isOwn && !canApproveNow;
    return {
      ...r,
      ...(restrictedReader ? {
        lampiranUrl: null, lampiranNama: null,
        ...(r.jenisCuti === "sakit" ? { alasan: null, rejectedReason: null, cancelledReason: null, delegasiCatatan: null } : {}),
      } : {}),
      namaApproverFinal: r.approvedBy ? (userNameMap.get(r.approvedBy) ?? null) : null,
      namaDelegasi: r.delegasiUserId ? (userNameMap.get(r.delegasiUserId) ?? null) : null,
      namaCancelledBy: r.cancelledBy ? (userNameMap.get(r.cancelledBy) ?? null) : null,
      steps: restrictedReader && r.jenisCuti === "sakit"
        ? steps.map((step) => ({ ...step, catatan: null })) : steps,
      canApproveNow,
      canCancel,
      sisaSaldoTahunanPemohon: restrictedReader ? null : (saldoTahunanMap.get(r.userId) ?? null),
      sisaSaldoKompensasiPemohon: restrictedReader ? null : (saldoKompMap.get(r.userId) ?? null),
    };
  });

  return {
    rows,
    total: totalRow[0]?.total ?? 0,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil((totalRow[0]?.total ?? 0) / pageSize)),
  };
}

// ─── PROCESS APPROVAL (MULTI-STEP) ────────────────────────────────────────────

class CutiApprovalConflict extends Error {}

export async function processCutiApproval(input: unknown) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();

  const parsed = processCutiApprovalSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data persetujuan tidak valid.",
    };
  }

  const { id, action, catatan, expectedStep } = parsed.data;

  try {
    const result = await db.transaction(async (tx) => {
      const notificationsToEmit: Parameters<typeof emitCutiNotificationInTx>[0][] = [];
      const [cuti] = await tx
        .select({
          id: pengajuanCuti.id,
          userId: pengajuanCuti.userId,
          jenisCuti: pengajuanCuti.jenisCuti,
          tanggalMulai: pengajuanCuti.tanggalMulai,
          tanggalSelesai: pengajuanCuti.tanggalSelesai,
          jumlahHari: pengajuanCuti.jumlahHari,
          effectiveWorkDates:pengajuanCuti.effectiveWorkDates,
          status: pengajuanCuti.status,
          currentStep: pengajuanCuti.currentStep,
          totalSteps: pengajuanCuti.totalSteps,
          delegasiUserId: pengajuanCuti.delegasiUserId,
          namaPemohon: users.namaLengkap,
        })
        .from(pengajuanCuti)
        .leftJoin(users, eq(pengajuanCuti.userId, users.id))
        .where(eq(pengajuanCuti.id, id))
        .for("update", { of: pengajuanCuti });

      if (!cuti) {
        return { ok: false as const, error: "Pengajuan cuti tidak ditemukan." };
      }

      if (cuti.status !== "diajukan") {
        return {
          ok: false as const,
          error: "Pengajuan cuti ini sudah tidak dalam status menunggu persetujuan.",
        };
      }

      if (expectedStep !== undefined && cuti.currentStep !== expectedStep) {
        return { ok: false as const, error: "Tahap persetujuan sudah berubah. Muat ulang pengajuan." };
      }

      if (cuti.userId === session.user.id) {
        return {
          ok: false as const,
          error: "Anda tidak dapat memproses persetujuan untuk pengajuan cuti Anda sendiri.",
        };
      }

      const steps = await tx
        .select()
        .from(cutiApprovalSteps)
        .where(eq(cutiApprovalSteps.pengajuanCutiId, id))
        .orderBy(asc(cutiApprovalSteps.stepOrder));

      const canLegacyApprove = Boolean(
        access?.isSuperAdmin || access?.capabilities.includes("cuti:approve"),
      );

      const activeStep = steps.find(
        (s) => s.stepOrder === cuti.currentStep && s.status === "menunggu",
      );

      if (steps.length > 0) {
        if (!activeStep) {
          return {
            ok: false as const,
            error: "Tahap approval aktif tidak ditemukan.",
          };
        }
        if (activeStep.approverId !== session.user.id) {
          return {
            ok: false as const,
            error: "Pengajuan cuti ini saat ini bukan menunggu giliran persetujuan Anda.",
          };
        }
      } else if (!canLegacyApprove) {
        return {
          ok: false as const,
          error: "Anda tidak memiliki izin menyetujui atau menolak cuti.",
        };
      }

      const [actor] = await tx
        .select({ namaLengkap: users.namaLengkap })
        .from(users)
        .where(eq(users.id, session.user.id))
        .limit(1);
      const actorName = actor?.namaLengkap ?? "Approver";

      const now = new Date();
      const jenisLabel = JENIS_CUTI_LABEL[cuti.jenisCuti] ?? cuti.jenisCuti;
      const rentangLabel =
        cuti.tanggalMulai === cuti.tanggalSelesai
          ? formatIsoDateShortId(cuti.tanggalMulai)
          : `${formatIsoDateShortId(cuti.tanggalMulai)} – ${formatIsoDateShortId(cuti.tanggalSelesai)}`;

      // ── TOLAK ──
      if (action === "ditolak") {
        if (activeStep) {
          await tx
            .update(cutiApprovalSteps)
            .set({
              status: "ditolak",
              catatan: catatan ?? null,
              actedAt: now,
            })
            .where(eq(cutiApprovalSteps.id, activeStep.id));

          // Batalkan step berikutnya yang masih menunggu
          await tx
            .update(cutiApprovalSteps)
            .set({ status: "dibatalkan" })
            .where(
              and(
                eq(cutiApprovalSteps.pengajuanCutiId, id),
                eq(cutiApprovalSteps.status, "menunggu"),
              ),
            );
        }

        await tx
          .update(pengajuanCuti)
          .set({
            status: "ditolak",
            approvedBy: session.user.id,
            approvedAt: now,
            rejectedReason: catatan ?? null,
            updatedAt: now,
          })
          .where(eq(pengajuanCuti.id, id));

        notificationsToEmit.push({
          userId: cuti.userId,
          type: "cuti_status",
          title: "Pengajuan Cuti Ditolak",
          message: `Pengajuan **${jenisLabel}** (${rentangLabel}) Anda ditolak oleh **${actorName}**. Alasan: ${catatan}`,
          cutiId: id,
          eventKey: buildNotificationEventKey(
            "cuti",
            id,
            `step-${activeStep?.stepOrder ?? 1}`,
            "rejected-requester",
          ),
        });

        await writeAuditLog({
          userId: session.user.id,
          aksi: "CUTI_REJECTED",
          entitasType: "pengajuan_cuti",
          entitasId: id,
          detail: {
            stepOrder: activeStep?.stepOrder ?? 1,
            rejectedReason: catatan,
          },
        }, tx);

        for (const notif of notificationsToEmit) {
          await emitCutiNotificationInTx(notif, tx);
        }

        return { ok: true as const, final: true };
      }

      // ── SETUJUI ──
      if (activeStep) {
        await tx
          .update(cutiApprovalSteps)
          .set({
            status: "disetujui",
            catatan: catatan || null,
            actedAt: now,
          })
          .where(eq(cutiApprovalSteps.id, activeStep.id));
      }

      const nextStep = steps.find(
        (s) => s.stepOrder === (activeStep?.stepOrder ?? 1) + 1 && s.status === "menunggu",
      );
      if (activeStep && activeStep.stepOrder < cuti.totalSteps && !nextStep) {
        throw new CutiApprovalConflict("Tahap persetujuan berikutnya tidak ditemukan.");
      }

      // Jika masih ada tahap approval berikutnya
      if (nextStep) {
        await tx
          .update(pengajuanCuti)
          .set({
            currentStep: nextStep.stepOrder,
            updatedAt: now,
          })
          .where(eq(pengajuanCuti.id, id));

        const [nextApprover] = await tx
          .select({ namaLengkap: users.namaLengkap })
          .from(users)
          .where(eq(users.id, nextStep.approverId))
          .limit(1);

        notificationsToEmit.push({
          userId: nextStep.approverId,
          type: "cuti_approval",
          title: "Pengajuan Cuti Menunggu Persetujuan Tahap 2",
          message: `**${cuti.namaPemohon ?? "Karyawan"}** mengajukan **${jenisLabel}** (${cuti.jumlahHari} hari kerja, ${rentangLabel}). Tahap 1 telah disetujui **${actorName}**, menunggu persetujuan Anda (${nextStep.stepLabel}).`,
          cutiId: id,
          eventKey: buildNotificationEventKey(
            "cuti",
            id,
            `step-${nextStep.stepOrder}`,
            "pending-approver",
          ),
        });

        notificationsToEmit.push({
          userId: cuti.userId,
          type: "cuti_status",
          title: "Persetujuan Cuti Tahap 1 Disetujui",
          message: `Pengajuan **${jenisLabel}** (${rentangLabel}) Anda telah disetujui tahap 1 oleh **${actorName}** dan diteruskan ke **${nextApprover?.namaLengkap ?? "Approver Tahap 2"}**.`,
          cutiId: id,
          eventKey: buildNotificationEventKey(
            "cuti",
            id,
            `step-${activeStep?.stepOrder ?? 1}`,
            "approved-requester",
          ),
        });

        await writeAuditLog({
          userId: session.user.id,
          aksi: "CUTI_STEP_APPROVED",
          entitasType: "pengajuan_cuti",
          entitasId: id,
          detail: {
            stepOrder: activeStep?.stepOrder ?? 1,
            nextStepOrder: nextStep.stepOrder,
            nextApproverId: nextStep.approverId,
            catatan: catatan || null,
          },
        }, tx);

        for (const notif of notificationsToEmit) {
          await emitCutiNotificationInTx(notif, tx);
        }

        return { ok: true as const, final: false };
      }

      // Final approval!
      const startYear = Number(cuti.tanggalMulai.slice(0, 4));
      await lockCutiRequester(tx, cuti.userId);
      const [overlap] = await tx.select({ id: pengajuanCuti.id }).from(pengajuanCuti).where(and(
        eq(pengajuanCuti.userId, cuti.userId),
        eq(pengajuanCuti.status, "disetujui"),
        lte(pengajuanCuti.tanggalMulai, cuti.tanggalSelesai),
        gte(pengajuanCuti.tanggalSelesai, cuti.tanggalMulai),
      )).limit(1);
      if (overlap) throw new CutiApprovalConflict("Tanggal bertumpang tindih dengan cuti yang sudah disetujui.");

      if (cuti.effectiveWorkDates?.length) {
        await lockAttendanceDayPairs(tx,cuti.effectiveWorkDates.map(workDate=>({userId:cuti.userId,workDate})));
        const [attendanceConflict] = await tx.select({id:absensiKaryawan.id}).from(absensiKaryawan).where(and(
          eq(absensiKaryawan.userId,cuti.userId),inArray(absensiKaryawan.tanggal,cuti.effectiveWorkDates),
          inArray(absensiKaryawan.sumber,["arka","manual"]),or(isNotNull(absensiKaryawan.jamMasuk),isNotNull(absensiKaryawan.jamPulang)),
        )).limit(1);
        const [correctionConflict] = await tx.select({id:attendanceCorrectionEffective.requestId}).from(attendanceCorrectionEffective).where(and(
          eq(attendanceCorrectionEffective.userId,cuti.userId),inArray(attendanceCorrectionEffective.workDate,cuti.effectiveWorkDates),
        )).limit(1);
        if(attendanceConflict||correctionConflict) throw new CutiApprovalConflict("Cuti bertentangan dengan fakta kehadiran. Selesaikan konflik sebelum menyetujui.");
      }
      const approvalCode = await generateApprovalCode(tx, Number(getTodayIsoInJakarta(now).slice(0, 4)));

      await tx
        .update(pengajuanCuti)
        .set({
          status: "disetujui",
          approvalCode,
          approvedBy: session.user.id,
          approvedAt: now,
          rejectedReason: null,
          updatedAt: now,
        })
        .where(eq(pengajuanCuti.id, id));

      if (cuti.jenisCuti === "tahunan" || cuti.jenisCuti === "kompensasi") {
        await kurangiSaldoCuti(tx, cuti.userId, cuti.jenisCuti, cuti.jumlahHari, startYear);
      }

      // Integrasi otomatis ke rekap absensi karyawan
      await syncApprovedCutiToAbsensi(tx, {
        cutiId: id,
        userId: cuti.userId,
        jenisCuti: cuti.jenisCuti,
        tanggalMulai: cuti.tanggalMulai,
        tanggalSelesai: cuti.tanggalSelesai,
        approvalCode,
        effectiveWorkDates:cuti.effectiveWorkDates,
      });

      notificationsToEmit.push({
        userId: cuti.userId,
        type: "cuti_status",
        title: "Pengajuan Cuti Disetujui",
        message: `Pengajuan **${jenisLabel}** (${cuti.jumlahHari} hari kerja, ${rentangLabel}) Anda telah disetujui final oleh **${actorName}** (Kode: **${approvalCode}**).`,
        cutiId: id,
        eventKey: buildNotificationEventKey(
          "cuti",
          id,
          `step-${activeStep?.stepOrder ?? 1}`,
          "final-approved-requester",
        ),
      });

      if (cuti.delegasiUserId) {
        notificationsToEmit.push({
          userId: cuti.delegasiUserId,
          type: "cuti_status",
          title: "Cuti Rekan (PIC Pengganti) Disetujui",
          message: `Cuti **${cuti.namaPemohon ?? "Karyawan"}** pada **${rentangLabel}** telah disetujui. Anda tercatat sebagai PIC pengganti selama periode tersebut.`,
          cutiId: id,
          eventKey: buildNotificationEventKey(
            "cuti",
            id,
            `step-${activeStep?.stepOrder ?? 1}`,
            "final-approved-delegasi",
          ),
        });
      }

      await writeAuditLog({
        userId: session.user.id,
        aksi: "CUTI_APPROVED",
        entitasType: "pengajuan_cuti",
        entitasId: id,
        detail: {
          approvalCode,
          stepOrder: activeStep?.stepOrder ?? 1,
          catatan: catatan || null,
        },
      }, tx);

      for (const notif of notificationsToEmit) {
        await emitCutiNotificationInTx(notif, tx);
      }

      return { ok: true as const, final: true, approvalCode };
    });
    if (!result.ok) return result;
    revalidateDashboardTag(DASHBOARD_TAGS.kepegawaian);
  revalidateDashboardTag(DASHBOARD_TAGS.agenda);
    revalidatePath("/cuti");
    revalidateNotificationPaths();
    if (result.final && action === "disetujui") revalidatePath("/absensi");
    return result;
  } catch (error) {
    if (error instanceof SaldoCutiTidakCukup || error instanceof CutiApprovalConflict) {
      return { ok: false as const, error: error.message };
    }
    throw error;
  }
}

// ─── CANCEL PENGAJUAN CUTI ────────────────────────────────────────────────────

export async function cancelPengajuanCuti(input: unknown) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();

  const parsed = cancelCutiSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data pembatalan tidak valid.",
    };
  }

  const { id, reason } = parsed.data;

  const result = await db.transaction(async (tx) => {
    const notificationsToEmit: Parameters<typeof emitCutiNotificationInTx>[0][] = [];
    const [cuti] = await tx
      .select({
        id: pengajuanCuti.id,
        userId: pengajuanCuti.userId,
        jenisCuti: pengajuanCuti.jenisCuti,
        tanggalMulai: pengajuanCuti.tanggalMulai,
        tanggalSelesai: pengajuanCuti.tanggalSelesai,
        jumlahHari: pengajuanCuti.jumlahHari,
        status: pengajuanCuti.status,
        currentStep: pengajuanCuti.currentStep,
        namaPemohon: users.namaLengkap,
      })
      .from(pengajuanCuti)
      .leftJoin(users, eq(pengajuanCuti.userId, users.id))
      .where(eq(pengajuanCuti.id, id))
      .for("update", { of: pengajuanCuti });

    if (!cuti) {
      return { ok: false as const, error: "Pengajuan cuti tidak ditemukan." };
    }

    const isOwn = cuti.userId === session.user.id;
    const canManageCancel = Boolean(
      access?.isSuperAdmin ||
        access?.capabilities.includes("cuti:approve") ||
        access?.capabilities.includes("saldo_cuti:manage"),
    );

    if (cuti.status === "diajukan") {
      if (!isOwn && !canManageCancel) {
        return {
          ok: false as const,
          error: "Anda tidak memiliki izin membatalkan pengajuan cuti ini.",
        };
      }
    } else if (cuti.status === "disetujui") {
      if (!canManageCancel) {
        return {
          ok: false as const,
          error: "Cuti yang sudah disetujui hanya dapat dibatalkan oleh HRD / Approver.",
        };
      }
    } else {
      return {
        ok: false as const,
        error: "Pengajuan cuti ini tidak dapat dibatalkan.",
      };
    }

    const now = new Date();
    const wasApproved = cuti.status === "disetujui";

    await tx
      .update(pengajuanCuti)
      .set({
        status: "dibatalkan",
        cancelledBy: session.user.id,
        cancelledAt: now,
        cancelledReason: reason || null,
        updatedAt: now,
      })
      .where(eq(pengajuanCuti.id, id));

    await tx
      .update(cutiApprovalSteps)
      .set({ status: "dibatalkan" })
      .where(
        and(
          eq(cutiApprovalSteps.pengajuanCutiId, id),
          eq(cutiApprovalSteps.status, "menunggu"),
        ),
      );

    if (wasApproved) {
      await lockCutiRequester(tx, cuti.userId);
      const startYear = Number(cuti.tanggalMulai.slice(0, 4));
      if (cuti.jenisCuti === "tahunan" || cuti.jenisCuti === "kompensasi") {
        await kembalikanSaldoCuti(tx, cuti.userId, cuti.jenisCuti, cuti.jumlahHari, startYear);
      }
      await removeSyncedCutiAbsensi(tx, cuti.userId, id);
    }

    const jenisLabel = JENIS_CUTI_LABEL[cuti.jenisCuti] ?? cuti.jenisCuti;
    const rentangLabel =
      cuti.tanggalMulai === cuti.tanggalSelesai
        ? formatIsoDateShortId(cuti.tanggalMulai)
        : `${formatIsoDateShortId(cuti.tanggalMulai)} – ${formatIsoDateShortId(cuti.tanggalSelesai)}`;

    if (!isOwn) {
      notificationsToEmit.push({
        userId: cuti.userId,
        type: "cuti_status",
        title: "Pengajuan Cuti Dibatalkan",
        message: `Pengajuan **${jenisLabel}** (${rentangLabel}) Anda telah dibatalkan${reason ? `: ${reason}` : ""}.`,
        cutiId: id,
        eventKey: buildNotificationEventKey(
          "cuti",
          id,
          `step-${cuti.currentStep ?? 1}`,
          "cancelled-requester",
        ),
      });
    }

    await writeAuditLog({
      userId: session.user.id,
      aksi: "CUTI_CANCELLED",
      entitasType: "pengajuan_cuti",
      entitasId: id,
      detail: {
        wasApproved,
        reason: reason || null,
      },
    }, tx);

    for (const notif of notificationsToEmit) {
      await emitCutiNotificationInTx(notif, tx);
    }

    return { ok: true as const };
  });
  if (!result.ok) return result;
  revalidateDashboardTag(DASHBOARD_TAGS.kepegawaian);
  revalidateDashboardTag(DASHBOARD_TAGS.agenda);
  revalidatePath("/cuti");
  revalidatePath("/absensi");
  revalidateNotificationPaths();
  return result;
}

