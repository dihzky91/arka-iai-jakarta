"use server";

import { and, asc, desc, eq, gte, inArray, lte, ne, or, sql } from "drizzle-orm";
import { revalidatePath, updateTag } from "next/cache";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/server/db";
import {
  absensiKaryawan,
  attendancePenugasanSessions,
  adminJaga,
  jadwalAdminJaga,
  jadwalUjian,
  kelasUjian,
  pengajuanLembur,
  pengajuanPenugasan,
  pengawas,
  penugasanPengawas,
  roleCapabilities,
  systemSettings,
  userCapabilityOverrides,
  userRoles,
  users,
  type PenugasanRiwayatItem,
} from "@/server/db/schema";
import {
  getCurrentUserAccess,
  requireAnyCapability,
  requireSession,
} from "@/server/actions/auth";
import {
  emitPengajuanPenugasanInTx,
  revalidateNotificationPaths,
} from "@/server/lib/notifications";
import { writeAuditLog } from "@/server/lib/audit";
import { calculateOvertimeMinutes } from "@/lib/absensi-utils";

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const penugasanInputSchema = z.object({
  jenis: z.enum(["pengawas_ujian", "admin_jaga", "lainnya"]),
  sumberJadwal: z
    .enum(["penugasan_pengawas", "admin_jaga", "jadwal_admin_jaga", "manual"])
    .default("manual"),
  sumberJadwalId: z.string().trim().optional().nullable(),
  program: z.string().trim().max(100).optional().nullable(),
  namaKelas: z.string().trim().max(200).optional().nullable(),
  judulKegiatan: z
    .string()
    .trim()
    .min(3, "Nama kegiatan / materi minimal 3 karakter")
    .max(255),
  tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal YYYY-MM-DD"),
  jamMulai: z.string().regex(timeRegex, "Format jam mulai HH:mm"),
  jamSelesai: z.string().regex(timeRegex, "Format jam selesai HH:mm"),
  lokasi: z.string().trim().max(200).optional().nullable(),
  isTukarJadwal: z.boolean().default(false),
  penggantiDariNama: z.string().trim().max(200).optional().nullable(),
  keterangan: z.string().trim().max(1000).optional().nullable(),
});

export type PenugasanInput = z.input<typeof penugasanInputSchema>;

export type PenugasanPicInfo = {
  userId: string;
  namaLengkap: string;
  email: string;
  jabatan: string | null;
};

export type PenugasanOrgMeta = {
  namaSistem: string;
  singkatan: string | null;
  logoUrl: string | null;
  prefixOrganisasi: string;
};

export type PenugasanRow = {
  id: string;
  kode: string;
  userId: string;
  namaUser: string;
  jabatanUser: string | null;
  jenis: "pengawas_ujian" | "admin_jaga" | "lainnya";
  sumberJadwal: string;
  sumberJadwalId: string | null;
  program: string | null;
  namaKelas: string | null;
  judulKegiatan: string;
  tanggal: string;
  jamMulai: string;
  jamSelesai: string;
  durasiMenit: number;
  lokasi: string | null;
  isTukarJadwal: boolean;
  penggantiDariNama: string | null;
  keterangan: string | null;
  status:
    | "menunggu_pic"
    | "perlu_koreksi"
    | "menunggu_hrd"
    | "direkap"
    | "dibatalkan";
  picUserId: string | null;
  picNama: string | null;
  picReviewedBy: string | null;
  picReviewedByNama: string | null;
  picReviewedAt: Date | null;
  picCatatan: string | null;
  koreksiCatatan: string | null;
  koreksiOleh: string | null;
  koreksiOlehNama: string | null;
  koreksiAt: Date | null;
  revisiCount: number;
  hrdApprovedBy: string | null;
  hrdApprovedByNama: string | null;
  hrdApprovedAt: Date | null;
  hrdCatatan: string | null;
  riwayat: PenugasanRiwayatItem[];
  createdAt: Date;
  updatedAt: Date;
  /** C2: sesi absensi ARKA yang merujuk penugasan ini (di luar jadwal). */
  absensi: {
    jamMasuk: Date | null;
    jamPulang: Date | null;
    modeKerja: "wfo" | "wfh" | "dinas_luar";
    /** `sesi_penugasan`: sesi terpisah; `absensi_harian`: sesi harian di luar jadwal. */
    sumber: "sesi_penugasan" | "absensi_harian";
  } | null;
};

export type CandidateScheduleItem = {
  sumberJadwal: "penugasan_pengawas" | "admin_jaga" | "jadwal_admin_jaga";
  sumberJadwalId: string;
  jenis: "pengawas_ujian" | "admin_jaga";
  program: string;
  namaKelas: string;
  tipeKelas: string;
  judulKegiatan: string;
  tanggal: string;
  jamMulai: string;
  jamSelesai: string;
  lokasi: string | null;
  pengawasNama: string;
  pengawasUserId: string | null;
  isOwnSchedule: boolean;
  alreadyClaimed: boolean;
};

export type CombinedRekapUserRow = {
  userId: string;
  namaUser: string;
  jabatanUser: string | null;
  jumlahLembur: number;
  menitLembur: number;
  jumlahPengawasUjian: number;
  jumlahAdminJaga: number;
  jumlahLainnya: number;
  totalPenugasan: number;
  menitPenugasan: number;
  totalMenitGabungan: number;
};

export type CombinedRekapDetailItem = {
  id: string;
  kategori: "lembur" | "pengawas_ujian" | "admin_jaga" | "lainnya";
  kode: string;
  userId: string;
  namaUser: string;
  jabatanUser: string | null;
  tanggal: string;
  jamMulai: string;
  jamSelesai: string;
  durasiMenit: number;
  program: string | null;
  namaKelas: string | null;
  judulKegiatan: string;
  isTukarJadwal: boolean;
  penggantiDariNama: string | null;
  keterangan: string | null;
  picNama: string | null;
  hrdNama: string | null;
  approvedAt: Date | null;
};

async function isHrdApprover(): Promise<boolean> {
  const access = await getCurrentUserAccess();
  return Boolean(
    access?.isSuperAdmin ||
      access?.capabilities.includes("lembur:approve") ||
      access?.capabilities.includes("cuti:approve"),
  );
}

async function getHrdApproverUserIds(): Promise<string[]> {
  // Ambil user aktif yang superadmin atau punya capability lembur:approve / cuti:approve
  const superAdmins = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isActive, true), eq(users.isSuperAdmin, true)));

  const viaRole = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .innerJoin(roleCapabilities, eq(roleCapabilities.roleId, userRoles.roleId))
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(
      and(
        eq(users.isActive, true),
        inArray(roleCapabilities.capability, ["lembur:approve", "cuti:approve"]),
      ),
    );

  const viaOverride = await db
    .select({ userId: userCapabilityOverrides.userId })
    .from(userCapabilityOverrides)
    .innerJoin(users, eq(users.id, userCapabilityOverrides.userId))
    .where(
      and(
        eq(users.isActive, true),
        eq(userCapabilityOverrides.effect, "grant"),
        inArray(userCapabilityOverrides.capability, [
          "lembur:approve",
          "cuti:approve",
        ]),
      ),
    );

  const ids = new Set<string>();
  for (const r of superAdmins) ids.add(r.id);
  for (const r of viaRole) ids.add(r.userId);
  for (const r of viaOverride) ids.add(r.userId);
  return [...ids];
}

