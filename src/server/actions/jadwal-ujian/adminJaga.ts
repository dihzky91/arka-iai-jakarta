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
} from "@/server/lib/calendar-sync";
import {
  buildNotificationEventKey,
  emitPenugasanPengawasInTx,
  revalidateNotificationPaths,
} from "@/server/lib/notifications";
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

  const [ajUjian] = await db
    .select({
      mataPelajaran: jadwalUjian.mataPelajaran,
      namaKelas: kelasUjian.namaKelas,
    })
    .from(jadwalUjian)
    .leftJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .where(eq(jadwalUjian.id, parsed.ujianId));
  const ajInfo = await getEffectivePengawasInfo(parsed.pengawasId);

  const id = nanoid();
  let postCommitEmail: (() => Promise<void>) | null = null;
  await db.transaction(async (tx) => {
    await tx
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

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ASSIGN_ADMIN_JAGA",
        entitasType: "admin_jaga",
        entitasId: parsed.ujianId,
        detail: { pengawasId: parsed.pengawasId, konflik },
      },
      tx,
    );

    if (ajUjian && ajInfo?.userId) {
      postCommitEmail = await emitPenugasanPengawasInTx(
        {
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
          eventKey: buildNotificationEventKey(
            "admin-jaga-assignment",
            id,
            "assigned",
          ),
        },
        tx,
      );
    }
  });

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
  }
  if (postCommitEmail) await (postCommitEmail as () => Promise<void>)();

  revalidatePath("/jadwal-ujian");
  revalidatePath(`/jadwal-ujian/${parsed.ujianId}`);
  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidateNotificationPaths();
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

  let postCommitUnassignEmail: (() => Promise<void>) | null = null;
  const deletedRow = await db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(adminJaga)
      .where(eq(adminJaga.id, id))
      .returning({ id: adminJaga.id });
    if (!deleted) return null;

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "UNASSIGN_ADMIN_JAGA",
        entitasType: "admin_jaga",
        entitasId: rows[0]!.ujianId,
        detail: { pengawasId: rows[0]!.pengawasId },
      },
      tx,
    );

    if (ajInfo?.userId && rows[0]!.tanggalUjian) {
      postCommitUnassignEmail = await emitPenugasanPengawasInTx(
        {
          userId: ajInfo.userId,
          action: "unassigned",
          role: "admin_jaga",
          mataPelajaran: rows[0]!.mataPelajaran ?? [],
          namaKelas: rows[0]!.namaKelas ?? "",
          tanggal: rows[0]!.tanggalUjian,
          jamMulai: rows[0]!.jamMulai,
          jamSelesai: rows[0]!.jamSelesai,
          entitasType: "jadwal_ujian",
          entitasId: rows[0]!.ujianId,
          eventKey: buildNotificationEventKey(
            "admin-jaga-assignment",
            id,
            "unassigned",
          ),
        },
        tx,
      );
    }
    return deleted;
  });

  if (!deletedRow) return { ok: false as const, error: "Admin jaga tidak ditemukan." };
  await removeAdminJagaEvent(id);
  if (postCommitUnassignEmail) {
    await (postCommitUnassignEmail as () => Promise<void>)();
  }
  revalidateNotificationPaths();

  revalidatePath("/jadwal-ujian");
  revalidatePath(`/jadwal-ujian/${rows[0].ujianId}`);
  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  return { ok: true as const };
}
