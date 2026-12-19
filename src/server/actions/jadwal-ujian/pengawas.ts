"use server";

import { asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { nanoid } from "nanoid";
import { db } from "@/server/db";
import { writeAuditLog } from "@/server/lib/audit";
import {
  adminJaga,
  jadwalAdminJaga,
  kelasUjian,
  pengawas,
  penugasanPengawas,
  jadwalUjian,
  users,
} from "@/server/db/schema";
import { requirePermission } from "@/server/actions/auth";
import {
  syncAdminJagaEvent,
  syncJadwalAdminJagaEvent,
  syncPenugasanPengawasEvent,
} from "@/server/lib/calendar-sync";
import { getEffectivePengawasInfo } from "@/server/lib/pengawas-name";
import { getTodayIsoInJakarta } from "@/lib/utils";
import {
  pengawasCreateSchema,
  pengawasUpdateSchema,
  pengawasLinkUserSchema,
  type PengawasCreateInput,
  type PengawasUpdateInput,
  type PengawasLinkUserInput,
} from "@/lib/validators/jadwalUjian.schema";

export type PengawasRow = {
  id: string;
  nama: string;
  catatan: string | null;
  userId: string | null;
  userEmail: string | null;
  userNamaLengkap: string | null;
  jumlahTugas: number;
  createdAt: Date;
  updatedAt: Date;
};

export async function listPengawas(): Promise<PengawasRow[]> {
  await requirePermission("jadwalUjian", "view");
  const today = getTodayIsoInJakarta();
  const rows = await db
    .select({
      id: pengawas.id,
      nama: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as("nama"),
      catatan: pengawas.catatan,
      userId: pengawas.userId,
      userEmail: users.email,
      userNamaLengkap: users.namaLengkap,
      jumlahTugas: sql<number>`count(${penugasanPengawas.id}) filter (where ${jadwalUjian.tanggalUjian} >= ${today})::int`.as("jumlah_tugas"),
      createdAt: pengawas.createdAt,
      updatedAt: pengawas.updatedAt,
    })
    .from(pengawas)
    .leftJoin(penugasanPengawas, eq(penugasanPengawas.pengawasId, pengawas.id))
    .leftJoin(jadwalUjian, eq(penugasanPengawas.ujianId, jadwalUjian.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .groupBy(pengawas.id, users.email, users.namaLengkap)
    .orderBy(asc(sql`coalesce(${users.namaLengkap}, ${pengawas.nama})`));
  return rows as PengawasRow[];
}

export async function createPengawas(data: PengawasCreateInput) {
  const parsed = pengawasCreateSchema.parse(data);
  const session = await requirePermission("jadwalUjian", "manage");

  const id = nanoid();
  const rows = await db
    .insert(pengawas)
    .values({
      id,
      nama: parsed.nama,
      catatan: parsed.catatan || null,
    })
    .returning();
  const row = rows[0];
  if (!row) throw new Error("Gagal membuat pengawas");

  await writeAuditLog({
    userId: session.user.id,
    aksi: "CREATE_PENGAWAS",
    entitasType: "pengawas",
    entitasId: id,
    detail: { nama: parsed.nama },
  });

  revalidatePath("/jadwal-ujian/pengawas");
  return { ok: true as const, data: row };
}

export async function updatePengawas(data: PengawasUpdateInput) {
  const parsed = pengawasUpdateSchema.parse(data);
  const session = await requirePermission("jadwalUjian", "manage");

  const [current] = await db
    .select({ userId: pengawas.userId })
    .from(pengawas)
    .where(eq(pengawas.id, parsed.id));
  if (!current) return { ok: false as const, error: "Pengawas tidak ditemukan." };

  const rows = await db
    .update(pengawas)
    .set({
      // Nama pengawas yang terhubung ke akun mengikuti nama akun.
      ...(current.userId ? {} : { nama: parsed.nama }),
      catatan: parsed.catatan || null,
      updatedAt: new Date(),
    })
    .where(eq(pengawas.id, parsed.id))
    .returning();
  const row = rows[0];
  if (!row) return { ok: false as const, error: "Pengawas tidak ditemukan." };

  await resyncPengawasCalendarEvents(parsed.id);

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPDATE_PENGAWAS",
    entitasType: "pengawas",
    entitasId: parsed.id,
    detail: { nama: parsed.nama },
  });

  revalidatePath("/jadwal-ujian/pengawas");
  return { ok: true as const, data: row };
}

export async function deletePengawas(id: string) {
  const session = await requirePermission("jadwalUjian", "delete");

  const [countResult, adminJagaCountResult, jadwalAdminJagaCountResult] =
    await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(penugasanPengawas)
        .where(eq(penugasanPengawas.pengawasId, id)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(adminJaga)
        .where(eq(adminJaga.pengawasId, id)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(jadwalAdminJaga)
        .where(eq(jadwalAdminJaga.pengawasId, id)),
    ]);
  const count = countResult[0]?.count ?? 0;
  const adminJagaCount = adminJagaCountResult[0]?.count ?? 0;
  const jadwalAdminJagaCount = jadwalAdminJagaCountResult[0]?.count ?? 0;

  if (count > 0) {
    return {
      ok: false as const,
      error: `Tidak bisa dihapus: pengawas masih memiliki ${count} penugasan ujian aktif.`,
    };
  }
  if (adminJagaCount > 0) {
    return {
      ok: false as const,
      error: `Tidak bisa dihapus: pengawas masih memiliki ${adminJagaCount} penugasan admin jaga.`,
    };
  }
  if (jadwalAdminJagaCount > 0) {
    return {
      ok: false as const,
      error: `Tidak bisa dihapus: pengawas masih memiliki ${jadwalAdminJagaCount} jadwal admin jaga.`,
    };
  }

  await db.delete(pengawas).where(eq(pengawas.id, id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "DELETE_PENGAWAS",
    entitasType: "pengawas",
    entitasId: id,
    detail: null,
  });

  revalidatePath("/jadwal-ujian/pengawas");
  return { ok: true as const };
}

// ─── SINKRONISASI NAMA KE EVENT KALENDER ────────────────────────────────────

async function resyncPengawasCalendarEvents(pengawasId: string) {
  const info = await getEffectivePengawasInfo(pengawasId);
  if (!info) return;
  const { nama, userId } = info;

  const penugasanRows = await db
    .select({
      id: penugasanPengawas.id,
      mataPelajaran: jadwalUjian.mataPelajaran,
      namaKelas: kelasUjian.namaKelas,
      tanggalUjian: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
    })
    .from(penugasanPengawas)
    .leftJoin(jadwalUjian, eq(penugasanPengawas.ujianId, jadwalUjian.id))
    .leftJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .where(eq(penugasanPengawas.pengawasId, pengawasId));
  for (const row of penugasanRows) {
    if (!row.tanggalUjian) continue;
    await syncPenugasanPengawasEvent(
      row.id,
      nama,
      row.mataPelajaran ?? [],
      row.namaKelas ?? "",
      row.tanggalUjian,
      row.jamMulai ?? "",
      row.jamSelesai ?? "",
      userId,
    );
  }

  const adminJagaRows = await db
    .select({
      id: adminJaga.id,
      mataPelajaran: jadwalUjian.mataPelajaran,
      namaKelas: kelasUjian.namaKelas,
      tanggalUjian: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
    })
    .from(adminJaga)
    .leftJoin(jadwalUjian, eq(adminJaga.ujianId, jadwalUjian.id))
    .leftJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .where(eq(adminJaga.pengawasId, pengawasId));
  for (const row of adminJagaRows) {
    if (!row.tanggalUjian) continue;
    await syncAdminJagaEvent(
      row.id,
      nama,
      row.mataPelajaran ?? [],
      row.namaKelas ?? "",
      row.tanggalUjian,
      row.jamMulai ?? "",
      row.jamSelesai ?? "",
      userId,
    );
  }

  const jadwalRows = await db
    .select({
      id: jadwalAdminJaga.id,
      materi: jadwalAdminJaga.materi,
      namaKelas: kelasUjian.namaKelas,
      tanggal: jadwalAdminJaga.tanggal,
      jamMulai: jadwalAdminJaga.jamMulai,
      jamSelesai: jadwalAdminJaga.jamSelesai,
    })
    .from(jadwalAdminJaga)
    .leftJoin(kelasUjian, eq(jadwalAdminJaga.kelasId, kelasUjian.id))
    .where(eq(jadwalAdminJaga.pengawasId, pengawasId));
  for (const row of jadwalRows) {
    await syncJadwalAdminJagaEvent(
      row.id,
      nama,
      row.namaKelas ?? "",
      row.tanggal,
      row.jamMulai,
      row.jamSelesai,
      row.materi,
      userId,
    );
  }
}

// ─── LINK / UNLINK KE AKUN USER ──────────────────────────────────────────────

export async function linkPengawasToUser(data: PengawasLinkUserInput) {
  const parsed = pengawasLinkUserSchema.parse(data);
  const session = await requirePermission("jadwalUjian", "manage");

  // Pastikan pengawas ada
  const [existing] = await db
    .select({ id: pengawas.id, nama: pengawas.nama, userId: pengawas.userId })
    .from(pengawas)
    .where(eq(pengawas.id, parsed.pengawasId));
  if (!existing) return { ok: false as const, error: "Pengawas tidak ditemukan." };
  if (existing.userId && existing.userId !== parsed.userId) {
    return {
      ok: false as const,
      error: "Pengawas ini sudah terhubung ke akun lain. Lepas koneksi terlebih dahulu.",
    };
  }

  // Pastikan user ada, aktif, dan ambil namanya
  const [targetUser] = await db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.id, parsed.userId));
  if (!targetUser) return { ok: false as const, error: "User tidak ditemukan." };
  if (!targetUser.isActive) {
    return { ok: false as const, error: "User tidak aktif sehingga tidak bisa dihubungkan." };
  }

  // Cek apakah user sudah di-link ke pengawas lain
  const [alreadyLinked] = await db
    .select({ id: pengawas.id, nama: pengawas.nama })
    .from(pengawas)
    .where(eq(pengawas.userId, parsed.userId));
  if (alreadyLinked && alreadyLinked.id !== parsed.pengawasId) {
    return {
      ok: false as const,
      error: `Akun ini sudah terhubung ke pengawas "${alreadyLinked.nama}". Putuskan koneksi dulu.`,
    };
  }

  // Update nama pengawas sinkron dari namaLengkap user, simpan link
  await db
    .update(pengawas)
    .set({
      userId: parsed.userId,
      nama: targetUser.namaLengkap,
      updatedAt: new Date(),
    })
    .where(eq(pengawas.id, parsed.pengawasId));

  await resyncPengawasCalendarEvents(parsed.pengawasId);

  await writeAuditLog({
    userId: session.user.id,
    aksi: "LINK_PENGAWAS_USER",
    entitasType: "pengawas",
    entitasId: parsed.pengawasId,
    detail: { linkedUserId: parsed.userId, userEmail: targetUser.email },
  });

  revalidatePath("/jadwal-ujian/pengawas");
  revalidatePath("/jadwal-ujian");
  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  return { ok: true as const, userNama: targetUser.namaLengkap };
}