function generatePenugasanKode(tanggalIso: string): string {
  const ym = tanggalIso.slice(0, 7).replace("-", "");
  const suffix = nanoid(4).toUpperCase().replace(/[^A-Z0-9]/g, "X");
  return `TGS-${ym}-${suffix}`;
}

// ─── KONFIGURASI PIC & ORG META ──────────────────────────────────────────────

export async function getPenugasanPicConfig(): Promise<{
  pic: PenugasanPicInfo | null;
  org: PenugasanOrgMeta;
}> {
  await requireSession();
  const [settings] = await db
    .select({
      namaSistem: systemSettings.namaSistem,
      singkatan: systemSettings.singkatan,
      logoUrl: systemSettings.logoUrl,
      prefixOrganisasi: systemSettings.prefixOrganisasi,
      penugasanPicUserId: systemSettings.penugasanPicUserId,
    })
    .from(systemSettings)
    .limit(1);

  let pic: PenugasanPicInfo | null = null;
  if (settings?.penugasanPicUserId) {
    const [u] = await db
      .select({
        userId: users.id,
        namaLengkap: users.namaLengkap,
        email: users.email,
        jabatan: users.jabatan,
      })
      .from(users)
      .where(eq(users.id, settings.penugasanPicUserId))
      .limit(1);
    if (u) pic = u;
  }

  return {
    pic,
    org: {
      namaSistem: settings?.namaSistem ?? "ARKA",
      singkatan: settings?.singkatan ?? "IAI Jakarta",
      logoUrl: settings?.logoUrl ?? null,
      prefixOrganisasi: settings?.prefixOrganisasi ?? "IAI-DKIJKT",
    },
  };
}

export async function listActiveUsersForPic(): Promise<PenugasanPicInfo[]> {
  const access = await getCurrentUserAccess();
  if (!access?.isSuperAdmin) return [];

  const rows = await db
    .select({
      userId: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      jabatan: users.jabatan,
    })
    .from(users)
    .where(eq(users.isActive, true))
    .orderBy(asc(users.namaLengkap));

  return rows;
}

export async function updatePenugasanPic(input: {
  userId: string;
  reassignPending?: boolean;
}) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();
  if (!access?.isSuperAdmin) {
    return {
      ok: false as const,
      error: "Hanya SuperAdmin yang dapat menetapkan atau mendelegasikan PIC.",
    };
  }

  const [targetUser] = await db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);

  if (!targetUser || !targetUser.isActive) {
    return { ok: false as const, error: "User PIC tidak ditemukan atau tidak aktif." };
  }

  const [existingSettings] = await db
    .select({ id: systemSettings.id })
    .from(systemSettings)
    .limit(1);

  if (existingSettings) {
    await db
      .update(systemSettings)
      .set({
        penugasanPicUserId: targetUser.id,
        updatedAt: new Date(),
        updatedBy: session.user.id,
      })
      .where(eq(systemSettings.id, existingSettings.id));
  } else {
    await db.insert(systemSettings).values({
      penugasanPicUserId: targetUser.id,
      updatedBy: session.user.id,
    });
  }

  let reassignedCount = 0;
  if (input.reassignPending) {
    const pendingRows = await db
      .select({ id: pengajuanPenugasan.id, riwayat: pengajuanPenugasan.riwayat })
      .from(pengajuanPenugasan)
      .where(eq(pengajuanPenugasan.status, "menunggu_pic"));

    const nowIso = new Date().toISOString();
    for (const row of pendingRows) {
      const nextRiwayat: PenugasanRiwayatItem[] = [
        ...(row.riwayat ?? []),
        {
          waktu: nowIso,
          aktorId: session.user.id,
          aktorNama: session.user.name,
          aksi: "pic_dialihkan",
          catatan: `PIC dialihkan ke ${targetUser.namaLengkap}`,
        },
      ];
      await db
        .update(pengajuanPenugasan)
        .set({
          picUserId: targetUser.id,
          riwayat: nextRiwayat,
          updatedAt: new Date(),
        })
        .where(eq(pengajuanPenugasan.id, row.id));
      reassignedCount += 1;
    }
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPDATE_PENUGASAN_PIC",
    entitasType: "system_settings",
    entitasId: String(existingSettings?.id ?? "default"),
    detail: {
      picUserId: targetUser.id,
      picNama: targetUser.namaLengkap,
      reassignedCount,
    },
  });

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  return { ok: true as const, picNama: targetUser.namaLengkap, reassignedCount };
}

// ─── KANDIDAT JADWAL PENGAWAS / ADMIN JAGA (BREVET AB, C, BFA) ───────────────

