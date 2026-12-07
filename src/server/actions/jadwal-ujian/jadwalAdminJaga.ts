"use server";

import { asc, desc, eq, sql, and, gte, lte, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { nanoid } from "nanoid";
import { db } from "@/server/db";
import { writeAuditLog } from "@/server/lib/audit";
import {
  getEffectivePengawasInfo,
  getEffectivePengawasInfoMap,
} from "@/server/lib/pengawas-name";
import { jadwalAdminJaga, kelasUjian, pengawas, auditLog, users } from "@/server/db/schema";
import { requirePermission } from "@/server/actions/auth";
import {
  syncJadwalAdminJagaEvent,
  removeJadwalAdminJagaEvent,
} from "@/server/actions/calendar";
import { notifyPenugasanPengawas } from "@/server/actions/notifications";
import {
  jadwalAdminJagaCreateSchema,
  jadwalAdminJagaUpdateSchema,
  type JadwalAdminJagaCreateInput,
  type JadwalAdminJagaUpdateInput,
  type JadwalAdminJagaFilter,
} from "@/lib/validators/jadwalUjian.schema";

export type JadwalAdminJagaRow = {
  id: string;
  kelasId: string;
  namaKelas: string;
  program: string;
  tanggal: string;
  jamMulai: string | null;
  jamSelesai: string | null;
  materi: string;
  pengawasId: string;
  namaPengawas: string;
  catatan: string | null;
  createdAt: Date;
};

export type BebanJadwalAdminJagaRow = {
  pengawasId: string;
  namaPengawas: string;
  jumlah: number;
};

export async function listJadwalAdminJaga(
  filter: JadwalAdminJagaFilter = {},
): Promise<JadwalAdminJagaRow[]> {
  await requirePermission("jadwalUjian", "view");
  const conditions = [];
  if (filter.kelasId) conditions.push(eq(jadwalAdminJaga.kelasId, filter.kelasId));
  if (filter.pengawasId) conditions.push(eq(jadwalAdminJaga.pengawasId, filter.pengawasId));
  if (filter.tanggalMulai) conditions.push(gte(jadwalAdminJaga.tanggal, filter.tanggalMulai));
  if (filter.tanggalSelesai) conditions.push(lte(jadwalAdminJaga.tanggal, filter.tanggalSelesai));

  const rows = await db
    .select({
      id: jadwalAdminJaga.id,
      kelasId: jadwalAdminJaga.kelasId,
      namaKelas: kelasUjian.namaKelas,
      program: kelasUjian.program,
      tanggal: jadwalAdminJaga.tanggal,
      jamMulai: jadwalAdminJaga.jamMulai,
      jamSelesai: jadwalAdminJaga.jamSelesai,
      materi: jadwalAdminJaga.materi,
      pengawasId: jadwalAdminJaga.pengawasId,
      namaPengawas: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as("nama_pengawas"),
      catatan: jadwalAdminJaga.catatan,
      createdAt: jadwalAdminJaga.createdAt,
    })
    .from(jadwalAdminJaga)
    .leftJoin(kelasUjian, eq(jadwalAdminJaga.kelasId, kelasUjian.id))
    .leftJoin(pengawas, eq(jadwalAdminJaga.pengawasId, pengawas.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      asc(jadwalAdminJaga.tanggal),
      asc(jadwalAdminJaga.jamMulai),
      asc(sql`coalesce(${users.namaLengkap}, ${pengawas.nama})`),
    );

  return rows as JadwalAdminJagaRow[];
}

export async function getBebanJadwalAdminJaga(): Promise<BebanJadwalAdminJagaRow[]> {
  await requirePermission("jadwalUjian", "view");
  const rows = await db
    .select({
      pengawasId: jadwalAdminJaga.pengawasId,
      namaPengawas: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as("nama_pengawas"),
      jumlah: sql<number>`count(*)::int`,
    })
    .from(jadwalAdminJaga)
    .leftJoin(pengawas, eq(jadwalAdminJaga.pengawasId, pengawas.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .groupBy(jadwalAdminJaga.pengawasId, pengawas.nama, users.namaLengkap)
    .orderBy(desc(sql`count(*)`));
  return rows as BebanJadwalAdminJagaRow[];
}

export async function createJadwalAdminJaga(data: JadwalAdminJagaCreateInput) {
  const parsed = jadwalAdminJagaCreateSchema.parse(data);
  const session = await requirePermission("jadwalUjian", "manage");

  const id = nanoid();
  await db.insert(jadwalAdminJaga).values({
    id,
    kelasId: parsed.kelasId,
    tanggal: parsed.tanggal,
    jamMulai: parsed.jamMulai,
    jamSelesai: parsed.jamSelesai,
    materi: parsed.materi,
    pengawasId: parsed.pengawasId,
    catatan: parsed.catatan || null,
  });

  await writeAuditLog({
    userId: session.user.id,
    aksi: "CREATE_JADWAL_ADMIN_JAGA",
    entitasType: "jadwal_admin_jaga",
    entitasId: id,
    detail: {
      tanggal: parsed.tanggal,
      jamMulai: parsed.jamMulai,
      jamSelesai: parsed.jamSelesai,
      materi: parsed.materi,
      pengawasId: parsed.pengawasId,
    },
  });

  // Sync to calendar & notify linked user
  const jajInfo = await getEffectivePengawasInfo(parsed.pengawasId);
  const [jajKelas] = await db
    .select({ namaKelas: kelasUjian.namaKelas })
    .from(kelasUjian)
    .where(eq(kelasUjian.id, parsed.kelasId));
  if (jajInfo && jajKelas) {
    await syncJadwalAdminJagaEvent(
      id,
      jajInfo.nama,
      jajKelas.namaKelas,
      parsed.tanggal,
      parsed.jamMulai,
      parsed.jamSelesai,
      parsed.materi,
      jajInfo.userId,
    );
    if (jajInfo.userId) {
      await notifyPenugasanPengawas({
        userId: jajInfo.userId,
        action: "assigned",
        role: "admin_jaga",
        mataPelajaran: [parsed.materi],
        namaKelas: jajKelas.namaKelas,
        tanggal: parsed.tanggal,
        jamMulai: parsed.jamMulai,
        jamSelesai: parsed.jamSelesai,
        entitasType: "jadwal_admin_jaga",
        entitasId: id,
      });
    }
  }

  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  return { ok: true as const, id };
}

export async function updateJadwalAdminJaga(data: JadwalAdminJagaUpdateInput) {
  const parsed = jadwalAdminJagaUpdateSchema.parse(data);
  const session = await requirePermission("jadwalUjian", "manage");

  const existing = await db
    .select({
      id: jadwalAdminJaga.id,
      pengawasId: jadwalAdminJaga.pengawasId,
      tanggal: jadwalAdminJaga.tanggal,
      jamMulai: jadwalAdminJaga.jamMulai,
      jamSelesai: jadwalAdminJaga.jamSelesai,
      materi: jadwalAdminJaga.materi,
      namaKelas: kelasUjian.namaKelas,
    })
    .from(jadwalAdminJaga)
    .leftJoin(kelasUjian, eq(jadwalAdminJaga.kelasId, kelasUjian.id))
    .where(eq(jadwalAdminJaga.id, parsed.id));
  if (!existing[0]) return { ok: false as const, error: "Data tidak ditemukan." };

  await db
    .update(jadwalAdminJaga)
    .set({
      kelasId: parsed.kelasId,
      tanggal: parsed.tanggal,
      jamMulai: parsed.jamMulai,
      jamSelesai: parsed.jamSelesai,
      materi: parsed.materi,
      pengawasId: parsed.pengawasId,
      catatan: parsed.catatan || null,
      updatedAt: new Date(),
    })
    .where(eq(jadwalAdminJaga.id, parsed.id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPDATE_JADWAL_ADMIN_JAGA",
    entitasType: "jadwal_admin_jaga",
    entitasId: parsed.id,
    detail: {
      tanggal: parsed.tanggal,
      jamMulai: parsed.jamMulai,
      jamSelesai: parsed.jamSelesai,
      materi: parsed.materi,
      pengawasId: parsed.pengawasId,
    },
  });

  // Sync to calendar & notify if pengawas changed
  const jajUpdInfo = await getEffectivePengawasInfo(parsed.pengawasId);
  const [jajUpdKelas] = await db
    .select({ namaKelas: kelasUjian.namaKelas })
    .from(kelasUjian)
    .where(eq(kelasUjian.id, parsed.kelasId));
  if (jajUpdInfo && jajUpdKelas) {
    await syncJadwalAdminJagaEvent(
      parsed.id,
      jajUpdInfo.nama,
      jajUpdKelas.namaKelas,
      parsed.tanggal,
      parsed.jamMulai,
      parsed.jamSelesai,
      parsed.materi,
      jajUpdInfo.userId,
    );
    if (existing[0].pengawasId !== parsed.pengawasId) {
      const prevInfo = await getEffectivePengawasInfo(existing[0].pengawasId);
      if (prevInfo?.userId) {
        await notifyPenugasanPengawas({
          userId: prevInfo.userId,
          action: "unassigned",
          role: "admin_jaga",
          mataPelajaran: [existing[0].materi],
          namaKelas: existing[0].namaKelas ?? "",
          tanggal: existing[0].tanggal,
          jamMulai: existing[0].jamMulai,
          jamSelesai: existing[0].jamSelesai,
          entitasType: "jadwal_admin_jaga",
          entitasId: parsed.id,
        });
      }
      if (jajUpdInfo.userId) {
        await notifyPenugasanPengawas({
          userId: jajUpdInfo.userId,
          action: "assigned",
          role: "admin_jaga",
          mataPelajaran: [parsed.materi],
          namaKelas: jajUpdKelas.namaKelas,
          tanggal: parsed.tanggal,
          jamMulai: parsed.jamMulai,
          jamSelesai: parsed.jamSelesai,
          entitasType: "jadwal_admin_jaga",
          entitasId: parsed.id,
        });
      }
    }
  }

  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  return { ok: true as const };
}

export async function deleteJadwalAdminJaga(id: string) {
  const session = await requirePermission("jadwalUjian", "manage");

  const rows = await db
    .select({
      pengawasId: jadwalAdminJaga.pengawasId,
      tanggal: jadwalAdminJaga.tanggal,
      jamMulai: jadwalAdminJaga.jamMulai,
      jamSelesai: jadwalAdminJaga.jamSelesai,
      materi: jadwalAdminJaga.materi,
      namaKelas: kelasUjian.namaKelas,
    })
    .from(jadwalAdminJaga)
    .leftJoin(kelasUjian, eq(jadwalAdminJaga.kelasId, kelasUjian.id))
    .where(eq(jadwalAdminJaga.id, id));
  if (!rows[0]) return { ok: false as const, error: "Data tidak ditemukan." };

  const delInfo = await getEffectivePengawasInfo(rows[0].pengawasId);

  await removeJadwalAdminJagaEvent(id);
  await db.delete(jadwalAdminJaga).where(eq(jadwalAdminJaga.id, id));

  if (delInfo?.userId) {
    await notifyPenugasanPengawas({
      userId: delInfo.userId,
      action: "unassigned",
      role: "admin_jaga",
      mataPelajaran: [rows[0].materi],
      namaKelas: rows[0].namaKelas ?? "",
      tanggal: rows[0].tanggal,
      jamMulai: rows[0].jamMulai,
      jamSelesai: rows[0].jamSelesai,
      entitasType: "jadwal_admin_jaga",
      entitasId: id,
    });
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "DELETE_JADWAL_ADMIN_JAGA",
    entitasType: "jadwal_admin_jaga",
    entitasId: id,
    detail: { pengawasId: rows[0].pengawasId, tanggal: rows[0].tanggal },
  });

  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  return { ok: true as const };
}

export async function deleteJadwalAdminJagaByKelas(kelasId: string) {
  if (!kelasId) return { ok: false as const, error: "Kelas wajib dipilih." };

  const session = await requirePermission("jadwalUjian", "manage");

  const toDelete = await db
    .select({ id: jadwalAdminJaga.id })
    .from(jadwalAdminJaga)
    .where(eq(jadwalAdminJaga.kelasId, kelasId));
  for (const item of toDelete) {
    await removeJadwalAdminJagaEvent(item.id);
  }

  const deleted = await db
    .delete(jadwalAdminJaga)
    .where(eq(jadwalAdminJaga.kelasId, kelasId))
    .returning({ id: jadwalAdminJaga.id });

  if (deleted.length === 0) {
    return { ok: false as const, error: "Tidak ada jadwal untuk kelas ini." };
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "DELETE_JADWAL_ADMIN_JAGA_BY_KELAS",
    entitasType: "jadwal_admin_jaga",
    entitasId: kelasId,
    detail: { kelasId, jumlah: deleted.length },
  });

  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  return { ok: true as const, deleted: deleted.length };
}

export type ImportJadwalAdminJagaRow = {
  kelasId: string;
  tanggal: string;
  jamMulai: string;
  jamSelesai: string;
  materi: string;
  pengawasId: string;
  catatan?: string;
};

export async function importJadwalAdminJaga(rows: ImportJadwalAdminJagaRow[]) {
  if (rows.length === 0) return { ok: false as const, error: "Tidak ada data untuk diimpor." };
  if (rows.length > 500) return { ok: false as const, error: "Maksimal 500 baris per import." };

  const session = await requirePermission("jadwalUjian", "manage");

  const parsedRows = rows.map((row) => jadwalAdminJagaCreateSchema.parse(row));

  const values = parsedRows.map((r) => ({
    id: nanoid(),
    kelasId: r.kelasId,
    tanggal: r.tanggal,
    jamMulai: r.jamMulai,
    jamSelesai: r.jamSelesai,
    materi: r.materi.trim(),
    pengawasId: r.pengawasId,
    catatan: r.catatan?.trim() || null,
  }));

  await db.insert(jadwalAdminJaga).values(values);

  // Sync all imported records to calendar
  const allPengawasIds = [...new Set(values.map((v) => v.pengawasId))];
  const pengawasInfoMap = await getEffectivePengawasInfoMap(allPengawasIds);

  const allKelasIds = [...new Set(values.map((v) => v.kelasId))];
  const allKelas = allKelasIds.length > 0
    ? await db.select({ id: kelasUjian.id, namaKelas: kelasUjian.namaKelas }).from(kelasUjian).where(inArray(kelasUjian.id, allKelasIds))
    : [];
  const kelasNamaMap = new Map(allKelas.map((k) => [k.id, k.namaKelas]));

  for (const v of values) {
    const info = pengawasInfoMap.get(v.pengawasId);
    await syncJadwalAdminJagaEvent(
      v.id,
      info?.nama ?? "",
      kelasNamaMap.get(v.kelasId) ?? "",
      v.tanggal,
      v.jamMulai,
      v.jamSelesai,
      v.materi,
      info?.userId,
    );
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "IMPORT_JADWAL_ADMIN_JAGA",
    entitasType: "jadwal_admin_jaga",
    entitasId: "batch",
    detail: { jumlah: rows.length },
  });

  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  return { ok: true as const, inserted: rows.length };
}
