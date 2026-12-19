"use server";

import { asc, desc, eq, sql, and, gte, lte, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { nanoid } from "nanoid";
import { db } from "@/server/db";
import { writeAuditLog, writeAuditLogReturningId } from "@/server/lib/audit";
import {
  getEffectivePengawasInfo,
  getEffectivePengawasInfoMap,
} from "@/server/lib/pengawas-name";
import { jadwalAdminJaga, kelasUjian, pengawas, auditLog, users } from "@/server/db/schema";
import { requirePermission } from "@/server/actions/auth";
import {
  syncJadwalAdminJagaEvent,
  removeJadwalAdminJagaEvent,
} from "@/server/lib/calendar-sync";
import {
  buildNotificationEventKey,
  emitPenugasanPengawasInTx,
  revalidateNotificationPaths,
} from "@/server/lib/notifications";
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

  const jajInfo = await getEffectivePengawasInfo(parsed.pengawasId);
  const [jajKelas] = await db
    .select({ namaKelas: kelasUjian.namaKelas })
    .from(kelasUjian)
    .where(eq(kelasUjian.id, parsed.kelasId));

  const id = nanoid();
  let postCommitEmail: (() => Promise<void>) | null = null;
  await db.transaction(async (tx) => {
    await tx.insert(jadwalAdminJaga).values({
      id,
      kelasId: parsed.kelasId,
      tanggal: parsed.tanggal,
      jamMulai: parsed.jamMulai,
      jamSelesai: parsed.jamSelesai,
      materi: parsed.materi,
      pengawasId: parsed.pengawasId,
      catatan: parsed.catatan || null,
    });

    await writeAuditLog(
      {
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
      },
      tx,
    );

    if (jajInfo?.userId && jajKelas) {
      postCommitEmail = await emitPenugasanPengawasInTx(
        {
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
          eventKey: buildNotificationEventKey(
            "jadwal-admin-jaga",
            id,
            "created-assigned",
          ),
        },
        tx,
      );
    }
  });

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
  }
  if (postCommitEmail) await (postCommitEmail as () => Promise<void>)();

  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidateNotificationPaths();
  revalidatePath("/kalender");
  return { ok: true as const, id };
}

export async function updateJadwalAdminJaga(data: JadwalAdminJagaUpdateInput) {
  const parsed = jadwalAdminJagaUpdateSchema.parse(data);
  const session = await requirePermission("jadwalUjian", "manage");

  const updatedAt = new Date();
  const txResult = await db.transaction(async (tx) => {
    // Lock baris jadwal terlebih dahulu melalui tx agar dua request paralel tidak membaca state pengawas lama yang sama.
    const [locked] = await tx
      .select({
        id: jadwalAdminJaga.id,
        kelasId: jadwalAdminJaga.kelasId,
        pengawasId: jadwalAdminJaga.pengawasId,
        tanggal: jadwalAdminJaga.tanggal,
        jamMulai: jadwalAdminJaga.jamMulai,
        jamSelesai: jadwalAdminJaga.jamSelesai,
        materi: jadwalAdminJaga.materi,
      })
      .from(jadwalAdminJaga)
      .where(eq(jadwalAdminJaga.id, parsed.id))
      .for("update");

    if (!locked) {
      return { ok: false as const, error: "Data tidak ditemukan." };
    }

    const pengawasChanged = locked.pengawasId !== parsed.pengawasId;
    const pengawasLookupIds = pengawasChanged
      ? [parsed.pengawasId, locked.pengawasId]
      : [parsed.pengawasId];
    const kelasLookupIds = [...new Set([parsed.kelasId, locked.kelasId])];

    const [pengawasInfoMap, kelasRows] = await Promise.all([
      getEffectivePengawasInfoMap(pengawasLookupIds, tx),
      tx
        .select({ id: kelasUjian.id, namaKelas: kelasUjian.namaKelas })
        .from(kelasUjian)
        .where(inArray(kelasUjian.id, kelasLookupIds)),
    ]);

    const kelasNameById = new Map(kelasRows.map((row) => [row.id, row.namaKelas]));
    const nextInfo = pengawasInfoMap.get(parsed.pengawasId) ?? null;
    const prevInfo = pengawasChanged
      ? (pengawasInfoMap.get(locked.pengawasId) ?? null)
      : null;
    const nextNamaKelas = kelasNameById.get(parsed.kelasId) ?? null;
    const prevNamaKelas = kelasNameById.get(locked.kelasId) ?? "";

    await tx
      .update(jadwalAdminJaga)
      .set({
        kelasId: parsed.kelasId,
        tanggal: parsed.tanggal,
        jamMulai: parsed.jamMulai,
        jamSelesai: parsed.jamSelesai,
        materi: parsed.materi,
        pengawasId: parsed.pengawasId,
        catatan: parsed.catatan || null,
        updatedAt,
      })
      .where(eq(jadwalAdminJaga.id, parsed.id));

    const auditId = await writeAuditLogReturningId(
      {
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
          previousPengawasId: locked.pengawasId,
        },
      },
      tx,
    );

    const updateEmails: Array<() => Promise<void>> = [];
    if (pengawasChanged && nextInfo && nextNamaKelas !== null) {
      if (prevInfo?.userId) {
        updateEmails.push(
          await emitPenugasanPengawasInTx(
            {
              userId: prevInfo.userId,
              action: "unassigned",
              role: "admin_jaga",
              mataPelajaran: [locked.materi],
              namaKelas: prevNamaKelas,
              tanggal: locked.tanggal,
              jamMulai: locked.jamMulai,
              jamSelesai: locked.jamSelesai,
              entitasType: "jadwal_admin_jaga",
              entitasId: parsed.id,
              eventKey: buildNotificationEventKey(
                "jadwal-admin-jaga",
                parsed.id,
                "reassigned-out",
                String(auditId),
              ),
            },
            tx,
          ),
        );
      }
      if (nextInfo.userId) {
        updateEmails.push(
          await emitPenugasanPengawasInTx(
            {
              userId: nextInfo.userId,
              action: "assigned",
              role: "admin_jaga",
              mataPelajaran: [parsed.materi],
              namaKelas: nextNamaKelas,
              tanggal: parsed.tanggal,
              jamMulai: parsed.jamMulai,
              jamSelesai: parsed.jamSelesai,
              entitasType: "jadwal_admin_jaga",
              entitasId: parsed.id,
              eventKey: buildNotificationEventKey(
                "jadwal-admin-jaga",
                parsed.id,
                "reassigned-in",
                String(auditId),
              ),
            },
            tx,
          ),
        );
      }
    }

    return {
      ok: true as const,
      nextInfo,
      nextNamaKelas,
      updateEmails,
    };
  });

  if (!txResult.ok) return txResult;

  if (txResult.nextInfo && txResult.nextNamaKelas !== null) {
    await syncJadwalAdminJagaEvent(
      parsed.id,
      txResult.nextInfo.nama,
      txResult.nextNamaKelas,
      parsed.tanggal,
      parsed.jamMulai,
      parsed.jamSelesai,
      parsed.materi,
      txResult.nextInfo.userId,
    );
  }
  for (const task of txResult.updateEmails) await task();

  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidateNotificationPaths();
  revalidatePath("/kalender");
  return { ok: true as const };
}