export async function unlinkPengawasUser(pengawasId: string) {
  const session = await requirePermission("jadwalUjian", "manage");
  if (!pengawasId) return { ok: false as const, error: "Pengawas tidak valid." };

  const [existing] = await db
    .select({ id: pengawas.id, userId: pengawas.userId })
    .from(pengawas)
    .where(eq(pengawas.id, pengawasId));
  if (!existing) return { ok: false as const, error: "Pengawas tidak ditemukan." };
  if (!existing.userId) return { ok: false as const, error: "Pengawas ini belum terhubung ke akun manapun." };

  await db
    .update(pengawas)
    .set({ userId: null, updatedAt: new Date() })
    .where(eq(pengawas.id, pengawasId));

  await resyncPengawasCalendarEvents(pengawasId);

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UNLINK_PENGAWAS_USER",
    entitasType: "pengawas",
    entitasId: pengawasId,
    detail: { unlinkedUserId: existing.userId },
  });

  revalidatePath("/jadwal-ujian/pengawas");
  revalidatePath("/jadwal-ujian");
  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  return { ok: true as const };
}

// ─── SEARCH USERS (untuk dropdown link) ──────────────────────────────────────

export async function searchUsersForPengawas(query: string) {
  await requirePermission("jadwalUjian", "manage");
  if (!query || query.trim().length < 2) return [];

  const escaped = query
    .trim()
    .toLowerCase()
    .replace(/[\\%_]/g, (char) => `\\${char}`);
  const q = `%${escaped}%`;
  const rows = await db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      jabatan: users.jabatan,
      // Cek apakah sudah di-link ke pengawas lain
      linkedPengawasId: pengawas.id,
      linkedPengawasNama: pengawas.nama,
    })
    .from(users)
    .leftJoin(pengawas, eq(pengawas.userId, users.id))
    .where(
      sql`(lower(${users.namaLengkap}) like ${q} or lower(${users.email}) like ${q})
          and ${users.isActive} = true`
    )
    .orderBy(asc(users.namaLengkap))
    .limit(20);

  return rows;
}