export async function getCandidateSchedulesForPenugasan(opts?: {
  onlyMine?: boolean;
  tanggalMulai?: string;
  tanggalSelesai?: string;
}): Promise<CandidateScheduleItem[]> {
  const session = await requireSession();
  const userId = session.user.id;
  const onlyMine = Boolean(opts?.onlyMine);

  // Default rentang: 45 hari ke belakang s/d 30 hari ke depan
  const now = new Date();
  const defaultStart = new Date(now);
  defaultStart.setDate(defaultStart.getDate() - 45);
  const defaultEnd = new Date(now);
  defaultEnd.setDate(defaultEnd.getDate() + 30);

  const startIso = opts?.tanggalMulai ?? defaultStart.toISOString().slice(0, 10);
  const endIso = opts?.tanggalSelesai ?? defaultEnd.toISOString().slice(0, 10);

  // Ambil daftar sumberJadwal yang sudah diklaim (status != dibatalkan)
  const claimedRows = await db
    .select({
      sumberJadwal: pengajuanPenugasan.sumberJadwal,
      sumberJadwalId: pengajuanPenugasan.sumberJadwalId,
    })
    .from(pengajuanPenugasan)
    .where(
      and(
        ne(pengajuanPenugasan.status, "dibatalkan"),
        ne(pengajuanPenugasan.sumberJadwal, "manual"),
      ),
    );
  const claimedSet = new Set(
    claimedRows
      .filter((r) => r.sumberJadwalId)
      .map((r) => `${r.sumberJadwal}:${r.sumberJadwalId}`),
  );

  // 1. Pengawas Ujian
  const pengawasRows = await db
    .select({
      id: penugasanPengawas.id,
      tanggal: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
      mataPelajaran: jadwalUjian.mataPelajaran,
      namaKelas: kelasUjian.namaKelas,
      program: kelasUjian.program,
      tipeKelas: kelasUjian.tipe,
      lokasi: kelasUjian.lokasi,
      pengawasNama: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as(
        "pengawas_nama",
      ),
      pengawasUserId: pengawas.userId,
    })
    .from(penugasanPengawas)
    .innerJoin(jadwalUjian, eq(penugasanPengawas.ujianId, jadwalUjian.id))
    .innerJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .innerJoin(pengawas, eq(penugasanPengawas.pengawasId, pengawas.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .where(
      and(
        gte(jadwalUjian.tanggalUjian, startIso),
        lte(jadwalUjian.tanggalUjian, endIso),
        onlyMine ? eq(pengawas.userId, userId) : undefined,
      ),
    )
    .orderBy(desc(jadwalUjian.tanggalUjian), asc(jadwalUjian.jamMulai))
    .limit(100);

  // 2. Admin Jaga (terkait Ujian)
  const adminJagaRows = await db
    .select({
      id: adminJaga.id,
      tanggal: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
      mataPelajaran: jadwalUjian.mataPelajaran,
      namaKelas: kelasUjian.namaKelas,
      program: kelasUjian.program,
      tipeKelas: kelasUjian.tipe,
      lokasi: kelasUjian.lokasi,
      pengawasNama: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as(
        "pengawas_nama",
      ),
      pengawasUserId: pengawas.userId,
    })
    .from(adminJaga)
    .innerJoin(jadwalUjian, eq(adminJaga.ujianId, jadwalUjian.id))
    .innerJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .innerJoin(pengawas, eq(adminJaga.pengawasId, pengawas.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .where(
      and(
        gte(jadwalUjian.tanggalUjian, startIso),
        lte(jadwalUjian.tanggalUjian, endIso),
        onlyMine ? eq(pengawas.userId, userId) : undefined,
      ),
    )
    .orderBy(desc(jadwalUjian.tanggalUjian), asc(jadwalUjian.jamMulai))
    .limit(100);

  // 3. Jadwal Admin Jaga (standalone kelas)
  const jadwalAjRows = await db
    .select({
      id: jadwalAdminJaga.id,
      tanggal: jadwalAdminJaga.tanggal,
      jamMulai: jadwalAdminJaga.jamMulai,
      jamSelesai: jadwalAdminJaga.jamSelesai,
      materi: jadwalAdminJaga.materi,
      namaKelas: kelasUjian.namaKelas,
      program: kelasUjian.program,
      tipeKelas: kelasUjian.tipe,
      lokasi: kelasUjian.lokasi,
      pengawasNama: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as(
        "pengawas_nama",
      ),
      pengawasUserId: pengawas.userId,
    })
    .from(jadwalAdminJaga)
    .innerJoin(kelasUjian, eq(jadwalAdminJaga.kelasId, kelasUjian.id))
    .innerJoin(pengawas, eq(jadwalAdminJaga.pengawasId, pengawas.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .where(
      and(
        gte(jadwalAdminJaga.tanggal, startIso),
        lte(jadwalAdminJaga.tanggal, endIso),
        onlyMine ? eq(pengawas.userId, userId) : undefined,
      ),
    )
    .orderBy(desc(jadwalAdminJaga.tanggal), asc(jadwalAdminJaga.jamMulai))
    .limit(100);

  const items: CandidateScheduleItem[] = [
    ...pengawasRows.map((r) => ({
      sumberJadwal: "penugasan_pengawas" as const,
      sumberJadwalId: r.id,
      jenis: "pengawas_ujian" as const,
      program: r.program,
      namaKelas: r.namaKelas,
      tipeKelas: r.tipeKelas,
      judulKegiatan: `Pengawas Ujian: ${(r.mataPelajaran ?? []).join(", ") || "Ujian"}`,
      tanggal: r.tanggal,
      jamMulai: r.jamMulai,
      jamSelesai: r.jamSelesai,
      lokasi: r.lokasi,
      pengawasNama: r.pengawasNama,
      pengawasUserId: r.pengawasUserId,
      isOwnSchedule: r.pengawasUserId === userId,
      alreadyClaimed: claimedSet.has(`penugasan_pengawas:${r.id}`),
    })),
    ...adminJagaRows.map((r) => ({
      sumberJadwal: "admin_jaga" as const,
      sumberJadwalId: r.id,
      jenis: "admin_jaga" as const,
      program: r.program,
      namaKelas: r.namaKelas,
      tipeKelas: r.tipeKelas,
      judulKegiatan: `Admin Jaga Ujian: ${(r.mataPelajaran ?? []).join(", ") || "Ujian"}`,
      tanggal: r.tanggal,
      jamMulai: r.jamMulai,
      jamSelesai: r.jamSelesai,
      lokasi: r.lokasi,
      pengawasNama: r.pengawasNama,
      pengawasUserId: r.pengawasUserId,
      isOwnSchedule: r.pengawasUserId === userId,
      alreadyClaimed: claimedSet.has(`admin_jaga:${r.id}`),
    })),
    ...jadwalAjRows.map((r) => ({
      sumberJadwal: "jadwal_admin_jaga" as const,
      sumberJadwalId: r.id,
      jenis: "admin_jaga" as const,
      program: r.program,
      namaKelas: r.namaKelas,
      tipeKelas: r.tipeKelas,
      judulKegiatan: `Admin Jaga: ${r.materi}`,
      tanggal: r.tanggal,
      jamMulai: r.jamMulai ?? "17:15",
      jamSelesai: r.jamSelesai ?? "21:30",
      lokasi: r.lokasi,
      pengawasNama: r.pengawasNama,
      pengawasUserId: r.pengawasUserId,
      isOwnSchedule: r.pengawasUserId === userId,
      alreadyClaimed: claimedSet.has(`jadwal_admin_jaga:${r.id}`),
    })),
  ];

  // Jadwal milik sendiri paling atas, lalu urut tanggal terbaru
  items.sort((a, b) => {
    if (a.isOwnSchedule !== b.isOwnSchedule) return a.isOwnSchedule ? -1 : 1;
    if (a.tanggal !== b.tanggal) return b.tanggal.localeCompare(a.tanggal);
    return a.jamMulai.localeCompare(b.jamMulai);
  });

  return items;
}

// ─── LIST PENGAJUAN PENUGASAN ────────────────────────────────────────────────

export async function listPengajuanPenugasan(): Promise<{
  rows: PenugasanRow[];
  isHrd: boolean;
  isPic: boolean;
  isSuperAdmin: boolean;
}> {
  const session = await requireAnyCapability([
    "lembur:view",
    "lembur:create",
    "lembur:approve",
    "cuti:approve",
  ]);
  const access = await getCurrentUserAccess();
  const isSuperAdmin = Boolean(access?.isSuperAdmin);
  const isHrd = await isHrdApprover();

  const { pic } = await getPenugasanPicConfig();
  const isConfiguredPic = pic?.userId === session.user.id;

  // Cek apakah user pernah jadi PIC di salah satu pengajuan
  const whereClause =
    isSuperAdmin || isHrd
      ? undefined
      : or(
          eq(pengajuanPenugasan.userId, session.user.id),
          eq(pengajuanPenugasan.picUserId, session.user.id),
        );

  const rawRows = await db
    .select()
    .from(pengajuanPenugasan)
    .where(whereClause)
    .orderBy(desc(pengajuanPenugasan.createdAt))
    .limit(250);

  const userIds = new Set<string>();
  for (const r of rawRows) {
    userIds.add(r.userId);
    if (r.picUserId) userIds.add(r.picUserId);
    if (r.picReviewedBy) userIds.add(r.picReviewedBy);
    if (r.koreksiOleh) userIds.add(r.koreksiOleh);
    if (r.hrdApprovedBy) userIds.add(r.hrdApprovedBy);
  }

  const userMap = new Map<string, { nama: string; jabatan: string | null }>();
  if (userIds.size > 0) {
    const uRows = await db
      .select({
        id: users.id,
        namaLengkap: users.namaLengkap,
        jabatan: users.jabatan,
      })
      .from(users)
      .where(inArray(users.id, [...userIds]));
    for (const u of uRows) {
      userMap.set(u.id, { nama: u.namaLengkap, jabatan: u.jabatan });
    }
  }

  // C2: absensi terhubung hanya jam dan mode, tanpa koordinat (OD-10).
  const absensiByPenugasan = new Map<string, NonNullable<PenugasanRow["absensi"]>>();
  if (rawRows.length > 0) {
    const linked = await db
      .select({
        penugasanId: absensiKaryawan.penugasanId,
        userId: absensiKaryawan.userId,
        jamMasuk: absensiKaryawan.jamMasuk,
        jamPulang: absensiKaryawan.jamPulang,
        modeKerja: absensiKaryawan.modeKerja,
      })
      .from(absensiKaryawan)
      .where(
        and(
          inArray(absensiKaryawan.penugasanId, rawRows.map((r) => r.id)),
          eq(absensiKaryawan.sumber, "arka"),
        ),
      );
    const ownerById = new Map(rawRows.map((r) => [r.id, r.userId]));
    for (const a of linked) {
      if (!a.penugasanId || ownerById.get(a.penugasanId) !== a.userId) continue;
      absensiByPenugasan.set(a.penugasanId, {
        jamMasuk: a.jamMasuk,
        jamPulang: a.jamPulang,
        modeKerja: a.modeKerja,
        sumber: "absensi_harian",
      });
    }
    // Sesi Penugasan terpisah (hari kerja) menang atas tautan absensi harian.
    const sessions = await db
      .select({
        penugasanId: attendancePenugasanSessions.penugasanId,
        userId: attendancePenugasanSessions.userId,
        jamMasuk: attendancePenugasanSessions.jamMasuk,
        jamPulang: attendancePenugasanSessions.jamPulang,
        modeKerja: attendancePenugasanSessions.modeKerja,
      })
      .from(attendancePenugasanSessions)
      .where(inArray(attendancePenugasanSessions.penugasanId, rawRows.map((r) => r.id)));
    for (const s of sessions) {
      if (!s.penugasanId || ownerById.get(s.penugasanId) !== s.userId) continue;
      absensiByPenugasan.set(s.penugasanId, {
        jamMasuk: s.jamMasuk,
        jamPulang: s.jamPulang,
        modeKerja: s.modeKerja,
        sumber: "sesi_penugasan",
      });
    }
  }

  const rows: PenugasanRow[] = rawRows.map((r) => ({
    id: r.id,
    kode: r.kode,
    userId: r.userId,
    namaUser: userMap.get(r.userId)?.nama ?? "Karyawan",
    jabatanUser: userMap.get(r.userId)?.jabatan ?? null,
    jenis: r.jenis,
    sumberJadwal: r.sumberJadwal,
    sumberJadwalId: r.sumberJadwalId,
    program: r.program,
    namaKelas: r.namaKelas,
    judulKegiatan: r.judulKegiatan,
    tanggal: r.tanggal,
    jamMulai: r.jamMulai,
    jamSelesai: r.jamSelesai,
    durasiMenit: r.durasiMenit,
    lokasi: r.lokasi,
    isTukarJadwal: r.isTukarJadwal,
    penggantiDariNama: r.penggantiDariNama,
    keterangan: r.keterangan,
    status: r.status,
    picUserId: r.picUserId,
    picNama: r.picUserId ? (userMap.get(r.picUserId)?.nama ?? null) : null,
    picReviewedBy: r.picReviewedBy,
    picReviewedByNama: r.picReviewedBy
      ? (userMap.get(r.picReviewedBy)?.nama ?? null)
      : null,
    picReviewedAt: r.picReviewedAt,
    picCatatan: r.picCatatan,
    koreksiCatatan: r.koreksiCatatan,
    koreksiOleh: r.koreksiOleh,
    koreksiOlehNama: r.koreksiOleh
      ? (userMap.get(r.koreksiOleh)?.nama ?? null)
      : null,
    koreksiAt: r.koreksiAt,
    revisiCount: r.revisiCount,
    hrdApprovedBy: r.hrdApprovedBy,
    hrdApprovedByNama: r.hrdApprovedBy
      ? (userMap.get(r.hrdApprovedBy)?.nama ?? null)
      : null,
    hrdApprovedAt: r.hrdApprovedAt,
    hrdCatatan: r.hrdCatatan,
    riwayat: r.riwayat ?? [],
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    absensi: absensiByPenugasan.get(r.id) ?? null,
  }));

  const hasAssignedPicRows = rows.some((r) => r.picUserId === session.user.id);

  return {
    rows,
    isHrd,
    isPic: isConfiguredPic || hasAssignedPicRows,
    isSuperAdmin,
  };
}

// ─── CREATE & RESUBMIT PENGAJUAN PENUGASAN ───────────────────────────────────

export async function createPengajuanPenugasan(input: PenugasanInput) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();
  const canCreate = Boolean(
    access?.isSuperAdmin ||
      access?.capabilities.includes("lembur:create") ||
      access?.capabilities.includes("lembur:view"),
  );
  if (!canCreate) {
    return {
      ok: false as const,
      error: "Anda tidak memiliki izin membuat pengajuan penugasan.",
    };
  }

  const parsed = penugasanInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data penugasan tidak valid.",
    };
  }

  const durasiMenit = calculateOvertimeMinutes(
    parsed.data.jamMulai,
    parsed.data.jamSelesai,
  );
  if (durasiMenit <= 0) {
    return {
      ok: false as const,
      error: "Jam selesai harus lebih besar dari jam mulai.",
    };
  }

  const { pic } = await getPenugasanPicConfig();
  if (!pic) {
    return {
      ok: false as const,
      error:
        "PIC Penugasan belum ditetapkan oleh SuperAdmin. Hubungi administrator untuk mengatur PIC terlebih dahulu.",
    };
  }

  // Anti-duplikat untuk sumber jadwal non-manual
  if (
    parsed.data.sumberJadwal !== "manual" &&
    parsed.data.sumberJadwalId
  ) {
    const [dup] = await db
      .select({ id: pengajuanPenugasan.id, kode: pengajuanPenugasan.kode })
      .from(pengajuanPenugasan)
      .where(
        and(
          eq(pengajuanPenugasan.sumberJadwal, parsed.data.sumberJadwal),
          eq(pengajuanPenugasan.sumberJadwalId, parsed.data.sumberJadwalId),
          ne(pengajuanPenugasan.status, "dibatalkan"),
        ),
      )
      .limit(1);
    if (dup) {
      return {
        ok: false as const,
        error: `Jadwal ini sudah pernah diajukan sebelumnya (${dup.kode}).`,
      };
    }
  }

  const id = nanoid();
  const kode = generatePenugasanKode(parsed.data.tanggal);
  const now = new Date();
  const riwayat: PenugasanRiwayatItem[] = [
    {
      waktu: now.toISOString(),
      aktorId: session.user.id,
      aktorNama: session.user.name,
      aksi: "diajukan",
      catatan: parsed.data.isTukarJadwal && parsed.data.penggantiDariNama
        ? `Tukar jadwal menggantikan ${parsed.data.penggantiDariNama}`
        : null,
    },
  ];

  let postCommitEmail: (() => Promise<void>) | null = null;
  await db.transaction(async (tx) => {
    await tx.insert(pengajuanPenugasan).values({
      id,
      kode,
      userId: session.user.id,
      jenis: parsed.data.jenis,
      sumberJadwal: parsed.data.sumberJadwal,
      sumberJadwalId: parsed.data.sumberJadwalId ?? null,
      program: parsed.data.program || null,
      namaKelas: parsed.data.namaKelas || null,
      judulKegiatan: parsed.data.judulKegiatan,
      tanggal: parsed.data.tanggal,
      jamMulai: parsed.data.jamMulai,
      jamSelesai: parsed.data.jamSelesai,
      durasiMenit,
      lokasi: parsed.data.lokasi || null,
      isTukarJadwal: parsed.data.isTukarJadwal,
      penggantiDariNama: parsed.data.isTukarJadwal
        ? parsed.data.penggantiDariNama || null
        : null,
      keterangan: parsed.data.keterangan || null,
      status: "menunggu_pic",
      picUserId: pic.userId,
      riwayat,
    });

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "CREATE_PENGAJUAN_PENUGASAN",
        entitasType: "pengajuan_penugasan",
        entitasId: id,
        detail: {
          kode,
          jenis: parsed.data.jenis,
          tanggal: parsed.data.tanggal,
          picUserId: pic.userId,
        },
      },
      tx,
    );

    if (pic.userId !== session.user.id) {
      postCommitEmail = await emitPengajuanPenugasanInTx(
        {
          recipientUserIds: [pic.userId],
          title: "Pengajuan Penugasan Baru",
          message: `**${session.user.name}** mengajukan penugasan **${parsed.data.judulKegiatan}** (${parsed.data.tanggal}) untuk diverifikasi.`,
          penugasanId: id,
          kode,
          transitionKey: "created-pic",
        },
        tx,
      );
    }
  });

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  revalidateNotificationPaths();
  if (postCommitEmail) await (postCommitEmail as () => Promise<void>)();
  return { ok: true as const, id, kode };
}

export async function createBatchPengajuanPenugasan(items: PenugasanInput[]) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();
  const canCreate = Boolean(
    access?.isSuperAdmin ||
      access?.capabilities.includes("lembur:create") ||
      access?.capabilities.includes("lembur:view"),
  );
  if (!canCreate) {
    return {
      ok: false as const,
      error: "Anda tidak memiliki izin membuat pengajuan penugasan.",
    };
  }

  if (items.length === 0) {
    return { ok: false as const, error: "Pilih minimal 1 jadwal penugasan." };
  }
  if (items.length > 30) {
    return { ok: false as const, error: "Maksimal 30 penugasan sekaligus." };
  }

  const { pic } = await getPenugasanPicConfig();
  if (!pic) {
    return {
      ok: false as const,
      error:
        "PIC Penugasan belum ditetapkan oleh SuperAdmin. Hubungi administrator untuk mengatur PIC terlebih dahulu.",
    };
  }

  const parsedItems = [];
  const seenKeys = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const parsed = penugasanInputSchema.safeParse(items[i]);
    if (!parsed.success) {
      return {
        ok: false as const,
        error: `Baris #${i + 1}: ${parsed.error.issues[0]?.message ?? "Data tidak valid."}`,
      };
    }
    const durasiMenit = calculateOvertimeMinutes(
      parsed.data.jamMulai,
      parsed.data.jamSelesai,
    );
    if (durasiMenit <= 0) {
      return {
        ok: false as const,
        error: `Baris #${i + 1} (${parsed.data.judulKegiatan}): Jam selesai harus lebih besar dari jam mulai.`,
      };
    }
    if (parsed.data.sumberJadwal !== "manual" && parsed.data.sumberJadwalId) {
      const key = `${parsed.data.sumberJadwal}:${parsed.data.sumberJadwalId}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const [dup] = await db
        .select({ id: pengajuanPenugasan.id, kode: pengajuanPenugasan.kode })
        .from(pengajuanPenugasan)
        .where(
          and(
            eq(pengajuanPenugasan.sumberJadwal, parsed.data.sumberJadwal),
            eq(pengajuanPenugasan.sumberJadwalId, parsed.data.sumberJadwalId),
            ne(pengajuanPenugasan.status, "dibatalkan"),
          ),
        )
        .limit(1);
      if (dup) {
        return {
          ok: false as const,
          error: `Jadwal "${parsed.data.judulKegiatan}" (${parsed.data.tanggal}) sudah pernah diajukan (${dup.kode}).`,
        };
      }
    }
    parsedItems.push({ data: parsed.data, durasiMenit });
  }

  const now = new Date();
  const valuesToInsert = parsedItems.map(({ data, durasiMenit }) => {
    const id = nanoid();
    const kode = generatePenugasanKode(data.tanggal);
    const riwayat: PenugasanRiwayatItem[] = [
      {
        waktu: now.toISOString(),
        aktorId: session.user.id,
        aktorNama: session.user.name,
        aksi: "diajukan",
        catatan:
          data.isTukarJadwal && data.penggantiDariNama
            ? `Tukar jadwal menggantikan ${data.penggantiDariNama}`
            : null,
      },
    ];
    return {
      id,
      kode,
      userId: session.user.id,
      jenis: data.jenis,
      sumberJadwal: data.sumberJadwal,
      sumberJadwalId: data.sumberJadwalId ?? null,
      program: data.program || null,
      namaKelas: data.namaKelas || null,
      judulKegiatan: data.judulKegiatan,
      tanggal: data.tanggal,
      jamMulai: data.jamMulai,
      jamSelesai: data.jamSelesai,
      durasiMenit,
      lokasi: data.lokasi || null,
      isTukarJadwal: data.isTukarJadwal,
      penggantiDariNama: data.isTukarJadwal
        ? data.penggantiDariNama || null
        : null,
      keterangan: data.keterangan || null,
      status: "menunggu_pic" as const,
      picUserId: pic.userId,
      riwayat,
    };
  });

  let postCommitBatchEmail: (() => Promise<void>) | null = null;
  await db.transaction(async (tx) => {
    await tx.insert(pengajuanPenugasan).values(valuesToInsert);

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "CREATE_BATCH_PENGAJUAN_PENUGASAN",
        entitasType: "pengajuan_penugasan",
        entitasId: valuesToInsert[0]?.id ?? "batch",
        detail: {
          jumlah: valuesToInsert.length,
          kodes: valuesToInsert.map((v) => v.kode),
          picUserId: pic.userId,
        },
      },
      tx,
    );

    if (pic.userId !== session.user.id && valuesToInsert[0]) {
      postCommitBatchEmail = await emitPengajuanPenugasanInTx(
        {
          recipientUserIds: [pic.userId],
          title: `${valuesToInsert.length} Pengajuan Penugasan Baru`,
          message: `**${session.user.name}** mengajukan **${valuesToInsert.length} penugasan** sekaligus untuk diverifikasi PIC.`,
          penugasanId: valuesToInsert[0].id,
          kode: valuesToInsert.map((v) => v.kode).join(", "),
          transitionKey: `batch-created-${valuesToInsert.length}`,
        },
        tx,
      );
    }
  });

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  revalidateNotificationPaths();
  if (postCommitBatchEmail) await (postCommitBatchEmail as () => Promise<void>)();
  return {
    ok: true as const,
    count: valuesToInsert.length,
    kodes: valuesToInsert.map((v) => v.kode),
  };
}

export async function resubmitPengajuanPenugasan(
  id: string,
  input: PenugasanInput,
) {
  const session = await requireSession();
  const parsed = penugasanInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data penugasan tidak valid.",
    };
  }

  const durasiMenit = calculateOvertimeMinutes(
    parsed.data.jamMulai,
    parsed.data.jamSelesai,
  );
  if (durasiMenit <= 0) {
    return {
      ok: false as const,
      error: "Jam selesai harus lebih besar dari jam mulai.",
    };
  }

  const [existing] = await db
    .select()
    .from(pengajuanPenugasan)
    .where(eq(pengajuanPenugasan.id, id))
    .limit(1);

  if (!existing) {
    return { ok: false as const, error: "Pengajuan penugasan tidak ditemukan." };
  }
  if (existing.userId !== session.user.id) {
    return { ok: false as const, error: "Hanya pengaju yang dapat mengoreksi." };
  }
  if (existing.status !== "perlu_koreksi") {
    return {
      ok: false as const,
      error: "Hanya pengajuan berstatus Perlu Koreksi yang bisa diajukan ulang.",
    };
  }

  const { pic } = await getPenugasanPicConfig();
  const targetPicId = existing.picUserId ?? pic?.userId ?? null;
  if (!targetPicId) {
    return {
      ok: false as const,
      error: "PIC Penugasan belum ditetapkan oleh SuperAdmin.",
    };
  }

  const resubmitTx = await db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(pengajuanPenugasan)
      .where(eq(pengajuanPenugasan.id, id))
      .for("update");

    if (!locked || locked.status !== "perlu_koreksi") {
      return {
        ok: false as const,
        error: "Hanya pengajuan berstatus Perlu Koreksi yang dapat diajukan ulang.",
      };
    }

    const updatedRiwayat: PenugasanRiwayatItem[] = [
      ...(locked.riwayat ?? []),
      {
        waktu: new Date().toISOString(),
        aktorId: session.user.id,
        aktorNama: session.user.name,
        aksi: "dikoreksi_ulang",
        catatan: parsed.data.keterangan || null,
      },
    ];
    const nextRevisiCount = locked.revisiCount + 1;

    await tx
      .update(pengajuanPenugasan)
      .set({
        jenis: parsed.data.jenis,
        program: parsed.data.program || null,
        namaKelas: parsed.data.namaKelas || null,
        judulKegiatan: parsed.data.judulKegiatan,
        tanggal: parsed.data.tanggal,
        jamMulai: parsed.data.jamMulai,
        jamSelesai: parsed.data.jamSelesai,
        durasiMenit,
        lokasi: parsed.data.lokasi || null,
        isTukarJadwal: parsed.data.isTukarJadwal,
        penggantiDariNama: parsed.data.isTukarJadwal
          ? parsed.data.penggantiDariNama || null
          : null,
        keterangan: parsed.data.keterangan || null,
        status: "menunggu_pic",
        picUserId: targetPicId,
        revisiCount: nextRevisiCount,
        riwayat: updatedRiwayat,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(pengajuanPenugasan.id, id),
          eq(pengajuanPenugasan.status, "perlu_koreksi"),
        ),
      );

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "RESUBMIT_PENGAJUAN_PENUGASAN",
        entitasType: "pengajuan_penugasan",
        entitasId: id,
        detail: { kode: locked.kode, revisiCount: nextRevisiCount },
      },
      tx,
    );

    let emailTask: (() => Promise<void>) | null = null;
    if (targetPicId !== session.user.id) {
      emailTask = await emitPengajuanPenugasanInTx(
        {
          recipientUserIds: [targetPicId],
          title: "Koreksi Penugasan Diajukan Ulang",
          message: `**${session.user.name}** telah mengoreksi dan mengajukan ulang penugasan **${parsed.data.judulKegiatan}** (${locked.kode}).`,
          penugasanId: id,
          kode: locked.kode,
          transitionKey: `resubmit-${nextRevisiCount}`,
        },
        tx,
      );
    }

    return { ok: true as const, emailTask };
  });

  if (!resubmitTx.ok) return resubmitTx;

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  revalidateNotificationPaths();
  if (resubmitTx.emailTask) await resubmitTx.emailTask();
  return { ok: true as const };
}

// ─── PIC & HRD WORKFLOW ACTIONS ──────────────────────────────────────────────

export async function picForwardToHrd(id: string, catatan?: string) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();

  const hrdIds = (await getHrdApproverUserIds()).filter(
    (uid) => uid !== session.user.id,
  );
  const trimmedNote = catatan?.trim() || null;

  const txResult = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(pengajuanPenugasan)
      .where(eq(pengajuanPenugasan.id, id))
      .for("update");

    if (!existing) {
      return { ok: false as const, error: "Pengajuan penugasan tidak ditemukan." };
    }
    if (existing.status !== "menunggu_pic") {
      return {
        ok: false as const,
        error: "Pengajuan ini tidak sedang menunggu verifikasi PIC.",
      };
    }
    if (existing.picUserId !== session.user.id && !access?.isSuperAdmin) {
      return {
        ok: false as const,
        error: "Hanya PIC yang ditunjuk atau SuperAdmin yang dapat meneruskan ke HRD.",
      };
    }

    const nextRiwayat: PenugasanRiwayatItem[] = [
      ...(existing.riwayat ?? []),
      {
        waktu: new Date().toISOString(),
        aktorId: session.user.id,
        aktorNama: session.user.name,
        aksi: "diteruskan_hrd",
        catatan: trimmedNote,
      },
    ];

    await tx
      .update(pengajuanPenugasan)
      .set({
        status: "menunggu_hrd",
        picReviewedBy: session.user.id,
        picReviewedAt: new Date(),
        picCatatan: trimmedNote,
        koreksiCatatan: null,
        riwayat: nextRiwayat,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(pengajuanPenugasan.id, id),
          eq(pengajuanPenugasan.status, "menunggu_pic"),
        ),
      );

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "PIC_FORWARD_PENUGASAN_HRD",
        entitasType: "pengajuan_penugasan",
        entitasId: id,
        detail: { kode: existing.kode, catatan: trimmedNote },
      },
      tx,
    );

    const emailTasks: Array<() => Promise<void>> = [];
    if (hrdIds.length > 0) {
      emailTasks.push(
        await emitPengajuanPenugasanInTx(
          {
            recipientUserIds: hrdIds,
            title: "Penugasan Siap Direkap HRD",
            message: `PIC **${session.user.name}** meneruskan penugasan **${existing.judulKegiatan}** (${existing.kode}) ke HRD untuk direkap.`,
            penugasanId: id,
            kode: existing.kode,
            transitionKey: `pic-forward-hrd-${nextRiwayat.length}`,
          },
          tx,
        ),
      );
    }

    if (existing.userId !== session.user.id) {
      emailTasks.push(
        await emitPengajuanPenugasanInTx(
          {
            recipientUserIds: [existing.userId],
            title: "Penugasan Diteruskan ke HRD",
            message: `Pengajuan penugasan **${existing.judulKegiatan}** (${existing.kode}) telah diverifikasi PIC **${session.user.name}** dan diteruskan ke HRD.`,
            penugasanId: id,
            kode: existing.kode,
            transitionKey: `pic-forward-requester-${nextRiwayat.length}`,
          },
          tx,
        ),
      );
    }

    return { ok: true as const, emailTasks };
  });

  if (!txResult.ok) return txResult;

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  revalidateNotificationPaths();
  for (const task of txResult.emailTasks) await task();
  return { ok: true as const };
}

export async function requestKoreksiPenugasan(id: string, catatan: string) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();
  const isHrd = await isHrdApprover();

  const trimmed = catatan.trim();
  if (trimmed.length < 5) {
    return {
      ok: false as const,
      error: "Catatan koreksi minimal 5 karakter agar pengaju tahu apa yang perlu diperbaiki.",
    };
  }

  const txResult = await db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(pengajuanPenugasan)
      .where(eq(pengajuanPenugasan.id, id))
      .for("update");

    if (!locked) {
      return { ok: false as const, error: "Pengajuan penugasan tidak ditemukan." };
    }

    const canPic =
      locked.status === "menunggu_pic" &&
      (locked.picUserId === session.user.id || Boolean(access?.isSuperAdmin));
    const canHrd =
      locked.status === "menunggu_hrd" &&
      (isHrd || Boolean(access?.isSuperAdmin));

    if (!canPic && !canHrd) {
      return {
        ok: false as const,
        error: "Anda tidak memiliki izin meminta koreksi pada tahap ini.",
      };
    }

    const nextRiwayat: PenugasanRiwayatItem[] = [
      ...(locked.riwayat ?? []),
      {
        waktu: new Date().toISOString(),
        aktorId: session.user.id,
        aktorNama: session.user.name,
        aksi: "minta_koreksi",
        catatan: trimmed,
      },
    ];

    await tx
      .update(pengajuanPenugasan)
      .set({
        status: "perlu_koreksi",
        koreksiCatatan: trimmed,
        koreksiOleh: session.user.id,
        koreksiAt: new Date(),
        riwayat: nextRiwayat,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(pengajuanPenugasan.id, id),
          eq(pengajuanPenugasan.status, locked.status),
        ),
      );

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "REQUEST_KOREKSI_PENUGASAN",
        entitasType: "pengajuan_penugasan",
        entitasId: id,
        detail: { kode: locked.kode, catatan: trimmed },
      },
      tx,
    );

    let emailTask: (() => Promise<void>) | null = null;
    if (locked.userId !== session.user.id) {
      emailTask = await emitPengajuanPenugasanInTx(
        {
          recipientUserIds: [locked.userId],
          title: "Penugasan Perlu Koreksi",
          message: `**${session.user.name}** meminta koreksi pada pengajuan **${locked.judulKegiatan}** (${locked.kode}): "${trimmed}"`,
          penugasanId: id,
          kode: locked.kode,
          transitionKey: `request-koreksi-${nextRiwayat.length}`,
        },
        tx,
      );
    }

    return { ok: true as const, emailTask };
  });

  if (!txResult.ok) return txResult;

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  revalidateNotificationPaths();
  if (txResult.emailTask) await txResult.emailTask();
  return { ok: true as const };
}

export async function hrdRekapPenugasan(id: string, catatan?: string) {
  const session = await requireSession();
  const isHrd = await isHrdApprover();
  if (!isHrd) {
    return {
      ok: false as const,
      error: "Anda tidak memiliki izin HRD untuk merekap penugasan.",
    };
  }

  const trimmedNote = catatan?.trim() || null;

  const txResult = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(pengajuanPenugasan)
      .where(eq(pengajuanPenugasan.id, id))
      .for("update");

    if (!existing) {
      return { ok: false as const, error: "Pengajuan penugasan tidak ditemukan." };
    }
    if (existing.status !== "menunggu_hrd") {
      return {
        ok: false as const,
        error: "Hanya pengajuan yang sudah diteruskan PIC (Menunggu HRD) yang dapat direkap.",
      };
    }

    const nextRiwayat: PenugasanRiwayatItem[] = [
      ...(existing.riwayat ?? []),
      {
        waktu: new Date().toISOString(),
        aktorId: session.user.id,
        aktorNama: session.user.name,
        aksi: "direkap_hrd",
        catatan: trimmedNote,
      },
    ];

    await tx
      .update(pengajuanPenugasan)
      .set({
        status: "direkap",
        hrdApprovedBy: session.user.id,
        hrdApprovedAt: new Date(),
        hrdCatatan: trimmedNote,
        riwayat: nextRiwayat,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(pengajuanPenugasan.id, id),
          eq(pengajuanPenugasan.status, "menunggu_hrd"),
        ),
      );

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "HRD_REKAP_PENUGASAN",
        entitasType: "pengajuan_penugasan",
        entitasId: id,
        detail: { kode: existing.kode, catatan: trimmedNote },
      },
      tx,
    );

    let emailTask: (() => Promise<void>) | null = null;
    if (existing.userId !== session.user.id) {
      emailTask = await emitPengajuanPenugasanInTx(
        {
          recipientUserIds: [existing.userId],
          title: "Penugasan Telah Direkap HRD",
          message: `Pengajuan penugasan **${existing.judulKegiatan}** (${existing.kode}) telah disetujui dan masuk rekap HRD.`,
          penugasanId: id,
          kode: existing.kode,
          transitionKey: `hrd-rekap-${nextRiwayat.length}`,
        },
        tx,
      );
    }

    return { ok: true as const, emailTask };
  });

  if (!txResult.ok) return txResult;

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  revalidateNotificationPaths();
  if (txResult.emailTask) await txResult.emailTask();
  return { ok: true as const };
}

export async function cancelPengajuanPenugasan(id: string) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();

  const [existing] = await db
    .select()
    .from(pengajuanPenugasan)
    .where(eq(pengajuanPenugasan.id, id))
    .limit(1);

  if (!existing) {
    return { ok: false as const, error: "Pengajuan penugasan tidak ditemukan." };
  }
  if (existing.userId !== session.user.id && !access?.isSuperAdmin) {
    return {
      ok: false as const,
      error: "Anda hanya dapat membatalkan pengajuan milik sendiri.",
    };
  }
  if (
    existing.status !== "menunggu_pic" &&
    existing.status !== "perlu_koreksi"
  ) {
    return {
      ok: false as const,
      error: "Pengajuan yang sudah diteruskan ke HRD/direkap tidak dapat dibatalkan.",
    };
  }

  const nextRiwayat: PenugasanRiwayatItem[] = [
    ...(existing.riwayat ?? []),
    {
      waktu: new Date().toISOString(),
      aktorId: session.user.id,
      aktorNama: session.user.name,
      aksi: "dibatalkan",
    },
  ];

  await db
    .update(pengajuanPenugasan)
    .set({
      status: "dibatalkan",
      riwayat: nextRiwayat,
      updatedAt: new Date(),
    })
    .where(eq(pengajuanPenugasan.id, id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "CANCEL_PENGAJUAN_PENUGASAN",
    entitasType: "pengajuan_penugasan",
    entitasId: id,
    detail: { kode: existing.kode },
  });

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  return { ok: true as const };
}

// ─── REKAP BULANAN GABUNGAN (LEMBUR + PENUGASAN) UNTUK HRD ───────────────────

export async function getCombinedMonthlyRekap(
  year: number,
  month: number,
): Promise<{
  year: number;
  month: number;
  perUser: CombinedRekapUserRow[];
  details: CombinedRekapDetailItem[];
}> {
  await requireAnyCapability(["lembur:approve", "cuti:approve"]);

  const monthStr = String(month).padStart(2, "0");
  const startIso = `${year}-${monthStr}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const endIso = `${year}-${monthStr}-${String(lastDay).padStart(2, "0")}`;

  const [lemburRows, penugasanRows] = await Promise.all([
    db
      .select({
        id: pengajuanLembur.id,
        userId: pengajuanLembur.userId,
        tanggal: pengajuanLembur.tanggal,
        jamMulai: pengajuanLembur.jamMulai,
        jamSelesai: pengajuanLembur.jamSelesai,
        durasiMenit: pengajuanLembur.durasiMenit,
        alasan: pengajuanLembur.alasan,
        approvedBy: pengajuanLembur.approvedBy,
        approvedAt: pengajuanLembur.approvedAt,
      })
      .from(pengajuanLembur)
      .where(
        and(
          eq(pengajuanLembur.status, "disetujui"),
          gte(pengajuanLembur.tanggal, startIso),
          lte(pengajuanLembur.tanggal, endIso),
        ),
      )
      .orderBy(asc(pengajuanLembur.tanggal), asc(pengajuanLembur.jamMulai)),
    db
      .select()
      .from(pengajuanPenugasan)
      .where(
        and(
          eq(pengajuanPenugasan.status, "direkap"),
          gte(pengajuanPenugasan.tanggal, startIso),
          lte(pengajuanPenugasan.tanggal, endIso),
        ),
      )
      .orderBy(asc(pengajuanPenugasan.tanggal), asc(pengajuanPenugasan.jamMulai)),
  ]);

  const userIds = new Set<string>();
  for (const l of lemburRows) {
    userIds.add(l.userId);
    if (l.approvedBy) userIds.add(l.approvedBy);
  }
  for (const p of penugasanRows) {
    userIds.add(p.userId);
    if (p.picReviewedBy) userIds.add(p.picReviewedBy);
    if (p.hrdApprovedBy) userIds.add(p.hrdApprovedBy);
  }

  const userMap = new Map<string, { nama: string; jabatan: string | null }>();
  if (userIds.size > 0) {
    const uRows = await db
      .select({
        id: users.id,
        namaLengkap: users.namaLengkap,
        jabatan: users.jabatan,
      })
      .from(users)
      .where(inArray(users.id, [...userIds]));
    for (const u of uRows) {
      userMap.set(u.id, { nama: u.namaLengkap, jabatan: u.jabatan });
    }
  }

  const perUserMap = new Map<string, CombinedRekapUserRow>();
  const ensureUser = (uid: string) => {
    let row = perUserMap.get(uid);
    if (!row) {
      row = {
        userId: uid,
        namaUser: userMap.get(uid)?.nama ?? "Karyawan",
        jabatanUser: userMap.get(uid)?.jabatan ?? null,
        jumlahLembur: 0,
        menitLembur: 0,
        jumlahPengawasUjian: 0,
        jumlahAdminJaga: 0,
        jumlahLainnya: 0,
        totalPenugasan: 0,
        menitPenugasan: 0,
        totalMenitGabungan: 0,
      };
      perUserMap.set(uid, row);
    }
    return row;
  };

  const details: CombinedRekapDetailItem[] = [];

  for (const l of lemburRows) {
    const u = ensureUser(l.userId);
    u.jumlahLembur += 1;
    u.menitLembur += l.durasiMenit;
    u.totalMenitGabungan += l.durasiMenit;

    details.push({
      id: l.id,
      kategori: "lembur",
      kode: `LMB-${l.tanggal.slice(0, 7).replace("-", "")}`,
      userId: l.userId,
      namaUser: u.namaUser,
      jabatanUser: u.jabatanUser,
      tanggal: l.tanggal,
      jamMulai: l.jamMulai,
      jamSelesai: l.jamSelesai,
      durasiMenit: l.durasiMenit,
      program: null,
      namaKelas: null,
      judulKegiatan: l.alasan,
      isTukarJadwal: false,
      penggantiDariNama: null,
      keterangan: null,
      picNama: null,
      hrdNama: l.approvedBy ? (userMap.get(l.approvedBy)?.nama ?? null) : null,
      approvedAt: l.approvedAt,
    });
  }

  for (const p of penugasanRows) {
    const u = ensureUser(p.userId);
    if (p.jenis === "pengawas_ujian") u.jumlahPengawasUjian += 1;
    else if (p.jenis === "admin_jaga") u.jumlahAdminJaga += 1;
    else u.jumlahLainnya += 1;
    u.totalPenugasan += 1;
    u.menitPenugasan += p.durasiMenit;
    u.totalMenitGabungan += p.durasiMenit;

    details.push({
      id: p.id,
      kategori: p.jenis,
      kode: p.kode,
      userId: p.userId,
      namaUser: u.namaUser,
      jabatanUser: u.jabatanUser,
      tanggal: p.tanggal,
      jamMulai: p.jamMulai,
      jamSelesai: p.jamSelesai,
      durasiMenit: p.durasiMenit,
      program: p.program,
      namaKelas: p.namaKelas,
      judulKegiatan: p.judulKegiatan,
      isTukarJadwal: p.isTukarJadwal,
      penggantiDariNama: p.penggantiDariNama,
      keterangan: p.keterangan,
      picNama: p.picReviewedBy
        ? (userMap.get(p.picReviewedBy)?.nama ?? null)
        : null,
      hrdNama: p.hrdApprovedBy
        ? (userMap.get(p.hrdApprovedBy)?.nama ?? null)
        : null,
      approvedAt: p.hrdApprovedAt,
    });
  }

  details.sort((a, b) => {
    if (a.tanggal !== b.tanggal) return a.tanggal.localeCompare(b.tanggal);
    return a.jamMulai.localeCompare(b.jamMulai);
  });

  const perUser = [...perUserMap.values()].sort(
    (a, b) => b.totalMenitGabungan - a.totalMenitGabungan,
  );

  return { year, month, perUser, details };
}