export async function deleteJadwalAdminJaga(id: string) {
  const session = await requirePermission("jadwalUjian", "manage");

  const txResult = await db.transaction(async (tx) => {
    const [removed] = await tx
      .delete(jadwalAdminJaga)
      .where(eq(jadwalAdminJaga.id, id))
      .returning({
        id: jadwalAdminJaga.id,
        kelasId: jadwalAdminJaga.kelasId,
        pengawasId: jadwalAdminJaga.pengawasId,
        tanggal: jadwalAdminJaga.tanggal,
        jamMulai: jadwalAdminJaga.jamMulai,
        jamSelesai: jadwalAdminJaga.jamSelesai,
        materi: jadwalAdminJaga.materi,
      });
    if (!removed) return null;

    const [delInfo, kelasRows] = await Promise.all([
      getEffectivePengawasInfo(removed.pengawasId, tx),
      tx
        .select({ namaKelas: kelasUjian.namaKelas })
        .from(kelasUjian)
        .where(eq(kelasUjian.id, removed.kelasId))
        .limit(1),
    ]);
    const namaKelas = kelasRows[0]?.namaKelas ?? "";

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "DELETE_JADWAL_ADMIN_JAGA",
        entitasType: "jadwal_admin_jaga",
        entitasId: id,
        detail: { pengawasId: removed.pengawasId, tanggal: removed.tanggal },
      },
      tx,
    );

    let deleteEmail: (() => Promise<void>) | null = null;
    if (delInfo?.userId) {
      deleteEmail = await emitPenugasanPengawasInTx(
        {
          userId: delInfo.userId,
          action: "unassigned",
          role: "admin_jaga",
          mataPelajaran: [removed.materi],
          namaKelas,
          tanggal: removed.tanggal,
          jamMulai: removed.jamMulai,
          jamSelesai: removed.jamSelesai,
          entitasType: "jadwal_admin_jaga",
          entitasId: id,
          eventKey: buildNotificationEventKey(
            "jadwal-admin-jaga",
            id,
            "deleted-unassigned",
          ),
        },
        tx,
      );
    }
    return { removed, deleteEmail };
  });

  if (!txResult) return { ok: false as const, error: "Data tidak ditemukan." };
  await removeJadwalAdminJagaEvent(id);
  if (txResult.deleteEmail) await txResult.deleteEmail();
  revalidateNotificationPaths();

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
