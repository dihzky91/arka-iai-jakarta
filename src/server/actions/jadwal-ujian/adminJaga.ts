"use server";

import { asc, desc, eq, sql, and, gte, lte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { nanoid } from "nanoid";
import { db } from "@/server/db";
import { writeAuditLog } from "@/server/lib/audit";
import { getEffectivePengawasInfo } from "@/server/lib/pengawas-name";
import { adminJaga, jadwalUjian, kelasUjian, pengawas, auditLog, users } from "@/server/db/schema";
import { requirePermission } from "@/server/actions/auth";
import {
  syncAdminJagaEvent,
  removeAdminJagaEvent,
} from "@/server/actions/calendar";
import { notifyPenugasanPengawas } from "@/server/actions/notifications";
import {
  adminJagaAssignSchema,
  type AdminJagaAssignInput,
  type AdminJagaFilter,
} from "@/lib/validators/jadwalUjian.schema";

export type AdminJagaRow = {
  id: string;
  ujianId: string;
  pengawasId: string;
  namaPengawas: string;
  catatan: string | null;
  konflik: boolean;
  tanggalUjian: string;
  jamMulai: string;
  jamSelesai: string;
  namaKelas: string;
  program: string;
  mataPelajaran: string[];
  createdAt: Date;
};

export type BebanAdminJagaRow = {
  pengawasId: string;
  namaPengawas: string;
  jumlah: number;
  jumlahKonflik: number;
};

export async function listAdminJagaByUjian(ujianId: string): Promise<AdminJagaRow[]> {
  await requirePermission("jadwalUjian", "view");
  const rows = await db
    .select({
      id: adminJaga.id,
      ujianId: adminJaga.ujianId,
      pengawasId: adminJaga.pengawasId,
      namaPengawas: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as("nama_pengawas"),
      catatan: adminJaga.catatan,
      konflik: adminJaga.konflik,
      tanggalUjian: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
      namaKelas: kelasUjian.namaKelas,
      program: kelasUjian.program,
      mataPelajaran: jadwalUjian.mataPelajaran,
      createdAt: adminJaga.createdAt,
    })
    .from(adminJaga)
    .leftJoin(pengawas, eq(adminJaga.pengawasId, pengawas.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .leftJoin(jadwalUjian, eq(adminJaga.ujianId, jadwalUjian.id))
    .leftJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .where(eq(adminJaga.ujianId, ujianId))
    .orderBy(asc(sql`coalesce(${users.namaLengkap}, ${pengawas.nama})`));
  return rows as AdminJagaRow[];
}

export async function listAllAdminJaga(filter: AdminJagaFilter = {}): Promise<AdminJagaRow[]> {
  await requirePermission("jadwalUjian", "view");
  const conditions = [];
  if (filter.pengawasId) conditions.push(eq(adminJaga.pengawasId, filter.pengawasId));
  if (filter.tanggalMulai) conditions.push(gte(jadwalUjian.tanggalUjian, filter.tanggalMulai));
  if (filter.tanggalSelesai) conditions.push(lte(jadwalUjian.tanggalUjian, filter.tanggalSelesai));

  const rows = await db
    .select({
      id: adminJaga.id,
      ujianId: adminJaga.ujianId,
      pengawasId: adminJaga.pengawasId,
      namaPengawas: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as("nama_pengawas"),
      catatan: adminJaga.catatan,
      konflik: adminJaga.konflik,
      tanggalUjian: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
      namaKelas: kelasUjian.namaKelas,
      program: kelasUjian.program,
      mataPelajaran: jadwalUjian.mataPelajaran,
      createdAt: adminJaga.createdAt,
    })
    .from(adminJaga)
    .leftJoin(pengawas, eq(adminJaga.pengawasId, pengawas.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .leftJoin(jadwalUjian, eq(adminJaga.ujianId, jadwalUjian.id))
    .leftJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      desc(jadwalUjian.tanggalUjian),
      asc(jadwalUjian.jamMulai),
      asc(sql`coalesce(${users.namaLengkap}, ${pengawas.nama})`),
    );
  return rows as AdminJagaRow[];
}

export async function getBebanAdminJaga(): Promise<BebanAdminJagaRow[]> {
  await requirePermission("jadwalUjian", "view");
  const rows = await db
    .select({
      pengawasId: adminJaga.pengawasId,
      namaPengawas: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as("nama_pengawas"),
      jumlah: sql<number>`count(*)::int`,
      jumlahKonflik: sql<number>`count(*) filter (where ${adminJaga.konflik} = true)::int`,
    })
    .from(adminJaga)
    .leftJoin(pengawas, eq(adminJaga.pengawasId, pengawas.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .groupBy(adminJaga.pengawasId, pengawas.nama, users.namaLengkap)
    .orderBy(desc(sql`count(*)`));
  return rows as BebanAdminJagaRow[];
}

export async function assignAdminJaga(
  data: AdminJagaAssignInput & { tanggalUjian: string; jamMulai: string; jamSelesai: string },
) {
  const parsed = adminJagaAssignSchema.parse(data);
  const session = await requirePermission("jadwalUjian", "manage");

  const existing = await db
    .select({
      ujianId: adminJaga.ujianId,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
    })
    .from(adminJaga)
    .leftJoin(jadwalUjian, eq(adminJaga.ujianId, jadwalUjian.id))
    .where(and(eq(adminJaga.pengawasId, parsed.pengawasId), eq(jadwalUjian.tanggalUjian, data.tanggalUjian)));

  const konflik = existing.some((e) => {
    if (e.ujianId === parsed.ujianId) return false;
    if (!e.jamMulai || !e.jamSelesai) return false;
    return data.jamMulai < e.jamSelesai && data.jamSelesai > e.jamMulai;
  });

  const id = nanoid();
  await db
    .insert(adminJaga)
    .values({
      id,
      ujianId: parsed.ujianId,
      pengawasId: parsed.pengawasId,
      catatan: parsed.catatan || null,
      konflik,
    })
    .onConflictDoUpdate({
      target: [adminJaga.ujianId, adminJaga.pengawasId],
      set: { catatan: parsed.catatan || null, konflik },
    });

  await writeAuditLog({
    userId: session.user.id,
    aksi: "ASSIGN_ADMIN_JAGA",
    entitasType: "admin_jaga",
    entitasId: parsed.ujianId,
    detail: { pengawasId: parsed.pengawasId, konflik },
  });

  // Sync to calendar & notify linked user
  const [ajUjian] = await db
    .select({
      mataPelajaran: jadwalUjian.mataPelajaran,
      namaKelas: kelasUjian.namaKelas,
    })
    .from(jadwalUjian)
    .leftJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .where(eq(jadwalUjian.id, parsed.ujianId));
  const ajInfo = await getEffectivePengawasInfo(parsed.pengawasId);
  if (ajUjian && ajInfo) {
    await syncAdminJagaEvent(
      id,
      ajInfo.nama,
      ajUjian.mataPelajaran,
      ajUjian.namaKelas ?? "",
      data.tanggalUjian,
      data.jamMulai,
      data.jamSelesai,
      ajInfo.userId,
    );
    if (ajInfo.userId) {
      await notifyPenugasanPengawas({
        userId: ajInfo.userId,
        action: "assigned",
        role: "admin_jaga",
        mataPelajaran: ajUjian.mataPelajaran,
        namaKelas: ajUjian.namaKelas ?? "",
        tanggal: data.tanggalUjian,
        jamMulai: data.jamMulai,
        jamSelesai: data.jamSelesai,
        entitasType: "jadwal_ujian",
        entitasId: parsed.ujianId,
      });
    }
  }

  revalidatePath("/jadwal-ujian");
  revalidatePath(`/jadwal-ujian/${parsed.ujianId}`);
  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  return { ok: true as const, konflik };
}

export async function unassignAdminJaga(id: string) {
  const session = await requirePermission("jadwalUjian", "manage");

  const rows = await db
    .select({
      pengawasId: adminJaga.pengawasId,
      ujianId: adminJaga.ujianId,
      mataPelajaran: jadwalUjian.mataPelajaran,
      tanggalUjian: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
      namaKelas: kelasUjian.namaKelas,
    })
    .from(adminJaga)
    .leftJoin(jadwalUjian, eq(adminJaga.ujianId, jadwalUjian.id))
    .leftJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .where(eq(adminJaga.id, id));
  if (!rows[0]) return { ok: false as const, error: "Admin jaga tidak ditemukan." };

  const ajInfo = await getEffectivePengawasInfo(rows[0].pengawasId);

  await removeAdminJagaEvent(id);
  await db.delete(adminJaga).where(eq(adminJaga.id, id));

  if (ajInfo?.userId && rows[0].tanggalUjian) {
    await notifyPenugasanPengawas({
      userId: ajInfo.userId,
      action: "unassigned",
      role: "admin_jaga",
      mataPelajaran: rows[0].mataPelajaran ?? [],
      namaKelas: rows[0].namaKelas ?? "",
      tanggal: rows[0].tanggalUjian,
      jamMulai: rows[0].jamMulai,
      jamSelesai: rows[0].jamSelesai,
      entitasType: "jadwal_ujian",
      entitasId: rows[0].ujianId,
    });
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UNASSIGN_ADMIN_JAGA",
    entitasType: "admin_jaga",
    entitasId: rows[0].ujianId,
    detail: { pengawasId: rows[0].pengawasId },
  });

  revalidatePath("/jadwal-ujian");
  revalidatePath(`/jadwal-ujian/${rows[0].ujianId}`);
  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  return { ok: true as const };
}
