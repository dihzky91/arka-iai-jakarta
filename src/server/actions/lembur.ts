"use server";

import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { revalidatePath, updateTag } from "next/cache";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { z } from "zod";
import { db } from "@/server/db";
import { pengajuanLembur, users } from "@/server/db/schema";
import {
  getCurrentUserAccess,
  requireAnyCapability,
  requireSession,
} from "@/server/actions/auth";
import { writeAuditLog } from "@/server/lib/audit";
import { calculateOvertimeMinutes } from "@/lib/absensi-utils";
import { getMonthRangeInJakarta } from "@/lib/utils";

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const createLemburSchema = z.object({
  tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal YYYY-MM-DD"),
  jamMulai: z.string().regex(timeRegex, "Format jam mulai HH:mm"),
  jamSelesai: z.string().regex(timeRegex, "Format jam selesai HH:mm"),
  alasan: z.string().trim().min(5, "Alasan/pekerjaan lembur minimal 5 karakter").max(500),
});

export type LemburRow = {
  id: string;
  userId: string;
  namaUser: string | null;
  tanggal: string;
  jamMulai: string;
  jamSelesai: string;
  durasiMenit: number;
  alasan: string;
  status: "diajukan" | "disetujui" | "ditolak" | "dibatalkan";
  approvedBy: string | null;
  approvedAt: Date | null;
  rejectedReason: string | null;
  createdAt: Date;
};

export type LemburRekapUser = {
  userId: string;
  namaUser: string;
  jumlahHari: number;
  totalMenit: number;
};

async function canCreateLembur(): Promise<boolean> {
  const access = await getCurrentUserAccess();
  return Boolean(
    access?.isSuperAdmin ||
      access?.capabilities.includes("lembur:create"),
  );
}

async function canApproveLembur(): Promise<boolean> {
  const access = await getCurrentUserAccess();
  return Boolean(
    access?.isSuperAdmin ||
      access?.capabilities.includes("lembur:approve") ||
      access?.capabilities.includes("cuti:approve"),
  );
}

export async function listPengajuanLembur(opts?: {
  scope?: "mine" | "all";
  status?: string;
  tanggalMulai?: string;
  tanggalSelesai?: string;
}) {
  const session = await requireAnyCapability([
    "lembur:view",
    "lembur:create",
    "lembur:approve",
  ]);
  const isApprover = await canApproveLembur();

  const conditions = [];
  if (opts?.scope === "mine" || !isApprover) {
    conditions.push(eq(pengajuanLembur.userId, session.user.id));
  }
  if (opts?.status && opts.status !== "all") {
    conditions.push(
      eq(
        pengajuanLembur.status,
        opts.status as "diajukan" | "disetujui" | "ditolak" | "dibatalkan",
      ),
    );
  }
  if (opts?.tanggalMulai) {
    conditions.push(gte(pengajuanLembur.tanggal, opts.tanggalMulai));
  }
  if (opts?.tanggalSelesai) {
    conditions.push(lte(pengajuanLembur.tanggal, opts.tanggalSelesai));
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db
    .select({
      id: pengajuanLembur.id,
      userId: pengajuanLembur.userId,
      namaUser: users.namaLengkap,
      tanggal: pengajuanLembur.tanggal,
      jamMulai: pengajuanLembur.jamMulai,
      jamSelesai: pengajuanLembur.jamSelesai,
      durasiMenit: pengajuanLembur.durasiMenit,
      alasan: pengajuanLembur.alasan,
      status: pengajuanLembur.status,
      approvedBy: pengajuanLembur.approvedBy,
      approvedAt: pengajuanLembur.approvedAt,
      rejectedReason: pengajuanLembur.rejectedReason,
      createdAt: pengajuanLembur.createdAt,
    })
    .from(pengajuanLembur)
    .leftJoin(users, eq(pengajuanLembur.userId, users.id))
    .where(where)
    .orderBy(desc(pengajuanLembur.tanggal), desc(pengajuanLembur.createdAt))
    .limit(200);

  return {
    rows: rows as LemburRow[],
    isApprover,
  };
}

export async function getLemburSummary(monthStart?: string, monthEnd?: string) {
  const session = await requireAnyCapability([
    "lembur:view",
    "lembur:create",
    "lembur:approve",
  ]);
  const isApprover = await canApproveLembur();
  const range = getMonthRangeInJakarta();
  const start = monthStart ?? range.start;
  const end = monthEnd ?? range.end;

  const baseConditions = [
    gte(pengajuanLembur.tanggal, start),
    lte(pengajuanLembur.tanggal, end),
  ];
  if (!isApprover) {
    baseConditions.push(eq(pengajuanLembur.userId, session.user.id));
  }

  const rows = await db
    .select({
      userId: pengajuanLembur.userId,
      namaUser: users.namaLengkap,
      status: pengajuanLembur.status,
      durasiMenit: pengajuanLembur.durasiMenit,
    })
    .from(pengajuanLembur)
    .leftJoin(users, eq(pengajuanLembur.userId, users.id))
    .where(and(...baseConditions));

  let pendingCount = 0;
  let approvedCount = 0;
  let totalApprovedMenit = 0;
  const rekapMap = new Map<string, LemburRekapUser>();

  for (const r of rows) {
    if (r.status === "diajukan") pendingCount++;
    if (r.status === "disetujui") {
      approvedCount++;
      totalApprovedMenit += r.durasiMenit;
      const prev = rekapMap.get(r.userId);
      if (prev) {
        prev.jumlahHari += 1;
        prev.totalMenit += r.durasiMenit;
      } else {
        rekapMap.set(r.userId, {
          userId: r.userId,
          namaUser: r.namaUser ?? "Karyawan",
          jumlahHari: 1,
          totalMenit: r.durasiMenit,
        });
      }
    }
  }

  return {
    pendingCount,
    approvedCount,
    totalApprovedMenit,
    rekapPerUser: [...rekapMap.values()].sort(
      (a, b) => b.totalMenit - a.totalMenit,
    ),
  };
}

export async function createPengajuanLembur(
  input: z.infer<typeof createLemburSchema>,
) {
  const session = await requireSession();
  if (!(await canCreateLembur())) {
    return {
      ok: false as const,
      error: "Anda tidak memiliki izin membuat pengajuan lembur.",
    };
  }
  const parsed = createLemburSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data pengajuan lembur tidak valid.",
    };
  }

  const { tanggal, jamMulai, jamSelesai, alasan } = parsed.data;
  const durasiMenit = calculateOvertimeMinutes(jamMulai, jamSelesai);
  if (durasiMenit < 15) {
    return {
      ok: false as const,
      error: "Durasi lembur minimal 15 menit dan jam selesai harus setelah jam mulai.",
    };
  }

  const id = crypto.randomUUID();
  await db.insert(pengajuanLembur).values({
    id,
    userId: session.user.id,
    tanggal,
    jamMulai,
    jamSelesai,
    durasiMenit,
    alasan,
    status: "diajukan",
  });

  await writeAuditLog({
    userId: session.user.id,
    aksi: "LEMBUR_CREATED",
    entitasType: "pengajuan_lembur",
    entitasId: id,
    detail: { tanggal, jamMulai, jamSelesai, durasiMenit },
  });

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  return { ok: true as const, id };
}

