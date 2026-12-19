"use server";

import { asc, desc, eq, sql, and, gte, lte, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { revalidateDashboardTag } from "@/server/lib/dashboard-revalidate";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { getTodayIsoInJakarta } from "@/lib/utils";
import { nanoid } from "nanoid";
import { db } from "@/server/db";
import { writeAuditLog, writeAuditLogReturningId } from "@/server/lib/audit";
import { getEffectivePengawasInfoMap } from "@/server/lib/pengawas-name";
import {
  buildNotificationEventKey,
  emitPenugasanPengawasInTx,
  revalidateNotificationPaths,
} from "@/server/lib/notifications";
import {
  jadwalUjian,
  kelasUjian,
  materiUjian,
  penugasanPengawas,
  pengawas,
  adminJaga,
  auditLog,
  users,
} from "@/server/db/schema";

async function validateUjianMateri(
  kelasId: string,
  mataPelajaran: string[],
  excludeUjianId?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [kelas] = await db
    .select({ program: kelasUjian.program })
    .from(kelasUjian)
    .where(eq(kelasUjian.id, kelasId));
  if (!kelas) return { ok: false, error: "Kelas tidak ditemukan." };

  const materiRows = await db
    .select({ nama: materiUjian.nama })
    .from(materiUjian)
    .where(
      and(
        eq(materiUjian.program, kelas.program),
        inArray(materiUjian.nama, mataPelajaran),
      ),
    );
  const validNames = new Set(materiRows.map((m) => m.nama));
  const invalid = mataPelajaran.filter((m) => !validNames.has(m));
  if (invalid.length > 0) {
    return {
      ok: false,
      error: `Materi ujian tidak terdaftar untuk program ${kelas.program}: ${invalid.join(", ")}.`,
    };
  }

  const existing = await db
    .select({ id: jadwalUjian.id, mataPelajaran: jadwalUjian.mataPelajaran })
    .from(jadwalUjian)
    .where(eq(jadwalUjian.kelasId, kelasId));

  const conflict = existing.find(
    (row) =>
      row.id !== excludeUjianId &&
      row.mataPelajaran.some((mp) => mataPelajaran.includes(mp)),
  );
  if (conflict) {
    const overlap = conflict.mataPelajaran.filter((mp) =>
      mataPelajaran.includes(mp),
    );
    return {
      ok: false,
      error: `Materi sudah dijadwalkan pada kelas ini: ${overlap.join(", ")}.`,
    };
  }

  return { ok: true };
}

async function validateKelasBelumLewat(
  kelasId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const exams = await db
    .select({ tanggalUjian: jadwalUjian.tanggalUjian })
    .from(jadwalUjian)
    .where(eq(jadwalUjian.kelasId, kelasId));

  if (exams.length === 0) return { ok: true };

  const latest = exams.reduce(
    (max, exam) => (exam.tanggalUjian > max ? exam.tanggalUjian : max),
    exams[0]!.tanggalUjian,
  );
  if (latest >= getTodayIsoInJakarta()) return { ok: true };

  return {
    ok: false,
    error: `Kelas ini sudah melewati waktu ujian terakhir (${latest}) dan tidak bisa dijadwalkan lagi.`,
  };
}

async function buildAdminJagaKonflikMap(
  pengawasIds: string[],
  tanggalUjian: string,
  jamMulai: string,
  jamSelesai: string,
  excludeUjianId: string,
): Promise<Record<string, boolean>> {
  const result: Record<string, boolean> = {};
  for (const pgId of pengawasIds) {
    const existing = await db
      .select({
        ujianId: adminJaga.ujianId,
        jamMulai: jadwalUjian.jamMulai,
        jamSelesai: jadwalUjian.jamSelesai,
      })
      .from(adminJaga)
      .leftJoin(jadwalUjian, eq(adminJaga.ujianId, jadwalUjian.id))
      .where(and(eq(adminJaga.pengawasId, pgId), eq(jadwalUjian.tanggalUjian, tanggalUjian)));
    result[pgId] = existing.some((e) => {
      if (e.ujianId === excludeUjianId) return false;
      if (!e.jamMulai || !e.jamSelesai) return false;
      return jamMulai < e.jamSelesai && jamSelesai > e.jamMulai;
    });
  }
  return result;
}

async function buildKonflikMap(
  pengawasIds: string[],
  tanggalUjian: string,
  jamMulai: string,
  jamSelesai: string,
  excludeUjianId: string,
): Promise<Record<string, boolean>> {
  const result: Record<string, boolean> = {};
  for (const pgId of pengawasIds) {
    const existing = await db
      .select({
        ujianId: penugasanPengawas.ujianId,
        jamMulai: jadwalUjian.jamMulai,
        jamSelesai: jadwalUjian.jamSelesai,
      })
      .from(penugasanPengawas)
      .leftJoin(jadwalUjian, eq(penugasanPengawas.ujianId, jadwalUjian.id))
      .where(and(eq(penugasanPengawas.pengawasId, pgId), eq(jadwalUjian.tanggalUjian, tanggalUjian)));
    result[pgId] = existing.some((e) => {
      if (e.ujianId === excludeUjianId) return false;
      if (!e.jamMulai || !e.jamSelesai) return false;
      return jamMulai < e.jamSelesai && jamSelesai > e.jamMulai;
    });
  }
  return result;
}
import { requirePermission } from "@/server/actions/auth";
import {
  syncUjianEvent,
  removeUjianEvent,
  syncPenugasanPengawasEvent,
  removePenugasanPengawasEvent,
  syncAdminJagaEvent,
  removeAdminJagaEvent,
} from "@/server/lib/calendar-sync";
import {
  ujianCreateSchema,
  ujianUpdateSchema,
  type UjianCreateInput,
  type UjianUpdateInput,
  type UjianFilter,
} from "@/lib/validators/jadwalUjian.schema";

export type UjianRow = {
  id: string;
  kelasId: string;
  namaKelas: string;
  program: string;
  tipe: string;
  mode: string;
  mataPelajaran: string[];
  tanggalUjian: string;
  jamMulai: string;
  jamSelesai: string;
  catatan: string | null;
  jumlahPengawas: number;
  adaKonflik: boolean;
  jumlahAdminJaga: number;
  adaKonflikAdminJaga: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type UjianDetail = UjianRow & {
  penugasan: {
    id: string;
    pengawasId: string;
    namaPengawas: string;
    konflik: boolean;
    createdAt: Date;
  }[];
  adminJagaList: {
    id: string;
    pengawasId: string;
    namaPengawas: string;
    catatan: string | null;
    konflik: boolean;
    createdAt: Date;
  }[];
};

export type UjianListResult = {
  rows: UjianRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export async function listUjian(filter: UjianFilter = {}): Promise<UjianListResult> {
  await requirePermission("jadwalUjian", "view");

  const page = Math.max(1, filter.page ?? 1);
  const pageSize = filter.pageSize;
  const offset = pageSize ? (page - 1) * pageSize : 0;

  const conditions = [];
  if (filter.tanggalMulai) conditions.push(gte(jadwalUjian.tanggalUjian, filter.tanggalMulai));
  if (filter.tanggalSelesai) conditions.push(lte(jadwalUjian.tanggalUjian, filter.tanggalSelesai));
  if (filter.kelasId) conditions.push(eq(jadwalUjian.kelasId, filter.kelasId));
  if (filter.program) conditions.push(eq(kelasUjian.program, filter.program));

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const ajAlias = db.$with("aj_counts").as(
    db
      .select({
        ujianId: adminJaga.ujianId,
        jumlah: sql<number>`count(*)::int`.as("jumlah"),
        adaKonflik: sql<boolean>`bool_or(${adminJaga.konflik})`.as("ada_konflik"),
      })
      .from(adminJaga)
      .groupBy(adminJaga.ujianId),
  );

  let dataQuery = db
    .with(ajAlias)
    .select({
      id: jadwalUjian.id,
      kelasId: jadwalUjian.kelasId,
      namaKelas: kelasUjian.namaKelas,
      program: kelasUjian.program,
      tipe: kelasUjian.tipe,
      mode: kelasUjian.mode,
      mataPelajaran: jadwalUjian.mataPelajaran,
      tanggalUjian: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
      catatan: jadwalUjian.catatan,
      jumlahPengawas: sql<number>`count(${penugasanPengawas.id})::int`.as("jumlah_pengawas"),
      adaKonflik: sql<boolean>`bool_or(${penugasanPengawas.konflik})`.as("ada_konflik"),
      jumlahAdminJaga: sql<number>`coalesce(${ajAlias.jumlah}, 0)::int`.as("jumlah_admin_jaga"),
      adaKonflikAdminJaga: sql<boolean>`coalesce(${ajAlias.adaKonflik}, false)`.as("ada_konflik_admin_jaga"),
      createdAt: jadwalUjian.createdAt,
      updatedAt: jadwalUjian.updatedAt,
    })
    .from(jadwalUjian)
    .leftJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .leftJoin(penugasanPengawas, eq(penugasanPengawas.ujianId, jadwalUjian.id))
    .leftJoin(ajAlias, eq(ajAlias.ujianId, jadwalUjian.id))
    .where(where)
    .groupBy(jadwalUjian.id, kelasUjian.id, ajAlias.jumlah, ajAlias.adaKonflik)
    .orderBy(desc(jadwalUjian.tanggalUjian), asc(jadwalUjian.jamMulai));

  if (pageSize !== undefined) {
    dataQuery = dataQuery.limit(pageSize).offset(offset) as typeof dataQuery;
  }

  const [totalResult, rows] = await Promise.all([
    db
      .select({ total: sql<number>`count(distinct ${jadwalUjian.id})::int` })
      .from(jadwalUjian)
      .leftJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
      .where(where),
    dataQuery,
  ]);

  const total = totalResult[0]?.total ?? 0;
  const effectivePageSize = pageSize ?? total;
  return {
    rows: rows as UjianRow[],
    total,
    page,
    pageSize: effectivePageSize,
    totalPages: effectivePageSize > 0 ? Math.max(1, Math.ceil(total / effectivePageSize)) : 1,
  };
}

export async function getUjianById(id: string): Promise<UjianDetail | null> {
  await requirePermission("jadwalUjian", "view");

  const ujianRows = await db
    .select({
      id: jadwalUjian.id,
      kelasId: jadwalUjian.kelasId,
      namaKelas: kelasUjian.namaKelas,
      program: kelasUjian.program,
      tipe: kelasUjian.tipe,
      mode: kelasUjian.mode,
      mataPelajaran: jadwalUjian.mataPelajaran,
      tanggalUjian: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
      catatan: jadwalUjian.catatan,
      createdAt: jadwalUjian.createdAt,
      updatedAt: jadwalUjian.updatedAt,
    })
    .from(jadwalUjian)
    .leftJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .where(eq(jadwalUjian.id, id));

  const ujian = ujianRows[0];
  if (!ujian) return null;

  const penugasanRows = await db
    .select({
      id: penugasanPengawas.id,
      pengawasId: penugasanPengawas.pengawasId,
      namaPengawas: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as("nama_pengawas"),
      konflik: penugasanPengawas.konflik,
      createdAt: penugasanPengawas.createdAt,
    })
    .from(penugasanPengawas)
    .leftJoin(pengawas, eq(penugasanPengawas.pengawasId, pengawas.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .where(eq(penugasanPengawas.ujianId, id))
    .orderBy(asc(sql`coalesce(${users.namaLengkap}, ${pengawas.nama})`));

  const adminJagaRows = await db
    .select({
      id: adminJaga.id,
      pengawasId: adminJaga.pengawasId,
      namaPengawas: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as("nama_pengawas"),
      catatan: adminJaga.catatan,
      konflik: adminJaga.konflik,
      createdAt: adminJaga.createdAt,
    })
    .from(adminJaga)
    .leftJoin(pengawas, eq(adminJaga.pengawasId, pengawas.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .where(eq(adminJaga.ujianId, id))
    .orderBy(asc(sql`coalesce(${users.namaLengkap}, ${pengawas.nama})`));

  const jumlahPengawas = penugasanRows.length;
  const adaKonflik = penugasanRows.some((p) => p.konflik);
  const jumlahAdminJaga = adminJagaRows.length;
  const adaKonflikAdminJaga = adminJagaRows.some((a) => a.konflik);

  return {
    ...(ujian as Omit<UjianRow, "jumlahPengawas" | "adaKonflik" | "jumlahAdminJaga" | "adaKonflikAdminJaga">),
    jumlahPengawas,
    adaKonflik,
    jumlahAdminJaga,
    adaKonflikAdminJaga,
    penugasan: penugasanRows as UjianDetail["penugasan"],
    adminJagaList: adminJagaRows as UjianDetail["adminJagaList"],
  };
}

export async function createUjian(data: UjianCreateInput & { pengawasIds?: string[]; adminJagaIds?: string[] }) {
  const parsed = ujianCreateSchema.parse(data);
  const pengawasIds = data.pengawasIds ?? [];
  const adminJagaIds = [...new Set(data.adminJagaIds ?? [])];
  const session = await requirePermission("jadwalUjian", "manage");

  const validasi = await validateUjianMateri(parsed.kelasId, parsed.mataPelajaran);
  if (!validasi.ok) return validasi;

  const validasiKelas = await validateKelasBelumLewat(parsed.kelasId);
  if (!validasiKelas.ok) return validasiKelas;

  const id = nanoid();
  const [kelas] = await db
    .select({ namaKelas: kelasUjian.namaKelas })
    .from(kelasUjian)
    .where(eq(kelasUjian.id, parsed.kelasId));
  const namaKelas = kelas?.namaKelas ?? "";

  const pengawasKonflikMap =
    pengawasIds.length > 0
      ? await buildKonflikMap(pengawasIds, parsed.tanggalUjian, parsed.jamMulai, parsed.jamSelesai, id)
      : {};
  const adminJagaKonflikMap =
    adminJagaIds.length > 0
      ? await buildAdminJagaKonflikMap(adminJagaIds, parsed.tanggalUjian, parsed.jamMulai, parsed.jamSelesai, id)
      : {};

  const pengawasInfoMap = await getEffectivePengawasInfoMap(pengawasIds);
  const pengawasNama = pengawasIds.map((pgId) => pengawasInfoMap.get(pgId)?.nama ?? "");
  const adminJagaInfoMap = await getEffectivePengawasInfoMap(adminJagaIds);
  const adminJagaNama = adminJagaIds.map((ajId) => adminJagaInfoMap.get(ajId)?.nama ?? "");

  const konflikIds = pengawasIds.filter((pgId) => pengawasKonflikMap[pgId]);
  const konflikAdminJagaIds = adminJagaIds.filter((pgId) => adminJagaKonflikMap[pgId]);

  const txResult = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(jadwalUjian)
      .values({
        id,
        kelasId: parsed.kelasId,
        mataPelajaran: parsed.mataPelajaran,
        tanggalUjian: parsed.tanggalUjian,
        jamMulai: parsed.jamMulai,
        jamSelesai: parsed.jamSelesai,
        catatan: parsed.catatan || null,
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error("Gagal membuat jadwal ujian");

    const insertedPenugasan = pengawasIds.map((pgId) => ({
      id: nanoid(),
      ujianId: id,
      pengawasId: pgId,
      konflik: pengawasKonflikMap[pgId] ?? false,
    }));
    if (insertedPenugasan.length > 0) {
      await tx.insert(penugasanPengawas).values(insertedPenugasan);
    }

    const insertedAdminJaga = adminJagaIds.map((pgId) => ({
      id: nanoid(),
      ujianId: id,
      pengawasId: pgId,
      konflik: adminJagaKonflikMap[pgId] ?? false,
    }));
    if (insertedAdminJaga.length > 0) {
      await tx.insert(adminJaga).values(insertedAdminJaga);
    }

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "CREATE_JADWAL_UJIAN",
        entitasType: "jadwal_ujian",
        entitasId: id,
        detail: {
          mataPelajaran: parsed.mataPelajaran,
          tanggalUjian: parsed.tanggalUjian,
          jamMulai: parsed.jamMulai,
          jamSelesai: parsed.jamSelesai,
          jumlahPengawas: pengawasIds.length,
          jumlahAdminJaga: adminJagaIds.length,
        },
      },
      tx,
    );

    const emailTasks: Array<() => Promise<void>> = [];
    for (const p of insertedPenugasan) {
      const info = pengawasInfoMap.get(p.pengawasId);
      if (info?.userId) {
        emailTasks.push(
          await emitPenugasanPengawasInTx(
            {
              userId: info.userId,
              action: "assigned",
              role: "pengawas",
              mataPelajaran: parsed.mataPelajaran,
              namaKelas,
              tanggal: parsed.tanggalUjian,
              jamMulai: parsed.jamMulai,
              jamSelesai: parsed.jamSelesai,
              entitasType: "jadwal_ujian",
              entitasId: id,
              eventKey: buildNotificationEventKey("ujian-pengawas-assignment", p.id, "assigned"),
            },
            tx,
          ),
        );
      }
    }

    for (const a of insertedAdminJaga) {
      const info = adminJagaInfoMap.get(a.pengawasId);
      if (info?.userId) {
        emailTasks.push(
          await emitPenugasanPengawasInTx(
            {
              userId: info.userId,
              action: "assigned",
              role: "admin_jaga",
              mataPelajaran: parsed.mataPelajaran,
              namaKelas,
              tanggal: parsed.tanggalUjian,
              jamMulai: parsed.jamMulai,
              jamSelesai: parsed.jamSelesai,
              entitasType: "jadwal_ujian",
              entitasId: id,
              eventKey: buildNotificationEventKey("ujian-admin-jaga-assignment", a.id, "assigned"),
            },
            tx,
          ),
        );
      }
    }

    return { row, insertedPenugasan, insertedAdminJaga, emailTasks };
  });

  // Sync to calendar & kirim email setelah commit transaksi
  await syncUjianEvent(
    id,
    parsed.mataPelajaran,
    namaKelas,
    parsed.tanggalUjian,
    parsed.jamMulai,
    parsed.jamSelesai,
    parsed.catatan ?? null,
    pengawasNama,
    adminJagaNama,
  );

  for (const p of txResult.insertedPenugasan) {
    const info = pengawasInfoMap.get(p.pengawasId);
    await syncPenugasanPengawasEvent(
      p.id,
      info?.nama ?? "",
      parsed.mataPelajaran,
      namaKelas,
      parsed.tanggalUjian,
      parsed.jamMulai,
      parsed.jamSelesai,
      info?.userId,
    );
  }

  for (const a of txResult.insertedAdminJaga) {
    const info = adminJagaInfoMap.get(a.pengawasId);
    await syncAdminJagaEvent(
      a.id,
      info?.nama ?? "",
      parsed.mataPelajaran,
      namaKelas,
      parsed.tanggalUjian,
      parsed.jamMulai,
      parsed.jamSelesai,
      info?.userId,
    );
  }

  revalidatePath("/jadwal-ujian");
  revalidateDashboardTag(DASHBOARD_TAGS.ujian);
  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  revalidateNotificationPaths();
  for (const task of txResult.emailTasks) await task();
  return { ok: true as const, data: txResult.row, konflikPengawasIds: konflikIds, konflikAdminJagaIds };
}

export async function updateUjian(data: UjianUpdateInput & { pengawasIds?: string[]; adminJagaIds?: string[] }) {
  const parsed = ujianUpdateSchema.parse(data);
  const session = await requirePermission("jadwalUjian", "manage");

  const [existing] = await db
    .select({ kelasId: jadwalUjian.kelasId })
    .from(jadwalUjian)
    .where(eq(jadwalUjian.id, parsed.id));
  if (!existing) return { ok: false as const, error: "Jadwal ujian tidak ditemukan." };

  if (parsed.kelasId !== existing.kelasId) {
    const validasiKelas = await validateKelasBelumLewat(parsed.kelasId);
    if (!validasiKelas.ok) return validasiKelas;
  }

  const validasi = await validateUjianMateri(
    parsed.kelasId,
    parsed.mataPelajaran,
    parsed.id,
  );
  if (!validasi.ok) return validasi;

  const [kelas] = await db
    .select({ namaKelas: kelasUjian.namaKelas })
    .from(kelasUjian)
    .where(eq(kelasUjian.id, parsed.kelasId));
  const namaKelas = kelas?.namaKelas ?? "";

  const pengawasKonflikMap =
    data.pengawasIds && data.pengawasIds.length > 0
      ? await buildKonflikMap(data.pengawasIds, parsed.tanggalUjian, parsed.jamMulai, parsed.jamSelesai, parsed.id)
      : {};
  const nextAdminJagaIds = data.adminJagaIds !== undefined ? [...new Set(data.adminJagaIds)] : undefined;
  const adminJagaKonflikMap =
    nextAdminJagaIds && nextAdminJagaIds.length > 0
      ? await buildAdminJagaKonflikMap(nextAdminJagaIds, parsed.tanggalUjian, parsed.jamMulai, parsed.jamSelesai, parsed.id)
      : {};

  const txResult = await db.transaction(async (tx) => {
    const [locked] = await tx
      .select({ id: jadwalUjian.id })
      .from(jadwalUjian)
      .where(eq(jadwalUjian.id, parsed.id))
      .for("update");
    if (!locked) {
      return { ok: false as const, error: "Jadwal ujian tidak ditemukan." };
    }

    const rows = await tx
      .update(jadwalUjian)
      .set({
        kelasId: parsed.kelasId,
        mataPelajaran: parsed.mataPelajaran,
        tanggalUjian: parsed.tanggalUjian,
        jamMulai: parsed.jamMulai,
        jamSelesai: parsed.jamSelesai,
        catatan: parsed.catatan || null,
        updatedAt: new Date(),
      })
      .where(eq(jadwalUjian.id, parsed.id))
      .returning();
    const row = rows[0];
    if (!row) return { ok: false as const, error: "Jadwal ujian tidak ditemukan." };

    const konflikIds: string[] = [];
    let addedPengawasIds: string[] = [];
    let removedPengawasIds: string[] = [];
    let removedPenugasanEventIds: string[] = [];
    if (data.pengawasIds !== undefined) {
      const prevPenugasan = await tx
        .select({ id: penugasanPengawas.id, pengawasId: penugasanPengawas.pengawasId })
        .from(penugasanPengawas)
        .where(eq(penugasanPengawas.ujianId, parsed.id));
      const prevSet = new Set(prevPenugasan.map((p) => p.pengawasId));
      const nextSet = new Set(data.pengawasIds);
      addedPengawasIds = data.pengawasIds.filter((pgId) => !prevSet.has(pgId));
      removedPengawasIds = prevPenugasan
        .map((p) => p.pengawasId)
        .filter((pgId) => !nextSet.has(pgId));
      removedPenugasanEventIds = prevPenugasan.map((p) => p.id);

      await tx.delete(penugasanPengawas).where(eq(penugasanPengawas.ujianId, parsed.id));
      if (data.pengawasIds.length > 0) {
        await tx.insert(penugasanPengawas).values(
          data.pengawasIds.map((pgId) => ({
            id: nanoid(),
            ujianId: parsed.id,
            pengawasId: pgId,
            konflik: pengawasKonflikMap[pgId] ?? false,
          })),
        );
        konflikIds.push(...data.pengawasIds.filter((pgId) => pengawasKonflikMap[pgId]));
      }
    }

    const konflikAdminJagaIds: string[] = [];
    let addedAdminJagaIds: string[] = [];
    let removedAdminJagaIds: string[] = [];
    let removedAdminJagaEventIds: string[] = [];
    if (nextAdminJagaIds !== undefined) {
      const prevAdminJaga = await tx
        .select({ id: adminJaga.id, pengawasId: adminJaga.pengawasId })
        .from(adminJaga)
        .where(eq(adminJaga.ujianId, parsed.id));
      const prevAjSet = new Set(prevAdminJaga.map((a) => a.pengawasId));
      const nextAjSet = new Set(nextAdminJagaIds);
      addedAdminJagaIds = nextAdminJagaIds.filter((pgId) => !prevAjSet.has(pgId));
      removedAdminJagaIds = prevAdminJaga
        .map((a) => a.pengawasId)
        .filter((pgId) => !nextAjSet.has(pgId));
      removedAdminJagaEventIds = prevAdminJaga.map((a) => a.id);

      await tx.delete(adminJaga).where(eq(adminJaga.ujianId, parsed.id));
      if (nextAdminJagaIds.length > 0) {
        await tx.insert(adminJaga).values(
          nextAdminJagaIds.map((pgId) => ({
            id: nanoid(),
            ujianId: parsed.id,
            pengawasId: pgId,
            konflik: adminJagaKonflikMap[pgId] ?? false,
          })),
        );
        konflikAdminJagaIds.push(...nextAdminJagaIds.filter((pgId) => adminJagaKonflikMap[pgId]));
      }
    }

    const auditId = await writeAuditLogReturningId(
      {
        userId: session.user.id,
        aksi: "UPDATE_JADWAL_UJIAN",
        entitasType: "jadwal_ujian",
        entitasId: parsed.id,
        detail: {
          mataPelajaran: parsed.mataPelajaran,
          tanggalUjian: parsed.tanggalUjian,
          jamMulai: parsed.jamMulai,
          jamSelesai: parsed.jamSelesai,
        },
      },
      tx,
    );

    const currentPenugasan = await tx
      .select({ id: penugasanPengawas.id, pengawasId: penugasanPengawas.pengawasId })
      .from(penugasanPengawas)
      .where(eq(penugasanPengawas.ujianId, parsed.id));
    const currentAdminJaga = await tx
      .select({ id: adminJaga.id, pengawasId: adminJaga.pengawasId })
      .from(adminJaga)
      .where(eq(adminJaga.ujianId, parsed.id));

    const ppInfoMap = await getEffectivePengawasInfoMap(
      [
        ...currentPenugasan.map((p) => p.pengawasId),
        ...removedPengawasIds,
      ],
      tx,
    );
    const ajInfoMap = await getEffectivePengawasInfoMap(
      [
        ...currentAdminJaga.map((a) => a.pengawasId),
        ...removedAdminJagaIds,
      ],
      tx,
    );

    const emailTasks: Array<() => Promise<void>> = [];
    for (const pgId of addedPengawasIds) {
      const info = ppInfoMap.get(pgId);
      if (info?.userId) {
        emailTasks.push(
          await emitPenugasanPengawasInTx(
            {
              userId: info.userId,
              action: "assigned",
              role: "pengawas",
              mataPelajaran: parsed.mataPelajaran,
              namaKelas,
              tanggal: parsed.tanggalUjian,
              jamMulai: parsed.jamMulai,
              jamSelesai: parsed.jamSelesai,
              entitasType: "jadwal_ujian",
              entitasId: parsed.id,
              eventKey: buildNotificationEventKey(
                "ujian-update-pengawas",
                parsed.id,
                pgId,
                "assigned",
                auditId,
              ),
            },
            tx,
          ),
        );
      }
    }
    for (const pgId of removedPengawasIds) {
      const info = ppInfoMap.get(pgId);
      if (info?.userId) {
        emailTasks.push(
          await emitPenugasanPengawasInTx(
            {
              userId: info.userId,
              action: "unassigned",
              role: "pengawas",
              mataPelajaran: parsed.mataPelajaran,
              namaKelas,
              tanggal: parsed.tanggalUjian,
              jamMulai: parsed.jamMulai,
              jamSelesai: parsed.jamSelesai,
              entitasType: "jadwal_ujian",
              entitasId: parsed.id,
              eventKey: buildNotificationEventKey(
                "ujian-update-pengawas",
                parsed.id,
                pgId,
                "unassigned",
                auditId,
              ),
            },
            tx,
          ),
        );
      }
    }
    for (const ajId of addedAdminJagaIds) {
      const info = ajInfoMap.get(ajId);
      if (info?.userId) {
        emailTasks.push(
          await emitPenugasanPengawasInTx(
            {
              userId: info.userId,
              action: "assigned",
              role: "admin_jaga",
              mataPelajaran: parsed.mataPelajaran,
              namaKelas,
              tanggal: parsed.tanggalUjian,
              jamMulai: parsed.jamMulai,
              jamSelesai: parsed.jamSelesai,
              entitasType: "jadwal_ujian",
              entitasId: parsed.id,
              eventKey: buildNotificationEventKey(
                "ujian-update-admin-jaga",
                parsed.id,
                ajId,
                "assigned",
                auditId,
              ),
            },
            tx,
          ),
        );
      }
    }
    for (const ajId of removedAdminJagaIds) {
      const info = ajInfoMap.get(ajId);
      if (info?.userId) {
        emailTasks.push(
          await emitPenugasanPengawasInTx(
            {
              userId: info.userId,
              action: "unassigned",
              role: "admin_jaga",
              mataPelajaran: parsed.mataPelajaran,
              namaKelas,
              tanggal: parsed.tanggalUjian,
              jamMulai: parsed.jamMulai,
              jamSelesai: parsed.jamSelesai,
              entitasType: "jadwal_ujian",
              entitasId: parsed.id,
              eventKey: buildNotificationEventKey(
                "ujian-update-admin-jaga",
                parsed.id,
                ajId,
                "unassigned",
                auditId,
              ),
            },
            tx,
          ),
        );
      }
    }

    return {
      ok: true as const,
      row,
      konflikIds,
      konflikAdminJagaIds,
      currentPenugasan,
      currentAdminJaga,
      removedPenugasanEventIds,
      removedAdminJagaEventIds,
      ppInfoMap,
      ajInfoMap,
      emailTasks,
    };
  });

  if (!txResult.ok) return txResult;

  for (const prevId of txResult.removedPenugasanEventIds) {
    await removePenugasanPengawasEvent(prevId);
  }
  for (const prevId of txResult.removedAdminJagaEventIds) {
    await removeAdminJagaEvent(prevId);
  }

  const ppNama = txResult.currentPenugasan.map(
    (p) => txResult.ppInfoMap.get(p.pengawasId)?.nama ?? "",
  );
  const ajNama = txResult.currentAdminJaga.map(
    (a) => txResult.ajInfoMap.get(a.pengawasId)?.nama ?? "",
  );

  await syncUjianEvent(
    parsed.id,
    parsed.mataPelajaran,
    namaKelas,
    parsed.tanggalUjian,
    parsed.jamMulai,
    parsed.jamSelesai,
    parsed.catatan ?? null,
    ppNama,
    ajNama,
  );

  for (const p of txResult.currentPenugasan) {
    const info = txResult.ppInfoMap.get(p.pengawasId);
    await syncPenugasanPengawasEvent(
      p.id,
      info?.nama ?? "",
      parsed.mataPelajaran,
      namaKelas,
      parsed.tanggalUjian,
      parsed.jamMulai,
      parsed.jamSelesai,
      info?.userId,
    );
  }
  for (const a of txResult.currentAdminJaga) {
    const info = txResult.ajInfoMap.get(a.pengawasId);
    await syncAdminJagaEvent(
      a.id,
      info?.nama ?? "",
      parsed.mataPelajaran,
      namaKelas,
      parsed.tanggalUjian,
      parsed.jamMulai,
      parsed.jamSelesai,
      info?.userId,
    );
  }

  revalidatePath("/jadwal-ujian");
  revalidateDashboardTag(DASHBOARD_TAGS.ujian);
  revalidatePath(`/jadwal-ujian/${parsed.id}`);
  revalidatePath("/jadwal-ujian/admin-jaga");
  revalidatePath("/kalender");
  revalidateNotificationPaths();
  for (const task of txResult.emailTasks) await task();
  return {
    ok: true as const,
    data: txResult.row,
    konflikPengawasIds: txResult.konflikIds,
    konflikAdminJagaIds: txResult.konflikAdminJagaIds,
  };
}

// ─── PRE-CHECK KONFLIK (BATCH) ───────────────────────────────────────────────

export type BatchConflictResult = {
  pengawasId: string;
  hasConflict: boolean;
};

/**
 * Pre-check konflik untuk batch pengawas sebelum create/update.
 * Dipanggil dari client untuk menampilkan dialog konfirmasi.
 */
export async function checkBatchConflicts(params: {
  pengawasIds: string[];
  tanggalUjian: string;
  jamMulai: string;
  jamSelesai: string;
  excludeUjianId?: string;
}): Promise<BatchConflictResult[]> {
  await requirePermission("jadwalUjian", "view");
  const { pengawasIds, tanggalUjian, jamMulai, jamSelesai, excludeUjianId } = params;
  if (pengawasIds.length === 0) return [];

  const konflikMap = await buildKonflikMap(
    pengawasIds,
    tanggalUjian,
    jamMulai,
    jamSelesai,
    excludeUjianId ?? "",
  );

  return pengawasIds
    .filter((id) => konflikMap[id])
    .map((id) => ({ pengawasId: id, hasConflict: true }));
}

export async function deleteUjian(id: string) {
  const session = await requirePermission("jadwalUjian", "delete");

  const ujianRows = await db
    .select({ mataPelajaran: jadwalUjian.mataPelajaran })
    .from(jadwalUjian)
    .where(eq(jadwalUjian.id, id));
  if (!ujianRows[0]) return { ok: false as const, error: "Jadwal ujian tidak ditemukan." };

  // Remove calendar events before cascade delete
  await removeUjianEvent(id);
  const penugasanToRemove = await db
    .select({ id: penugasanPengawas.id })
    .from(penugasanPengawas)
    .where(eq(penugasanPengawas.ujianId, id));
  for (const p of penugasanToRemove) {
    await removePenugasanPengawasEvent(p.id);
  }
  const adminJagaToRemove = await db
    .select({ id: adminJaga.id })
    .from(adminJaga)
    .where(eq(adminJaga.ujianId, id));
  for (const a of adminJagaToRemove) {
    await removeAdminJagaEvent(a.id);
  }

  // Cascade delete penugasan_pengawas otomatis via FK
  await db.delete(jadwalUjian).where(eq(jadwalUjian.id, id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "DELETE_JADWAL_UJIAN",
    entitasType: "jadwal_ujian",
    entitasId: id,
    detail: { mataPelajaran: ujianRows[0].mataPelajaran },
  });

  revalidatePath("/jadwal-ujian");
  revalidateDashboardTag(DASHBOARD_TAGS.ujian);
  revalidatePath("/kalender");
  return { ok: true as const };
}

// Kembalikan data mentah untuk diolah XLSX di sisi client
export type UjianExportRow = {
  tanggalUjian: string;
  jamMulai: string;
  jamSelesai: string;
  namaKelas: string;
  program: string;
  tipe: string;
  mode: string;
  mataPelajaran: string[];
  pengawas: string;
  adminJaga: string;
  catatan: string | null;
};

export async function getUjianForExport(filter: UjianFilter = {}): Promise<UjianExportRow[]> {
  await requirePermission("jadwalUjian", "export");

  const conditions = [];
  if (filter.tanggalMulai) conditions.push(gte(jadwalUjian.tanggalUjian, filter.tanggalMulai));
  if (filter.tanggalSelesai) conditions.push(lte(jadwalUjian.tanggalUjian, filter.tanggalSelesai));
  if (filter.kelasId) conditions.push(eq(jadwalUjian.kelasId, filter.kelasId));
  if (filter.program) conditions.push(eq(kelasUjian.program, filter.program));

  const ajSubquery = db.$with("aj_export").as(
    db
      .select({
        ujianId: adminJaga.ujianId,
        namaList: sql<string>`string_agg(coalesce(${users.namaLengkap}, ${pengawas.nama}), ', ' order by coalesce(${users.namaLengkap}, ${pengawas.nama}))`.as("nama_list"),
      })
      .from(adminJaga)
      .leftJoin(pengawas, eq(adminJaga.pengawasId, pengawas.id))
      .leftJoin(users, eq(pengawas.userId, users.id))
      .groupBy(adminJaga.ujianId),
  );

  const rows = await db
    .with(ajSubquery)
    .select({
      tanggalUjian: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
      namaKelas: kelasUjian.namaKelas,
      program: kelasUjian.program,
      tipe: kelasUjian.tipe,
      mode: kelasUjian.mode,
      mataPelajaran: jadwalUjian.mataPelajaran,
      pengawas: sql<string>`coalesce(string_agg(coalesce(${users.namaLengkap}, ${pengawas.nama}), ', ' order by coalesce(${users.namaLengkap}, ${pengawas.nama})), '-')`.as("pengawas"),
      adminJaga: sql<string>`coalesce(${ajSubquery.namaList}, '-')`.as("admin_jaga"),
      catatan: jadwalUjian.catatan,
    })
    .from(jadwalUjian)
    .leftJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
    .leftJoin(penugasanPengawas, eq(penugasanPengawas.ujianId, jadwalUjian.id))
    .leftJoin(pengawas, eq(penugasanPengawas.pengawasId, pengawas.id))
    .leftJoin(users, eq(pengawas.userId, users.id))
    .leftJoin(ajSubquery, eq(ajSubquery.ujianId, jadwalUjian.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .groupBy(jadwalUjian.id, kelasUjian.id, ajSubquery.namaList)
    .orderBy(asc(jadwalUjian.tanggalUjian), asc(jadwalUjian.jamMulai));

  return rows as UjianExportRow[];
}
