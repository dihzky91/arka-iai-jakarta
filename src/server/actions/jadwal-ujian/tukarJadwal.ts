"use server";

import { and, asc, desc, eq, gte, inArray, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import {
  jadwalAdminJaga,
  jadwalUjian,
  kelasUjian,
  pengawas,
  penugasanPengawas,
  systemSettings,
  tukarJadwalRequests,
  users,
} from "@/server/db/schema";
import {
  getCurrentUserAccess,
  requirePermission,
  requireSession,
} from "@/server/actions/auth";
import {
  buildNotificationEventKey,
  emitNotification,
  emitNotificationBulk,
  revalidateNotificationPaths,
} from "@/server/lib/notifications";
import { writeAuditLog } from "@/server/lib/audit";
import { getTodayIsoInJakarta } from "@/lib/utils";

export type TukarJadwalTipe = "admin_jaga" | "pengawas_ujian";
export type TukarJadwalStatus =
  | "menunggu_konfirmasi"
  | "disetujui"
  | "ditolak"
  | "dibatalkan";

export type ScheduleOption = {
  id: string;
  tipe: TukarJadwalTipe;
  tanggal: string;
  label: string;
  ownerUserId: string;
  ownerName: string;
};

export type UserSimpleOption = {
  id: string;
  namaLengkap: string;
  jabatan: string | null;
};

export type TukarJadwalRow = {
  id: string;
  tipe: TukarJadwalTipe;
  jadwalAsalId: string;
  jadwalAsalLabel: string;
  jadwalTujuanId: string | null;
  jadwalTujuanLabel: string | null;
  pemohonUserId: string;
  pemohonNama: string;
  targetUserId: string;
  targetNama: string;
  alasan: string | null;
  ccUserIds: string[];
  ccNames: string[];
  status: TukarJadwalStatus;
  responCatatan: string | null;
  respondedAt: string | null;
  createdAt: string;
};

async function resolveMandatoryCcUserIds(): Promise<string[]> {
  const [settings] = await db
    .select({ ids: systemSettings.tukarJadwalMandatoryCcUserIds })
    .from(systemSettings)
    .limit(1);

  if (settings?.ids && settings.ids.length > 0) {
    return settings.ids;
  }

  // Fallback otomatis ke akun bernama Lydia & Stevani jika belum dikonfigurasi di pengaturan
  const activeUsers = await db
    .select({ id: users.id, namaLengkap: users.namaLengkap })
    .from(users)
    .where(eq(users.isActive, true));

  return activeUsers
    .filter((u) => {
      const lower = u.namaLengkap.toLowerCase();
      return lower.includes("lydia") || lower.includes("stevani");
    })
    .map((u) => u.id);
}

export async function getTukarJadwalWorkspace() {
  const session = await requirePermission("jadwalUjian", "view");
  const access = await getCurrentUserAccess();
  const canManageConfig = Boolean(
    access?.isSuperAdmin || access?.capabilities.includes("jadwal_ujian:configure"),
  );
  const today = getTodayIsoInJakarta();

  const [
    allActiveUsers,
    mandatoryCcIds,
    adminJagaRows,
    pengawasUjianRows,
    requestRows,
  ] = await Promise.all([
    db
      .select({
        id: users.id,
        namaLengkap: users.namaLengkap,
        jabatan: users.jabatan,
      })
      .from(users)
      .where(eq(users.isActive, true))
      .orderBy(asc(users.namaLengkap)),
    resolveMandatoryCcUserIds(),
    db
      .select({
        id: jadwalAdminJaga.id,
        tanggal: jadwalAdminJaga.tanggal,
        jamMulai: jadwalAdminJaga.jamMulai,
        jamSelesai: jadwalAdminJaga.jamSelesai,
        materi: jadwalAdminJaga.materi,
        kelasNama: kelasUjian.namaKelas,
        ownerUserId: pengawas.userId,
        ownerName: pengawas.nama,
      })
      .from(jadwalAdminJaga)
      .innerJoin(kelasUjian, eq(jadwalAdminJaga.kelasId, kelasUjian.id))
      .innerJoin(pengawas, eq(jadwalAdminJaga.pengawasId, pengawas.id))
      .where(gte(jadwalAdminJaga.tanggal, today))
      .orderBy(asc(jadwalAdminJaga.tanggal)),
    db
      .select({
        id: penugasanPengawas.id,
        tanggal: jadwalUjian.tanggalUjian,
        jamMulai: jadwalUjian.jamMulai,
        jamSelesai: jadwalUjian.jamSelesai,
        kelasNama: kelasUjian.namaKelas,
        ownerUserId: pengawas.userId,
        ownerName: pengawas.nama,
      })
      .from(penugasanPengawas)
      .innerJoin(jadwalUjian, eq(penugasanPengawas.ujianId, jadwalUjian.id))
      .innerJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
      .innerJoin(pengawas, eq(penugasanPengawas.pengawasId, pengawas.id))
      .where(gte(jadwalUjian.tanggalUjian, today))
      .orderBy(asc(jadwalUjian.tanggalUjian)),
    db
      .select()
      .from(tukarJadwalRequests)
      .orderBy(desc(tukarJadwalRequests.createdAt))
      .limit(100),
  ]);

  const userMap = new Map(allActiveUsers.map((u) => [u.id, u.namaLengkap]));

  const schedules: ScheduleOption[] = [
    ...adminJagaRows
      .filter((r): r is typeof r & { ownerUserId: string } => Boolean(r.ownerUserId))
      .map((r) => ({
        id: r.id,
        tipe: "admin_jaga" as const,
        tanggal: r.tanggal,
        label: `${r.tanggal} (${r.jamMulai}-${r.jamSelesai}) · ${r.kelasNama} — ${r.materi}`,
        ownerUserId: r.ownerUserId,
        ownerName: r.ownerName,
      })),
    ...pengawasUjianRows
      .filter((r): r is typeof r & { ownerUserId: string } => Boolean(r.ownerUserId))
      .map((r) => ({
        id: r.id,
        tipe: "pengawas_ujian" as const,
        tanggal: r.tanggal,
        label: `${r.tanggal} (${r.jamMulai}-${r.jamSelesai}) · Ujian ${r.kelasNama}`,
        ownerUserId: r.ownerUserId,
        ownerName: r.ownerName,
      })),
  ];

  // Filter daftar pengajuan: tampilkan semua untuk admin, atau yang melibatkan user (pemohon, target, CC)
  const visibleRequests: TukarJadwalRow[] = requestRows
    .filter((r) => {
      if (canManageConfig) return true;
      return (
        r.pemohonUserId === session.user.id ||
        r.targetUserId === session.user.id ||
        (r.ccUserIds ?? []).includes(session.user.id)
      );
    })
    .map((r) => ({
      id: r.id,
      tipe: r.tipe as TukarJadwalTipe,
      jadwalAsalId: r.jadwalAsalId,
      jadwalAsalLabel: r.jadwalAsalLabel,
      jadwalTujuanId: r.jadwalTujuanId,
      jadwalTujuanLabel: r.jadwalTujuanLabel,
      pemohonUserId: r.pemohonUserId,
      pemohonNama: userMap.get(r.pemohonUserId) ?? "User",
      targetUserId: r.targetUserId,
      targetNama: userMap.get(r.targetUserId) ?? "User",
      alasan: r.alasan,
      ccUserIds: r.ccUserIds ?? [],
      ccNames: (r.ccUserIds ?? []).map((id) => userMap.get(id) ?? id),
      status: r.status as TukarJadwalStatus,
      responCatatan: r.responCatatan,
      respondedAt: r.respondedAt ? r.respondedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    }));

  return {
    currentUserId: session.user.id,
    canManageConfig,
    users: allActiveUsers,
    mandatoryCcIds,
    schedules,
    requests: visibleRequests,
  };
}

const createSwapSchema = z.object({
  tipe: z.enum(["admin_jaga", "pengawas_ujian"]),
  jadwalAsalId: z.string().min(1, "Jadwal asal wajib dipilih"),
  jadwalAsalLabel: z.string().min(1).max(255),
  jadwalTujuanId: z.string().optional().nullable(),
  jadwalTujuanLabel: z.string().max(255).optional().nullable(),
  targetUserId: z.string().min(1, "Rekan pengganti wajib dipilih"),
  alasan: z.string().trim().max(500).optional(),
  ccUserIds: z.array(z.string().min(1)).max(30).optional().default([]),
});

export async function createTukarJadwalRequest(
  input: z.infer<typeof createSwapSchema>,
) {
  const session = await requirePermission("jadwalUjian", "view");
  const parsed = createSwapSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data tukar jadwal tidak valid.",
    };
  }

  const data = parsed.data;
  if (data.targetUserId === session.user.id) {
    return {
      ok: false as const,
      error: "Rekan pengganti tidak boleh diri sendiri.",
    };
  }

  const mandatoryCcIds = await resolveMandatoryCcUserIds();
  const mergedCcIds = Array.from(
    new Set([...mandatoryCcIds, ...(data.ccUserIds ?? [])]),
  );

  const created = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(tukarJadwalRequests)
      .values({
        tipe: data.tipe,
        jadwalAsalId: data.jadwalAsalId,
        jadwalAsalLabel: data.jadwalAsalLabel,
        jadwalTujuanId: data.jadwalTujuanId || null,
        jadwalTujuanLabel: data.jadwalTujuanLabel || null,
        pemohonUserId: session.user.id,
        targetUserId: data.targetUserId,
        alasan: data.alasan || null,
        ccUserIds: mergedCcIds,
        status: "menunggu_konfirmasi",
      })
      .returning();

    if (!inserted) return null;

    const [pemohonRow] = await tx
      .select({ namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, session.user.id))
      .limit(1);
    const pemohonNama = pemohonRow?.namaLengkap ?? "Rekan kerja";
    const tipeLabel =
      data.tipe === "admin_jaga" ? "Admin Jaga" : "Pengawas Ujian";

    await emitNotification(
      {
        userId: data.targetUserId,
        type: "system",
        title: `Permintaan Tukar Jadwal ${tipeLabel}`,
        message: `**${pemohonNama}** mengajak tukar jadwal **${tipeLabel}** (${data.jadwalAsalLabel}). Klik Setuju jika Anda sepakat agar jadwal otomatis berubah.`,
        entitasType: "tukar_jadwal",
        entitasId: inserted.id,
        eventKey: buildNotificationEventKey(
          "tukar-jadwal",
          inserted.id,
          "created-target",
        ),
        legacyAlwaysInApp: true,
      },
      tx,
    );

    const ccTargets = mergedCcIds.filter(
      (uid) => uid !== session.user.id && uid !== data.targetUserId,
    );
    if (ccTargets.length > 0) {
      const ccEventKey = buildNotificationEventKey(
        "tukar-jadwal",
        inserted.id,
        "created-cc",
      );
      await emitNotificationBulk(
        ccTargets.map((uid) => ({
          userId: uid,
          type: "system" as const,
          title: `CC: Pengajuan Tukar Jadwal ${tipeLabel}`,
          message: `**${pemohonNama}** mengajukan tukar jadwal **${tipeLabel}** (${data.jadwalAsalLabel}) — menunggu konfirmasi rekan pengganti.`,
          entitasType: "tukar_jadwal",
          entitasId: inserted.id,
          eventKey: ccEventKey,
          legacyAlwaysInApp: true,
        })),
        tx,
      );
    }

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "TUKAR_JADWAL_CREATED",
        entitasType: "tukar_jadwal",
        entitasId: inserted.id,
        detail: {
          tipe: data.tipe,
          targetUserId: data.targetUserId,
          ccUserIds: mergedCcIds,
        },
      },
      tx,
    );

    return inserted;
  });

  if (!created) {
    return { ok: false as const, error: "Gagal membuat pengajuan tukar jadwal." };
  }

  revalidatePath("/jadwal-ujian/tukar-jadwal");
  revalidateNotificationPaths();
  return { ok: true as const, id: created.id };
}

