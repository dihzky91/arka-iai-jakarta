"use server";

import { eq, and, asc, sql, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { nanoid } from "nanoid";
import { db } from "@/server/db";
import { writeAuditLog } from "@/server/lib/audit";
import {
  kelasPelatihan,
  kelasUjian,
  jadwalUjian,
  penugasanPengawas,
  classSessions,
  programs,
  classTypes,
  auditLog,
} from "@/server/db/schema";
import { requirePermission } from "@/server/actions/auth";
import { getEffectivePengawasNameMap } from "@/server/lib/pengawas-name";

function scheduleKey(date: string, start: string, end: string) {
  return `${date}|${start}|${end}`;
}

export type PreviewData = {
  namaKelas: string;
  program: string;
  tipe: string;
  mode: string;
  lokasi: string | null;
  jadwalList: Array<{
    sessionId: string;
    tanggalUjian: string;
    mataPelajaran: string[];
    jamMulai: string;
    jamSelesai: string;
    alreadyScheduled: boolean;
  }>;
};

export async function previewKelasUjianFromPelatihan(
  kelasPelatihanId: string,
): Promise<PreviewData> {
  await requirePermission("jadwalPelatihan", "view");

  const kelas = await db
    .select({
      namaKelas: kelasPelatihan.namaKelas,
      mode: kelasPelatihan.mode,
      lokasi: kelasPelatihan.lokasi,
      programName: programs.name,
      classTypeName: classTypes.name,
    })
    .from(kelasPelatihan)
    .leftJoin(programs, eq(kelasPelatihan.programId, programs.id))
    .leftJoin(classTypes, eq(kelasPelatihan.classTypeId, classTypes.id))
    .where(eq(kelasPelatihan.id, kelasPelatihanId))
    .then((r) => r[0] ?? null);

  if (!kelas) {
    throw new Error("Kelas pelatihan tidak ditemukan.");
  }

  const examSessions = await db
    .select({
      id: classSessions.id,
      tanggalUjian: classSessions.scheduledDate,
      mataPelajaran: classSessions.examSubjects,
      jamMulai: classSessions.timeSlotStart,
      jamSelesai: classSessions.timeSlotEnd,
    })
    .from(classSessions)
    .where(
      and(
        eq(classSessions.kelasId, kelasPelatihanId),
        eq(classSessions.isExamDay, true),
      ),
    )
    .orderBy(asc(classSessions.scheduledDate));

  const sessionIds = examSessions.map((session) => session.id);
  const scheduledRows = sessionIds.length
    ? await db
        .select({ classSessionId: jadwalUjian.classSessionId })
        .from(jadwalUjian)
        .where(inArray(jadwalUjian.classSessionId, sessionIds))
    : [];
  const scheduledSessionIds = new Set(
    scheduledRows
      .map((row) => row.classSessionId)
      .filter((id): id is string => Boolean(id)),
  );

  const [linkedKelas] = await db
    .select({ id: kelasUjian.id })
    .from(kelasUjian)
    .where(eq(kelasUjian.kelasPelatihanId, kelasPelatihanId))
    .limit(1);
  const legacyJadwal = linkedKelas
    ? await db
        .select({
          tanggalUjian: jadwalUjian.tanggalUjian,
          jamMulai: jadwalUjian.jamMulai,
          jamSelesai: jadwalUjian.jamSelesai,
        })
        .from(jadwalUjian)
        .where(eq(jadwalUjian.kelasId, linkedKelas.id))
    : [];
  const legacyKeys = new Set(
    legacyJadwal.map((row) =>
      scheduleKey(row.tanggalUjian, row.jamMulai, row.jamSelesai),
    ),
  );

  return {
    namaKelas: kelas.namaKelas,
    program: kelas.programName ?? "",
    tipe: kelas.classTypeName ?? "",
    mode: kelas.mode,
    lokasi: kelas.lokasi,
    jadwalList: examSessions.map((s) => ({
      sessionId: s.id,
      tanggalUjian: s.tanggalUjian,
      mataPelajaran: s.mataPelajaran ?? [],
      jamMulai: s.jamMulai,
      jamSelesai: s.jamSelesai,
      alreadyScheduled:
        scheduledSessionIds.has(s.id) ||
        legacyKeys.has(scheduleKey(s.tanggalUjian, s.jamMulai, s.jamSelesai)),
    })),
  };
}

export async function createKelasUjianFromPelatihan(
  kelasPelatihanId: string,
  sessionIds?: string[],
) {
  const session = await requirePermission("jadwalPelatihan", "manage");

  const existing = await db
    .select({ id: kelasUjian.id })
    .from(kelasUjian)
    .where(eq(kelasUjian.kelasPelatihanId, kelasPelatihanId))
    .then((r) => r[0] ?? null);

  const kelas = await db
    .select({
      namaKelas: kelasPelatihan.namaKelas,
      mode: kelasPelatihan.mode,
      lokasi: kelasPelatihan.lokasi,
      programName: programs.name,
      classTypeName: classTypes.name,
    })
    .from(kelasPelatihan)
    .leftJoin(programs, eq(kelasPelatihan.programId, programs.id))
    .leftJoin(classTypes, eq(kelasPelatihan.classTypeId, classTypes.id))
    .where(eq(kelasPelatihan.id, kelasPelatihanId))
    .then((r) => r[0] ?? null);

  if (!kelas) {
    return { ok: false as const, error: "Kelas pelatihan tidak ditemukan." };
  }

  const examSessions = await db
    .select({
      id: classSessions.id,
      scheduledDate: classSessions.scheduledDate,
      examSubjects: classSessions.examSubjects,
      timeSlotStart: classSessions.timeSlotStart,
      timeSlotEnd: classSessions.timeSlotEnd,
    })
    .from(classSessions)
    .where(
      and(
        eq(classSessions.kelasId, kelasPelatihanId),
        eq(classSessions.isExamDay, true),
      ),
    )
    .orderBy(asc(classSessions.scheduledDate));

  if (examSessions.length === 0) {
    return {
      ok: false as const,
      error: "Tidak ada sesi ujian (isExamDay) pada kelas pelatihan ini.",
    };
  }

  const requestedIds = sessionIds?.length ? new Set(sessionIds) : null;
  if (requestedIds) {
    const invalid = [...requestedIds].filter(
      (id) => !examSessions.some((exam) => exam.id === id),
    );
    if (invalid.length > 0) {
      return {
        ok: false as const,
        error: "Ada sesi ujian yang tidak valid untuk kelas ini.",
      };
    }
  }

  const candidates = requestedIds
    ? examSessions.filter((exam) => requestedIds.has(exam.id))
    : examSessions;

  if (candidates.length === 0) {
    return {
      ok: false as const,
      error: "Pilih minimal satu sesi ujian.",
    };
  }

  const candidateIds = candidates.map((exam) => exam.id);
  const scheduledRows = await db
    .select({ classSessionId: jadwalUjian.classSessionId })
    .from(jadwalUjian)
    .where(inArray(jadwalUjian.classSessionId, candidateIds));
  const scheduledSessionIds = new Set(
    scheduledRows
      .map((row) => row.classSessionId)
      .filter((id): id is string => Boolean(id)),
  );

  // Legacy linked classes belum punya class_session_id; cocokkan lewat
  // tanggal + jam agar tidak membuat jadwal duplikat.
  const existingJadwal = existing
    ? await db
        .select({
          tanggalUjian: jadwalUjian.tanggalUjian,
          jamMulai: jadwalUjian.jamMulai,
          jamSelesai: jadwalUjian.jamSelesai,
        })
        .from(jadwalUjian)
        .where(eq(jadwalUjian.kelasId, existing.id))
    : [];
  const existingKeys = new Set(
    existingJadwal.map((row) =>
      scheduleKey(row.tanggalUjian, row.jamMulai, row.jamSelesai),
    ),
  );

  const toCreate = candidates.filter((exam) => {
    if (scheduledSessionIds.has(exam.id)) return false;
    return !existingKeys.has(
      scheduleKey(exam.scheduledDate, exam.timeSlotStart, exam.timeSlotEnd),
    );
  });

  if (toCreate.length === 0) {
    return {
      ok: false as const,
      error: "Sesi ujian yang dipilih sudah memiliki jadwal ujian.",
    };
  }

  const kelasUjianId = existing?.id ?? nanoid();

  if (!existing) {
    const [createdKelas] = await db
      .insert(kelasUjian)
      .values({
        id: kelasUjianId,
        namaKelas: kelas.namaKelas,
        program: kelas.programName ?? "",
        tipe: kelas.classTypeName ?? "",
        mode: kelas.mode,
        lokasi: kelas.lokasi,
        kelasPelatihanId,
      })
      .returning();

    if (!createdKelas) {
      throw new Error("Gagal membuat kelas ujian.");
    }
  }

  const jadwalData = toCreate.map((exam) => ({
    id: nanoid(),
    kelasId: kelasUjianId,
    classSessionId: exam.id,
    mataPelajaran: exam.examSubjects ?? [],
    tanggalUjian: exam.scheduledDate,
    jamMulai: exam.timeSlotStart,
    jamSelesai: exam.timeSlotEnd,
  }));

  await db.insert(jadwalUjian).values(jadwalData);

  await writeAuditLog({
    userId: session.user.id,
    aksi: existing
      ? "ADD_JADWAL_UJIAN_FROM_PELATIHAN"
      : "CREATE_KELAS_UJIAN_FROM_PELATIHAN",
    entitasType: "kelas_ujian",
    entitasId: kelasUjianId,
    detail: {
      kelasPelatihanId,
      namaKelas: kelas.namaKelas,
      jadwalCount: jadwalData.length,
      classSessionIds: toCreate.map((exam) => exam.id),
    },
  });

  revalidatePath("/jadwal-otomatis");
  revalidatePath(`/jadwal-otomatis/${kelasPelatihanId}`);
  revalidatePath("/jadwal-ujian");
  revalidatePath("/jadwal-ujian/kelas");
  revalidatePath("/jadwal-otomatis/master-data");

  return {
    ok: true as const,
    data: { kelasUjianId, jadwalUjianCount: jadwalData.length },
  };
}

export type UjianRingkasRow = {
  id: string;
  mataPelajaran: string[];
  tanggalUjian: string;
  jamMulai: string;
  jamSelesai: string;
  jumlahPengawas: number;
  adaKonflik: boolean;
  pengawas: Array<{ id: string; nama: string; konflik: boolean }>;
};

/**
 * Ringkasan jadwal ujian untuk satu kelas pelatihan, termasuk pengawas dan
 * status konflik. Dipakai di tab Ujian & Kesiapan pada detail kelas.
 */
export async function getUjianByKelasPelatihan(
  kelasPelatihanId: string,
): Promise<{ kelasUjianId: string | null; rows: UjianRingkasRow[] }> {
  await requirePermission("jadwalUjian", "view");

  const [linked] = await db
    .select({ id: kelasUjian.id })
    .from(kelasUjian)
    .where(eq(kelasUjian.kelasPelatihanId, kelasPelatihanId))
    .limit(1);

  if (!linked) return { kelasUjianId: null, rows: [] };

  const exams = await db
    .select({
      id: jadwalUjian.id,
      mataPelajaran: jadwalUjian.mataPelajaran,
      tanggalUjian: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
    })
    .from(jadwalUjian)
    .where(eq(jadwalUjian.kelasId, linked.id))
    .orderBy(asc(jadwalUjian.tanggalUjian), asc(jadwalUjian.jamMulai));

  const examIds = exams.map((exam) => exam.id);
  const assignments = examIds.length
    ? await db
        .select({
          ujianId: penugasanPengawas.ujianId,
          pengawasId: penugasanPengawas.pengawasId,
          konflik: penugasanPengawas.konflik,
        })
        .from(penugasanPengawas)
        .where(inArray(penugasanPengawas.ujianId, examIds))
    : [];

  const nameMap = await getEffectivePengawasNameMap(
    assignments.map((item) => item.pengawasId),
  );

  return {
    kelasUjianId: linked.id,
    rows: exams.map((exam) => {
      const pengawas = assignments
        .filter((item) => item.ujianId === exam.id)
        .map((item) => ({
          id: item.pengawasId,
          nama: nameMap.get(item.pengawasId) ?? item.pengawasId,
          konflik: item.konflik,
        }));
      return {
        ...exam,
        jumlahPengawas: pengawas.length,
        adaKonflik: pengawas.some((item) => item.konflik),
        pengawas,
      };
    }),
  };
}

export type KelasUjianLinked = {
  id: string;
  namaKelas: string;
  program: string;
  tipe: string;
  mode: string;
  lokasi: string | null;
  jumlahUjian: number;
  createdAt: Date;
};

export async function getKelasUjianByPelatihan(
  kelasPelatihanId: string,
): Promise<KelasUjianLinked | null> {
  await requirePermission("jadwalPelatihan", "view");

  const row = await db
    .select({
      id: kelasUjian.id,
      namaKelas: kelasUjian.namaKelas,
      program: kelasUjian.program,
      tipe: kelasUjian.tipe,
      mode: kelasUjian.mode,
      lokasi: kelasUjian.lokasi,
      jumlahUjian:
        sql<number>`COALESCE((SELECT COUNT(*) FROM ${jadwalUjian} WHERE ${jadwalUjian.kelasId} = ${kelasUjian.id})::int, 0)`.as(
          "jumlah_ujian",
        ),
      createdAt: kelasUjian.createdAt,
    })
    .from(kelasUjian)
    .where(eq(kelasUjian.kelasPelatihanId, kelasPelatihanId))
    .then((r) => r[0] ?? null);

  return row as KelasUjianLinked | null;
}