export async function approvePengajuanLembur(id: string) {
  const session = await requireSession();
  if (!(await canApproveLembur())) {
    return {
      ok: false as const,
      error: "Anda tidak memiliki izin menyetujui lembur.",
    };
  }

  const [existing] = await db
    .select()
    .from(pengajuanLembur)
    .where(eq(pengajuanLembur.id, id))
    .limit(1);

  if (!existing) {
    return { ok: false as const, error: "Pengajuan lembur tidak ditemukan." };
  }
  if (existing.status !== "diajukan") {
    return {
      ok: false as const,
      error: "Pengajuan lembur sudah diproses sebelumnya.",
    };
  }

  await db
    .update(pengajuanLembur)
    .set({
      status: "disetujui",
      approvedBy: session.user.id,
      approvedAt: new Date(),
      rejectedReason: null,
      updatedAt: new Date(),
    })
    .where(eq(pengajuanLembur.id, id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "LEMBUR_APPROVED",
    entitasType: "pengajuan_lembur",
    entitasId: id,
    detail: { targetUserId: existing.userId, tanggal: existing.tanggal },
  });

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  return { ok: true as const };
}

export async function rejectPengajuanLembur(id: string, reason: string) {
  const session = await requireSession();
  if (!(await canApproveLembur())) {
    return {
      ok: false as const,
      error: "Anda tidak memiliki izin menolak lembur.",
    };
  }

  const trimmedReason = reason.trim();
  if (trimmedReason.length < 3) {
    return {
      ok: false as const,
      error: "Alasan penolakan wajib diisi minimal 3 karakter.",
    };
  }

  const [existing] = await db
    .select()
    .from(pengajuanLembur)
    .where(eq(pengajuanLembur.id, id))
    .limit(1);

  if (!existing) {
    return { ok: false as const, error: "Pengajuan lembur tidak ditemukan." };
  }
  if (existing.status !== "diajukan") {
    return {
      ok: false as const,
      error: "Pengajuan lembur sudah diproses sebelumnya.",
    };
  }

  await db
    .update(pengajuanLembur)
    .set({
      status: "ditolak",
      approvedBy: session.user.id,
      approvedAt: new Date(),
      rejectedReason: trimmedReason,
      updatedAt: new Date(),
    })
    .where(eq(pengajuanLembur.id, id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "LEMBUR_REJECTED",
    entitasType: "pengajuan_lembur",
    entitasId: id,
    detail: {
      targetUserId: existing.userId,
      tanggal: existing.tanggal,
      reason: trimmedReason,
    },
  });

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  return { ok: true as const };
}

export async function cancelPengajuanLembur(id: string) {
  const session = await requireSession();
  const [existing] = await db
    .select()
    .from(pengajuanLembur)
    .where(eq(pengajuanLembur.id, id))
    .limit(1);

  if (!existing) {
    return { ok: false as const, error: "Pengajuan lembur tidak ditemukan." };
  }
  if (existing.userId !== session.user.id) {
    return {
      ok: false as const,
      error: "Anda hanya dapat membatalkan pengajuan milik sendiri.",
    };
  }
  if (existing.status !== "diajukan") {
    return {
      ok: false as const,
      error: "Hanya pengajuan yang masih menunggu yang bisa dibatalkan.",
    };
  }

  await db
    .update(pengajuanLembur)
    .set({
      status: "dibatalkan",
      updatedAt: new Date(),
    })
    .where(eq(pengajuanLembur.id, id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "LEMBUR_CANCELLED",
    entitasType: "pengajuan_lembur",
    entitasId: id,
  });

  revalidatePath("/lembur");

  updateTag(DASHBOARD_TAGS.agenda);
  return { ok: true as const };
}