export async function respondTukarJadwalRequest(input: {
  id: string;
  action: "approve" | "reject";
  catatan?: string;
}) {
  const session = await requireSession();
  const txResult = await db.transaction(async (tx) => {
    const [req] = await tx
      .select()
      .from(tukarJadwalRequests)
      .where(eq(tukarJadwalRequests.id, input.id))
      .for("update");

    if (!req) {
      return {
        ok: false as const,
        error: "Pengajuan tukar jadwal tidak ditemukan.",
      };
    }
    if (req.status !== "menunggu_konfirmasi") {
      return {
        ok: false as const,
        error: "Pengajuan ini sudah diproses sebelumnya.",
      };
    }
    if (req.targetUserId !== session.user.id) {
      return {
        ok: false as const,
        error:
          "Hanya rekan pengganti yang dituju yang dapat menyetujui atau menolak.",
      };
    }

    const now = new Date();
    const nextStatus: TukarJadwalStatus =
      input.action === "approve" ? "disetujui" : "ditolak";

    if (input.action === "approve") {
      const pengawasRows = await tx
        .select({ id: pengawas.id, userId: pengawas.userId })
        .from(pengawas)
        .where(
          or(
            eq(pengawas.userId, req.pemohonUserId),
            eq(pengawas.userId, req.targetUserId),
          ),
        );
      const pemohonPengawas = pengawasRows.find(
        (p) => p.userId === req.pemohonUserId,
      );
      const targetPengawas = pengawasRows.find(
        (p) => p.userId === req.targetUserId,
      );

      if (!targetPengawas) {
        return {
          ok: false as const,
          error: "Akun Anda belum tertaut ke data Pengawas / Admin Jaga.",
        };
      }

      if (req.tipe === "admin_jaga") {
        await tx
          .update(jadwalAdminJaga)
          .set({ pengawasId: targetPengawas.id, updatedAt: now })
          .where(eq(jadwalAdminJaga.id, req.jadwalAsalId));

        if (req.jadwalTujuanId && pemohonPengawas) {
          await tx
            .update(jadwalAdminJaga)
            .set({ pengawasId: pemohonPengawas.id, updatedAt: now })
            .where(eq(jadwalAdminJaga.id, req.jadwalTujuanId));
        }
      } else {
        await tx
          .update(penugasanPengawas)
          .set({ pengawasId: targetPengawas.id })
          .where(eq(penugasanPengawas.id, req.jadwalAsalId));

        if (req.jadwalTujuanId && pemohonPengawas) {
          await tx
            .update(penugasanPengawas)
            .set({ pengawasId: pemohonPengawas.id })
            .where(eq(penugasanPengawas.id, req.jadwalTujuanId));
        }
      }
    }

    const [updatedReq] = await tx
      .update(tukarJadwalRequests)
      .set({
        status: nextStatus,
        responCatatan: input.catatan?.trim() || null,
        respondedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(tukarJadwalRequests.id, req.id),
          eq(tukarJadwalRequests.status, "menunggu_konfirmasi"),
        ),
      )
      .returning({ id: tukarJadwalRequests.id });

    if (!updatedReq) {
      return {
        ok: false as const,
        error: "Pengajuan ini sudah diproses sebelumnya.",
      };
    }

    const [targetRow] = await tx
      .select({ namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, session.user.id))
      .limit(1);
    const targetNama = targetRow?.namaLengkap ?? "Rekan pengganti";
    const tipeLabel =
      req.tipe === "admin_jaga" ? "Admin Jaga" : "Pengawas Ujian";

    const notifyIds = Array.from(
      new Set([req.pemohonUserId, ...(req.ccUserIds ?? [])]),
    ).filter((uid) => uid !== session.user.id);

    if (notifyIds.length > 0) {
      const respondedKey = buildNotificationEventKey(
        "tukar-jadwal",
        req.id,
        `responded-${input.action}`,
      );
      await emitNotificationBulk(
        notifyIds.map((uid) => ({
          userId: uid,
          type: "system" as const,
          title:
            input.action === "approve"
              ? `Tukar Jadwal ${tipeLabel} Disetujui`
              : `Tukar Jadwal ${tipeLabel} Ditolak`,
          message:
            input.action === "approve"
              ? `**${targetNama}** menyetujui tukar jadwal **${tipeLabel}** (${req.jadwalAsalLabel}). Jadwal di sistem sudah otomatis diperbarui.`
              : `**${targetNama}** menolak permintaan tukar jadwal **${tipeLabel}** (${req.jadwalAsalLabel}).`,
          entitasType: "tukar_jadwal",
          entitasId: req.id,
          eventKey: respondedKey,
          legacyAlwaysInApp: true,
        })),
        tx,
      );
    }

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi:
          input.action === "approve"
            ? "TUKAR_JADWAL_APPROVED"
            : "TUKAR_JADWAL_REJECTED",
        entitasType: "tukar_jadwal",
        entitasId: req.id,
        detail: {
          tipe: req.tipe,
          jadwalAsalId: req.jadwalAsalId,
          jadwalTujuanId: req.jadwalTujuanId,
        },
      },
      tx,
    );

    return { ok: true as const };
  });

  if (!txResult.ok) return txResult;

  revalidatePath("/jadwal-ujian/tukar-jadwal");
  revalidatePath("/jadwal-ujian");
  revalidatePath("/kalender");
  revalidateNotificationPaths();
  return { ok: true as const };
}

export async function updateTukarJadwalMandatoryCc(userIds: string[]) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();
  const canManage = Boolean(
    access?.isSuperAdmin || access?.capabilities.includes("jadwal_ujian:configure"),
  );
  if (!canManage) {
    return {
      ok: false as const,
      error: "Anda tidak memiliki izin mengubah CC mandatory tukar jadwal.",
    };
  }

  const cleaned = Array.from(new Set(userIds.filter(Boolean)));
  const [existing] = await db.select({ id: systemSettings.id }).from(systemSettings).limit(1);
  if (existing) {
    await db
      .update(systemSettings)
      .set({
        tukarJadwalMandatoryCcUserIds: cleaned,
        updatedAt: new Date(),
        updatedBy: session.user.id,
      })
      .where(eq(systemSettings.id, existing.id));
  } else {
    await db.insert(systemSettings).values({
      tukarJadwalMandatoryCcUserIds: cleaned,
      updatedBy: session.user.id,
    });
  }

  revalidatePath("/jadwal-ujian/tukar-jadwal");
  return { ok: true as const };
}
