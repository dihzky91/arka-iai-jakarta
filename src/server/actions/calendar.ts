"use server";

import { updateTag } from "next/cache";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { db } from "@/server/db";
import {
  calendarEvents,
  type CalendarEvent,
  disposisi,
  suratKeluar,
  jadwalUjian,
  kelasUjian,
  penugasanPengawas,
  pengawas,
  adminJaga,
  jadwalAdminJaga as jadwalAdminJagaTable,
  pengajuanCuti,
  cutiBersama,
  nationalHolidays,
  pengajuanLembur,
  pengajuanPenugasan,
  coursePauses,
  classSessions,
  makeupSessions,
  kelasPelatihan,
  projects,
  projectMilestones,
  users,
} from "@/server/db/schema";
import { getEffectivePengawasInfoMap } from "@/server/lib/pengawas-name";
import { eq, and, gte, lte, desc, asc, or, inArray, ne, isNotNull, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import { addDaysToIsoDate, parseIsoDateTimeInJakarta } from "@/lib/utils";
import { requireSession, requirePermission, getCurrentUserAccess } from "./auth";
import { projectVisibilityCondition } from "@/server/lib/project-visibility";

export interface CalendarEventInput {
  title: string;
  description?: string;
  eventType: typeof calendarEvents.$inferInsert.eventType;
  entitasType?: string;
  entitasId?: string;
  startDate: Date;
  endDate?: Date;
  allDay?: boolean;
  userId?: string;
  isPublic?: boolean;
}

export async function createCalendarEvent(input: CalendarEventInput): Promise<CalendarEvent> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  const result = await db
    .insert(calendarEvents)
    .values({
      id: nanoid(),
      title: input.title,
      description: input.description ?? null,
      eventType: input.eventType,
      entitasType: input.entitasType ?? null,
      entitasId: input.entitasId ?? null,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      allDay: input.allDay ?? false,
      userId: input.userId ?? null,
      isPublic: input.isPublic ?? false,
    })
    .returning();

  if (!result[0]) {
    throw new Error("Failed to create calendar event");
  }

  updateTag(DASHBOARD_TAGS.agenda);
  return result[0];
}

export async function getCalendarEvents(options?: {
  userId?: string;
  startDate?: Date;
  endDate?: Date;
  eventType?: string;
  includePublic?: boolean;
}): Promise<CalendarEvent[]> {
  const session = await requireSession();
  const viewerId = session.user.id;
  const conditions: ReturnType<typeof eq>[] = [];

  // CP-09A: userId dari klien tidak dipercaya. Agenda pribadi hanya untuk pemiliknya;
  // pengguna lain hanya mendapat agenda publik milik userId yang diminta.
  if (!options?.userId || options.userId === viewerId) {
    conditions.push(
      (options?.includePublic === false
        ? eq(calendarEvents.userId, viewerId)
        : or(eq(calendarEvents.userId, viewerId), eq(calendarEvents.isPublic, true))) as ReturnType<typeof eq>,
    );
  } else {
    conditions.push(
      and(eq(calendarEvents.userId, options.userId), eq(calendarEvents.isPublic, true)) as ReturnType<typeof eq>,
    );
  }
  // Baris sinkronisasi project (lama) tidak boleh keluar lewat jalur ini.
  conditions.push(
    or(isNull(calendarEvents.entitasType), ne(calendarEvents.entitasType, "project")) as ReturnType<typeof eq>,
  );

  if (options?.startDate) {
    conditions.push(gte(calendarEvents.startDate, options.startDate));
  }

  if (options?.endDate) {
    conditions.push(lte(calendarEvents.startDate, options.endDate));
  }

  if (options?.eventType) {
    conditions.push(eq(calendarEvents.eventType, options.eventType as typeof calendarEvents.$inferInsert.eventType));
  }

  const results = await db
    .select()
    .from(calendarEvents)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(calendarEvents.startDate));

  return results;
}

export async function getCalendarEventsByMonth(
  year: number,
  month: number,
  userId?: string
): Promise<CalendarEvent[]> {
  await requireSession();
  const monthText = String(month).padStart(2, "0");
  const startIso = `${year}-${monthText}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const endIso = `${year}-${monthText}-${String(lastDay).padStart(2, "0")}`;
  const start = parseIsoDateTimeInJakarta(startIso, "00:00");
  const end = parseIsoDateTimeInJakarta(endIso, "23:59");

  return getCalendarEvents({
    userId,
    startDate: start,
    endDate: end,
    includePublic: true,
  });
}

export async function updateCalendarEvent(
  eventId: string,
  input: Partial<CalendarEventInput>,
  userId: string
): Promise<CalendarEvent> {
  const session = await requireSession();
  if (userId !== session.user.id) throw new Error("Forbidden");
  const updateData: Partial<typeof calendarEvents.$inferInsert> = {};

  if (input.title !== undefined) updateData.title = input.title;
  if (input.description !== undefined) updateData.description = input.description;
  if (input.eventType !== undefined) updateData.eventType = input.eventType;
  if (input.startDate !== undefined) updateData.startDate = input.startDate;
  if (input.endDate !== undefined) updateData.endDate = input.endDate;
  if (input.allDay !== undefined) updateData.allDay = input.allDay;
  if (input.isPublic !== undefined) updateData.isPublic = input.isPublic;

  updateData.updatedAt = new Date();

  const result = await db
    .update(calendarEvents)
    .set(updateData)
    .where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.userId, userId)))
    .returning();

  if (!result[0]) {
    throw new Error("Failed to update calendar event");
  }

  updateTag(DASHBOARD_TAGS.agenda);
  return result[0];
}

export async function deleteCalendarEvent(eventId: string, userId: string): Promise<void> {
  const session = await requireSession();
  if (userId !== session.user.id) throw new Error("Forbidden");
  await db
    .delete(calendarEvents)
    .where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.userId, userId)));
  updateTag(DASHBOARD_TAGS.agenda);

}

// Sync disposisi deadline to calendar
export async function syncDisposisiDeadline(
  disposisiId: string,
  suratPerihal: string,
  batasWaktu: Date,
  userId: string
): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  // Check if event already exists
  const existing = await db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.entitasType, "disposisi"),
        eq(calendarEvents.entitasId, disposisiId),
        eq(calendarEvents.eventType, "disposisi_deadline")
      )
    );

  const existingEvent = existing[0];
  if (existingEvent) {
    // Update existing event
    await db
      .update(calendarEvents)
      .set({
        startDate: batasWaktu,
        title: `Deadline: ${suratPerihal}`,
        updatedAt: new Date(),
      })
      .where(eq(calendarEvents.id, existingEvent.id));
    updateTag(DASHBOARD_TAGS.agenda);
  } else {
    // Create new event
    await createCalendarEvent({
      title: `Deadline: ${suratPerihal}`,
      description: `Batas waktu menyelesaikan disposisi untuk surat: ${suratPerihal}`,
      eventType: "disposisi_deadline",
      entitasType: "disposisi",
      entitasId: disposisiId,
      startDate: batasWaktu,
      allDay: true,
      userId,
      isPublic: false,
    });
  }
}

// Sync surat keluar workflow to calendar
export async function syncSuratKeluarEvent(
  suratId: string,
  perihal: string,
  status: string,
  userId: string
): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  const eventTitle = `Surat Keluar: ${perihal}`;

  // Check if event already exists
  const existing = await db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.entitasType, "surat_keluar"),
        eq(calendarEvents.entitasId, suratId)
      )
    );

  const existingEvent = existing[0];
  if (existingEvent) {
    // Update existing event
    await db
      .update(calendarEvents)
      .set({
        title: eventTitle,
        description: `Status: ${status}`,
        updatedAt: new Date(),
      })
      .where(eq(calendarEvents.id, existingEvent.id));
    updateTag(DASHBOARD_TAGS.agenda);
  } else {
    // Create new event
    await createCalendarEvent({
      title: eventTitle,
      description: `Surat keluar dalam proses. Status: ${status}`,
      eventType: "surat_deadline",
      entitasType: "surat_keluar",
      entitasId: suratId,
      startDate: new Date(),
      allDay: true,
      userId,
      isPublic: false,
    });
  }
}

// ─── UJIAN SYNC ───────────────────────────────────────────────────────────────

export async function syncUjianEvent(
  ujianId: string,
  mataPelajaran: string[],
  namaKelas: string,
  tanggalUjian: string,
  jamMulai: string,
  jamSelesai: string,
  catatan: string | null,
  pengawasNama: string[],
  adminJagaNama: string[],
): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  const title = `Ujian: ${mataPelajaran.join(", ")} - ${namaKelas}`;
  const startDate = parseIsoDateTimeInJakarta(tanggalUjian, jamMulai);
  const endDate = parseIsoDateTimeInJakarta(tanggalUjian, jamSelesai);
  const descParts: string[] = [];
  if (catatan) descParts.push(catatan);
  if (pengawasNama.length > 0) descParts.push(`Pengawas: ${pengawasNama.join(", ")}`);
  if (adminJagaNama.length > 0) descParts.push(`Admin jaga: ${adminJagaNama.join(", ")}`);

  const existing = await db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.entitasType, "ujian"),
        eq(calendarEvents.entitasId, ujianId),
        eq(calendarEvents.eventType, "ujian"),
      ),
    );

  if (existing[0]) {
    await db
      .update(calendarEvents)
      .set({ title, startDate, endDate, description: descParts.join(" | ") || undefined, updatedAt: new Date() })
      .where(eq(calendarEvents.id, existing[0].id));
    updateTag(DASHBOARD_TAGS.agenda);
  } else {
    await createCalendarEvent({
      title,
      description: descParts.join(" | ") || undefined,
      eventType: "ujian" as typeof calendarEvents.$inferInsert.eventType,
      entitasType: "ujian",
      entitasId: ujianId,
      startDate,
      endDate,
      allDay: false,
      isPublic: true,
    });
  }
}

export async function removeUjianEvent(ujianId: string): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  await db
    .delete(calendarEvents)
    .where(
      and(eq(calendarEvents.entitasType, "ujian"), eq(calendarEvents.entitasId, ujianId)),
    );
  updateTag(DASHBOARD_TAGS.agenda);
}

export async function syncPenugasanPengawasEvent(
  penugasanId: string,
  pengawasNama: string,
  mataPelajaran: string[],
  namaKelas: string,
  tanggalUjian: string,
  jamMulai: string,
  jamSelesai: string,
  userId?: string | null,
): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  const title = `Pengawas: ${pengawasNama} — ${mataPelajaran.join(", ")}`;
  const startDate = parseIsoDateTimeInJakarta(tanggalUjian, jamMulai);
  const endDate = parseIsoDateTimeInJakarta(tanggalUjian, jamSelesai);

  const existing = await db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.entitasType, "ujian_pengawas"),
        eq(calendarEvents.entitasId, penugasanId),
      ),
    );

  if (existing[0]) {
    await db
      .update(calendarEvents)
      .set({
        title,
        description: `Kelas: ${namaKelas}`,
        startDate,
        endDate,
        userId: userId ?? null,
        isPublic: true,
        updatedAt: new Date(),
      })
      .where(eq(calendarEvents.id, existing[0].id));
    updateTag(DASHBOARD_TAGS.agenda);
  } else {
    await createCalendarEvent({
      title,
      description: `Kelas: ${namaKelas}`,
      eventType: "ujian_pengawas" as typeof calendarEvents.$inferInsert.eventType,
      entitasType: "ujian_pengawas",
      entitasId: penugasanId,
      startDate,
      endDate,
      allDay: false,
      userId: userId ?? undefined,
      isPublic: true,
    });
  }
}

export async function removePenugasanPengawasEvent(penugasanId: string): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  await db
    .delete(calendarEvents)
    .where(
      and(eq(calendarEvents.entitasType, "ujian_pengawas"), eq(calendarEvents.entitasId, penugasanId)),
    );
  updateTag(DASHBOARD_TAGS.agenda);
}

export async function syncAdminJagaEvent(
  adminJagaId: string,
  pengawasNama: string,
  mataPelajaran: string[],
  namaKelas: string,
  tanggalUjian: string,
  jamMulai: string,
  jamSelesai: string,
  userId?: string | null,
): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  const title = `Admin Jaga: ${pengawasNama} — ${mataPelajaran.join(", ")}`;
  const startDate = parseIsoDateTimeInJakarta(tanggalUjian, jamMulai);
  const endDate = parseIsoDateTimeInJakarta(tanggalUjian, jamSelesai);

  const existing = await db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.entitasType, "admin_jaga"),
        eq(calendarEvents.entitasId, adminJagaId),
      ),
    );

  if (existing[0]) {
    await db
      .update(calendarEvents)
      .set({
        title,
        description: `Kelas: ${namaKelas}`,
        startDate,
        endDate,
        userId: userId ?? null,
        isPublic: true,
        updatedAt: new Date(),
      })
      .where(eq(calendarEvents.id, existing[0].id));
    updateTag(DASHBOARD_TAGS.agenda);
  } else {
    await createCalendarEvent({
      title,
      description: `Kelas: ${namaKelas}`,
      eventType: "admin_jaga" as typeof calendarEvents.$inferInsert.eventType,
      entitasType: "admin_jaga",
      entitasId: adminJagaId,
      startDate,
      endDate,
      allDay: false,
      userId: userId ?? undefined,
      isPublic: true,
    });
  }
}

export async function removeAdminJagaEvent(adminJagaId: string): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  await db
    .delete(calendarEvents)
    .where(
      and(eq(calendarEvents.entitasType, "admin_jaga"), eq(calendarEvents.entitasId, adminJagaId)),
    );
  updateTag(DASHBOARD_TAGS.agenda);
}

export async function syncJadwalAdminJagaEvent(
  jadwalId: string,
  pengawasNama: string,
  kelasNama: string,
  tanggal: string,
  jamMulai: string | null,
  jamSelesai: string | null,
  materi: string,
  userId?: string | null,
): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  const title = `Admin Jaga: ${pengawasNama} — ${materi}`;
  const startDate = parseIsoDateTimeInJakarta(tanggal, jamMulai ?? "17:15");
  const endDate = parseIsoDateTimeInJakarta(tanggal, jamSelesai ?? "21:30");

  const existing = await db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.entitasType, "jadwal_admin_jaga"),
        eq(calendarEvents.entitasId, jadwalId),
      ),
    );

  if (existing[0]) {
    await db
      .update(calendarEvents)
      .set({
        title,
        description: `Kelas: ${kelasNama}`,
        startDate,
        endDate,
        userId: userId ?? null,
        isPublic: true,
        updatedAt: new Date(),
      })
      .where(eq(calendarEvents.id, existing[0].id));
    updateTag(DASHBOARD_TAGS.agenda);
  } else {
    await createCalendarEvent({
      title,
      description: `Kelas: ${kelasNama}`,
      eventType: "admin_jaga" as typeof calendarEvents.$inferInsert.eventType,
      entitasType: "jadwal_admin_jaga",
      entitasId: jadwalId,
      startDate,
      endDate,
      allDay: false,
      userId: userId ?? undefined,
      isPublic: true,
    });
  }
}

export async function removeJadwalAdminJagaEvent(jadwalId: string): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  await db
    .delete(calendarEvents)
    .where(
      and(eq(calendarEvents.entitasType, "jadwal_admin_jaga"), eq(calendarEvents.entitasId, jadwalId)),
    );
  updateTag(DASHBOARD_TAGS.agenda);
}

// ─── BACKFILL ─────────────────────────────────────────────────────────────────
// Sinkronisasi data ujian/pengawas/admin yang sudah ada ke calendar

export async function backfillCalendarEvents(): Promise<void> {
  await requirePermission("pengaturan", "manage");

  // Hapus semua event hasil sync terdahulu (idempotent — delete all, recreate all)
  await db.delete(calendarEvents).where(
    inArray(calendarEvents.entitasType, ["ujian", "ujian_pengawas", "admin_jaga", "jadwal_admin_jaga"]),
  );
  updateTag(DASHBOARD_TAGS.agenda);

  // Backfill jadwalUjian + penugasanPengawas + adminJaga (linked to exam)
  const allUjian = await db
    .select({
      id: jadwalUjian.id,
      mataPelajaran: jadwalUjian.mataPelajaran,
      tanggalUjian: jadwalUjian.tanggalUjian,
      jamMulai: jadwalUjian.jamMulai,
      jamSelesai: jadwalUjian.jamSelesai,
      catatan: jadwalUjian.catatan,
      kelasId: jadwalUjian.kelasId,
    })
    .from(jadwalUjian);

  const kelasIds = [...new Set(allUjian.map((u) => u.kelasId))];
  const kelasMapArr = kelasIds.length > 0
    ? await db.select({ id: kelasUjian.id, namaKelas: kelasUjian.namaKelas }).from(kelasUjian).where(inArray(kelasUjian.id, kelasIds))
    : [];
  const kelasMap = new Map(kelasMapArr.map((k) => [k.id, k.namaKelas]));

  for (const ujian of allUjian) {
    const namaKelas = kelasMap.get(ujian.kelasId) ?? "";

    const penugasans = await db
      .select({ id: penugasanPengawas.id, pengawasId: penugasanPengawas.pengawasId })
      .from(penugasanPengawas)
      .where(eq(penugasanPengawas.ujianId, ujian.id));

    const pengawasIds = penugasans.map((p) => p.pengawasId);
    const pengawasInfoMap = await getEffectivePengawasInfoMap(pengawasIds);
    const pengawasNama = pengawasIds.map((pid) => pengawasInfoMap.get(pid)?.nama ?? "");

    const adminJagas = await db
      .select({ id: adminJaga.id, pengawasId: adminJaga.pengawasId })
      .from(adminJaga)
      .where(eq(adminJaga.ujianId, ujian.id));

    const adminJagaIds = adminJagas.map((a) => a.pengawasId);
    const adminJagaInfoMap = await getEffectivePengawasInfoMap(adminJagaIds);
    const adminJagaNama = adminJagaIds.map((aid) => adminJagaInfoMap.get(aid)?.nama ?? "");

    await syncUjianEvent(ujian.id, ujian.mataPelajaran, namaKelas, ujian.tanggalUjian, ujian.jamMulai, ujian.jamSelesai, ujian.catatan, pengawasNama, adminJagaNama);

    for (const p of penugasans) {
      const info = pengawasInfoMap.get(p.pengawasId);
      await syncPenugasanPengawasEvent(
        p.id,
        info?.nama ?? "",
        ujian.mataPelajaran,
        namaKelas,
        ujian.tanggalUjian,
        ujian.jamMulai,
        ujian.jamSelesai,
        info?.userId,
      );
    }

    for (const a of adminJagas) {
      const info = adminJagaInfoMap.get(a.pengawasId);
      await syncAdminJagaEvent(
        a.id,
        info?.nama ?? "",
        ujian.mataPelajaran,
        namaKelas,
        ujian.tanggalUjian,
        ujian.jamMulai,
        ujian.jamSelesai,
        info?.userId,
      );
    }
  }

  // Backfill jadwalAdminJaga (standalone, not linked to exam)
  const allJadwalAdminJaga = await db
    .select({
      id: jadwalAdminJagaTable.id,
      kelasId: jadwalAdminJagaTable.kelasId,
      tanggal: jadwalAdminJagaTable.tanggal,
      jamMulai: jadwalAdminJagaTable.jamMulai,
      jamSelesai: jadwalAdminJagaTable.jamSelesai,
      materi: jadwalAdminJagaTable.materi,
      pengawasId: jadwalAdminJagaTable.pengawasId,
    })
    .from(jadwalAdminJagaTable);

  const jajKelasIds = [...new Set(allJadwalAdminJaga.map((j) => j.kelasId))];
  const jajKelasMapArr = jajKelasIds.length > 0
    ? await db.select({ id: kelasUjian.id, namaKelas: kelasUjian.namaKelas }).from(kelasUjian).where(inArray(kelasUjian.id, jajKelasIds))
    : [];
  const jajKelasMap = new Map(jajKelasMapArr.map((k) => [k.id, k.namaKelas]));
  const jajPengawasInfoMap = await getEffectivePengawasInfoMap(
    allJadwalAdminJaga.map((j) => j.pengawasId),
  );

  for (const j of allJadwalAdminJaga) {
    const info = jajPengawasInfoMap.get(j.pengawasId);
    const jajNamaKelas = jajKelasMap.get(j.kelasId) ?? "";

    if (info) {
      await syncJadwalAdminJagaEvent(
        j.id,
        info.nama,
        jajNamaKelas,
        j.tanggal,
        j.jamMulai,
        j.jamSelesai,
        j.materi,
        info.userId,
      );
    }
  }
}

// Get upcoming deadlines
export async function getUpcomingDeadlines(
  userId: string,
  daysAhead: number = 7
): Promise<CalendarEvent[]> {
  const session = await requireSession();
  if (userId !== session.user.id) throw new Error("Forbidden");
  const now = new Date();
  const future = new Date();
  future.setDate(now.getDate() + daysAhead);

  return db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.userId, userId),
        gte(calendarEvents.startDate, now),
        lte(calendarEvents.startDate, future),
        eq(calendarEvents.eventType, "disposisi_deadline")
      )
    )
    .orderBy(calendarEvents.startDate);
}

// ─── PROJECT SYNC ─────────────────────────────────────────────────────────────

export async function syncProjectToCalendar(
  projectId: string,
  projectTitle: string,
  startDate: Date,
  endDate: Date,
): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  const existing = await db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.entitasType, "project"),
        eq(calendarEvents.entitasId, projectId),
        eq(calendarEvents.eventType, "other"),
      ),
    );

  if (existing[0]) {
    await db
      .update(calendarEvents)
      .set({
        title: `Project: ${projectTitle}`,
        startDate,
        endDate,
        updatedAt: new Date(),
      })
      .where(eq(calendarEvents.id, existing[0].id));
    updateTag(DASHBOARD_TAGS.agenda);
  } else {
    await createCalendarEvent({
      title: `Project: ${projectTitle}`,
      description: `Project: ${projectTitle}`,
      eventType: "other",
      entitasType: "project",
      entitasId: projectId,
      startDate,
      endDate,
      allDay: true,
      isPublic: true,
    });
  }
}

export async function removeProjectCalendarEvent(projectId: string): Promise<void> {
  await requireSession(); // CP-09A: server action terekspos; wajib sesi
  await db
    .delete(calendarEvents)
    .where(
      and(eq(calendarEvents.entitasType, "project"), eq(calendarEvents.entitasId, projectId)),
    );
  updateTag(DASHBOARD_TAGS.agenda);
}

// ─── UNIFIED CALENDAR FEED (OPTIMIZED FOR NEON) ───────────────────────────────

export type CalendarFeedCategory =
  | "ujian"
  | "ujian_pengawas"
  | "admin_jaga"
  | "kelas_pelatihan"
  | "cuti"
  | "hari_libur"
  | "lembur"
  | "penugasan"
  | "project"
  | "disposisi_deadline"
  | "surat_deadline"
  | "rapat"
  | "reminder"
  | "other";

export interface CalendarFeedItem {
  id: string;
  sourceId: string;
  title: string;
  description: string | null;
  category: CalendarFeedCategory;
  /** YYYY-MM-DD in Asia/Jakarta */
  startDateIso: string;
  /** YYYY-MM-DD in Asia/Jakarta (inclusive for multi-day) */
  endDateIso: string;
  /** HH:mm in Asia/Jakarta, null if allDay */
  startTime: string | null;
  /** HH:mm in Asia/Jakarta, null if allDay or open-ended */
  endTime: string | null;
  allDay: boolean;
  userId: string | null;
  isPublic: boolean;
  isMine: boolean;
  isMyDuty: boolean;
  canEdit: boolean;
  href: string | null;
  meta?: {
    location?: string | null;
    statusLabel?: string | null;
    badgeText?: string | null;
    personName?: string | null;
    kelasNama?: string | null;
  };
}

type ProjectCalendarRow = {
  id: string;
  title: string;
  startDate: string | null;
  endDate: string | null;
  lokasi: string | null;
  waktuMulai: string | null;
  waktuSelesai: string | null;
  status: (typeof projects.$inferSelect)["status"];
};

type MilestoneCalendarRow = {
  id: string;
  projectId: string;
  projectTitle: string;
  title: string;
  targetDate: string | null;
  isCompleted: boolean;
};

export interface CalendarMonthFeedResult {
  monthKey: string;
  items: CalendarFeedItem[];
  canSeeAllHrEvents: boolean;
}

const jakartaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const jakartaTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function toJakartaDateIso(d: Date): string {
  return jakartaDateFormatter.format(d);
}

function toJakartaTimeHm(d: Date): string {
  return jakartaTimeFormatter.format(d);
}

function computeMonthGridIsoRange(year: number, month: number): {
  startIso: string;
  endIso: string;
} {
  // Include 6-day buffer before & after the month so leading/trailing calendar grid days
  // and week views spanning month boundaries are covered in a single query.
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const lastOfMonth = new Date(Date.UTC(year, month, 0));

  const startBuf = new Date(firstOfMonth);
  startBuf.setUTCDate(startBuf.getUTCDate() - 6);

  const endBuf = new Date(lastOfMonth);
  endBuf.setUTCDate(endBuf.getUTCDate() + 6);

  const fmt = (dt: Date) =>
    `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;

  return {
    startIso: fmt(startBuf),
    endIso: fmt(endBuf),
  };
}

function resolveEntityHref(
  entitasType: string | null,
  entitasId: string | null,
): string | null {
  if (!entitasType) return null;
  switch (entitasType) {
    case "project":
    case "project_milestone":
      return entitasId ? `/projects/${entitasId}` : "/projects";
    case "ujian":
    case "ujian_pengawas":
    case "admin_jaga":
    case "jadwal_admin_jaga":
      return "/jadwal-ujian";
    case "disposisi":
      return "/disposisi";
    case "surat_keluar":
      return entitasId ? `/surat-keluar/${entitasId}` : "/surat-keluar";
    default:
      return null;
  }
}

const jenisCutiLabels: Record<string, string> = {
  tahunan: "Cuti Tahunan",
  kompensasi: "Cuti Kompensasi",
  sakit: "Cuti Sakit",
  melahirkan: "Cuti Melahirkan",
  menikah: "Cuti Menikah",
  kematian: "Cuti Kedukaan",
  lainnya: "Cuti Lainnya",
};

const jenisPenugasanLabels: Record<string, string> = {
  pengawas_ujian: "Pengawas Ujian",
  admin_jaga: "Admin Jaga",
  lainnya: "Penugasan Lainnya",
};

const statusPenugasanLabels: Record<string, string> = {
  menunggu_pic: "Menunggu PIC",
  perlu_koreksi: "Perlu Koreksi",
  menunggu_hrd: "Menunggu HRD",
  direkap: "Direkap",
};

/**
 * Fetches all calendar layers for a single month grid window in parallel.
 * Designed to minimize Neon DB round-trips & row transfer:
 * - Strict 1-month (+6d grid buffer) indexed range filters on every table
 * - Minimal column projections (no SELECT *)
 * - Zero N+1 joins (user & class names joined in SQL)
 * - Scoped visibility enforced server-side (cuti public/privacy-safe, lembur & penugasan scoped)
 */
export async function getCalendarMonthFeed(
  year: number,
  month: number,
): Promise<CalendarMonthFeedResult> {
  const session = await requireSession();
  const userId = session.user.id;
  const access = await getCurrentUserAccess();

  const canSeeAllHrEvents = Boolean(
    access?.isSuperAdmin ||
      access?.capabilities.includes("lembur:approve") ||
      access?.capabilities.includes("cuti:approve"),
  );

  // Visibilitas project: butuh projects:view; non-admin hanya project yang ia ikuti.
  const projectsAdmin = Boolean(access?.isSuperAdmin);
  const canViewProjects = projectsAdmin || Boolean(access?.capabilities.includes("projects:view"));

  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const { startIso, endIso } = computeMonthGridIsoRange(year, month);
  const startTs = parseIsoDateTimeInJakarta(startIso, "00:00");
  const endTs = parseIsoDateTimeInJakarta(endIso, "23:59");

  const [
    baseEventsRows,
    cutiRows,
    cutiBersamaRows,
    holidayRows,
    lemburRows,
    penugasanRows,
    classSessionRows,
    makeupSessionRows,
    projectRows,
    milestoneRows,
    pauseRows,
  ] = await Promise.all([
    // 1. Core calendar_events (ujian, pengawas, admin_jaga, disposisi, surat, manual rapat/reminder/other)
    db
      .select({
        id: calendarEvents.id,
        title: calendarEvents.title,
        description: calendarEvents.description,
        eventType: calendarEvents.eventType,
        entitasType: calendarEvents.entitasType,
        entitasId: calendarEvents.entitasId,
        startDate: calendarEvents.startDate,
        endDate: calendarEvents.endDate,
        allDay: calendarEvents.allDay,
        userId: calendarEvents.userId,
        isPublic: calendarEvents.isPublic,
      })
      .from(calendarEvents)
      .where(
        and(
          or(
            eq(calendarEvents.userId, userId),
            eq(calendarEvents.isPublic, true),
          ),
          // Baris sinkronisasi project lama (public) tidak boleh bocor ke non-anggota;
          // project dibaca dari sumber 9/10 dengan otorisasi keanggotaan.
          or(isNull(calendarEvents.entitasType), ne(calendarEvents.entitasType, "project")),
          gte(calendarEvents.startDate, startTs),
          lte(calendarEvents.startDate, endTs),
        ),
      )
      .orderBy(asc(calendarEvents.startDate))
      .catch(() => []),

    // 2. Cuti Pegawai — PUBLIC (approved only, privacy-safe for non-owner/non-HR)
    db
      .select({
        id: pengajuanCuti.id,
        userId: pengajuanCuti.userId,
        namaLengkap: users.namaLengkap,
        jenisCuti: pengajuanCuti.jenisCuti,
        tanggalMulai: pengajuanCuti.tanggalMulai,
        tanggalSelesai: pengajuanCuti.tanggalSelesai,
        jumlahHari: pengajuanCuti.jumlahHari,
        alasan: pengajuanCuti.alasan,
      })
      .from(pengajuanCuti)
      .innerJoin(users, eq(users.id, pengajuanCuti.userId))
      .where(
        and(
          eq(pengajuanCuti.status, "disetujui"),
          lte(pengajuanCuti.tanggalMulai, endIso),
          gte(pengajuanCuti.tanggalSelesai, startIso),
        ),
      )
      .orderBy(asc(pengajuanCuti.tanggalMulai))
      .catch(() => []),

    // 3. Cuti Bersama — PUBLIC
    db
      .select({
        id: cutiBersama.id,
        tanggal: cutiBersama.tanggal,
        keterangan: cutiBersama.keterangan,
      })
      .from(cutiBersama)
      .where(
        and(
          gte(cutiBersama.tanggal, startIso),
          lte(cutiBersama.tanggal, endIso),
        ),
      )
      .orderBy(asc(cutiBersama.tanggal))
      .catch(() => []),

    // 4. National Holidays — PUBLIC
    db
      .select({
        id: nationalHolidays.id,
        date: nationalHolidays.date,
        name: nationalHolidays.name,
      })
      .from(nationalHolidays)
      .where(
        and(
          gte(nationalHolidays.date, startIso),
          lte(nationalHolidays.date, endIso),
        ),
      )
      .orderBy(asc(nationalHolidays.date))
      .catch(() => []),

    // 5. Lembur — SCOPED (self or HR/Approver)
    db
      .select({
        id: pengajuanLembur.id,
        userId: pengajuanLembur.userId,
        namaLengkap: users.namaLengkap,
        tanggal: pengajuanLembur.tanggal,
        jamMulai: pengajuanLembur.jamMulai,
        jamSelesai: pengajuanLembur.jamSelesai,
        alasan: pengajuanLembur.alasan,
        status: pengajuanLembur.status,
      })
      .from(pengajuanLembur)
      .innerJoin(users, eq(users.id, pengajuanLembur.userId))
      .where(
        and(
          gte(pengajuanLembur.tanggal, startIso),
          lte(pengajuanLembur.tanggal, endIso),
          inArray(pengajuanLembur.status, ["disetujui", "diajukan"]),
          canSeeAllHrEvents ? undefined : eq(pengajuanLembur.userId, userId),
        ),
      )
      .orderBy(asc(pengajuanLembur.tanggal))
      .catch(() => []),

    // 6. Penugasan — SCOPED (self, PIC/Atasan, or HR/Approver)
    db
      .select({
        id: pengajuanPenugasan.id,
        userId: pengajuanPenugasan.userId,
        picUserId: pengajuanPenugasan.picUserId,
        namaLengkap: users.namaLengkap,
        jenis: pengajuanPenugasan.jenis,
        namaKelas: pengajuanPenugasan.namaKelas,
        judulKegiatan: pengajuanPenugasan.judulKegiatan,
        tanggal: pengajuanPenugasan.tanggal,
        jamMulai: pengajuanPenugasan.jamMulai,
        jamSelesai: pengajuanPenugasan.jamSelesai,
        lokasi: pengajuanPenugasan.lokasi,
        status: pengajuanPenugasan.status,
      })
      .from(pengajuanPenugasan)
      .innerJoin(users, eq(users.id, pengajuanPenugasan.userId))
      .where(
        and(
          gte(pengajuanPenugasan.tanggal, startIso),
          lte(pengajuanPenugasan.tanggal, endIso),
          ne(pengajuanPenugasan.status, "dibatalkan"),
          canSeeAllHrEvents
            ? undefined
            : or(
                eq(pengajuanPenugasan.userId, userId),
                eq(pengajuanPenugasan.picUserId, userId),
              ),
        ),
      )
      .orderBy(asc(pengajuanPenugasan.tanggal))
      .catch(() => []),

    // 7. Jadwal Kelas (class_sessions) — PUBLIC (active/completed classes, non-cancelled sessions)
    db
      .select({
        id: classSessions.id,
        kelasId: classSessions.kelasId,
        namaKelas: kelasPelatihan.namaKelas,
        mode: kelasPelatihan.mode,
        lokasi: kelasPelatihan.lokasi,
        sessionNumber: classSessions.sessionNumber,
        isExamDay: classSessions.isExamDay,
        examSubjects: classSessions.examSubjects,
        scheduledDate: classSessions.scheduledDate,
        timeSlotStart: classSessions.timeSlotStart,
        timeSlotEnd: classSessions.timeSlotEnd,
        materiName: classSessions.materiName,
        status: classSessions.status,
      })
      .from(classSessions)
      .innerJoin(kelasPelatihan, eq(kelasPelatihan.id, classSessions.kelasId))
      .where(
        and(
          gte(classSessions.scheduledDate, startIso),
          lte(classSessions.scheduledDate, endIso),
          ne(classSessions.status, "cancelled"),
          ne(kelasPelatihan.status, "cancelled"),
        ),
      )
      .orderBy(asc(classSessions.scheduledDate), asc(classSessions.timeSlotStart))
      .catch(() => []),

    // 8. Sesi Pengganti / Makeup (makeup_sessions) — PUBLIC
    db
      .select({
        id: makeupSessions.id,
        kelasId: makeupSessions.kelasId,
        namaKelas: kelasPelatihan.namaKelas,
        mode: kelasPelatihan.mode,
        lokasi: kelasPelatihan.lokasi,
        sessionNumber: makeupSessions.sessionNumber,
        isExamDay: makeupSessions.isExamDay,
        examSubjects: makeupSessions.examSubjects,
        scheduledDate: makeupSessions.scheduledDate,
        timeSlotStart: makeupSessions.timeSlotStart,
        timeSlotEnd: makeupSessions.timeSlotEnd,
        materiName: makeupSessions.materiName,
      })
      .from(makeupSessions)
      .innerJoin(kelasPelatihan, eq(kelasPelatihan.id, makeupSessions.kelasId))
      .where(
        and(
          gte(makeupSessions.scheduledDate, startIso),
          lte(makeupSessions.scheduledDate, endIso),
          ne(makeupSessions.status, "cancelled"),
          ne(kelasPelatihan.status, "cancelled"),
        ),
      )
      .orderBy(asc(makeupSessions.scheduledDate), asc(makeupSessions.timeSlotStart))
      .catch(() => []),

    // 9. Projects (overlapping month window, non-template) — hanya anggota project / admin RBAC
    !canViewProjects ? Promise.resolve([] as ProjectCalendarRow[]) : db
      .select({
        id: projects.id,
        title: projects.title,
        startDate: projects.startDate,
        endDate: projects.endDate,
        lokasi: projects.lokasi,
        waktuMulai: projects.waktuMulai,
        waktuSelesai: projects.waktuSelesai,
        status: projects.status,
      })
      .from(projects)
      .where(
        and(
          eq(projects.isTemplate, false),
          isNotNull(projects.startDate),
          lte(projects.startDate, endIso),
          or(gte(projects.endDate, startIso), gte(projects.startDate, startIso)),
          projectVisibilityCondition(userId, projectsAdmin),
        ),
      )
      .orderBy(asc(projects.startDate))
      .catch(() => []),

    // 10. Project Milestones in month window — mengikuti hak akses project induk
    !canViewProjects ? Promise.resolve([] as MilestoneCalendarRow[]) : db
      .select({
        id: projectMilestones.id,
        projectId: projectMilestones.projectId,
        projectTitle: projects.title,
        title: projectMilestones.title,
        targetDate: projectMilestones.targetDate,
        isCompleted: projectMilestones.isCompleted,
      })
      .from(projectMilestones)
      .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
      .where(
        and(
          eq(projects.isTemplate, false),
          isNotNull(projectMilestones.targetDate),
          gte(projectMilestones.targetDate, startIso),
          lte(projectMilestones.targetDate, endIso),
          projectVisibilityCondition(userId, projectsAdmin),
        ),
      )
      .orderBy(asc(projectMilestones.targetDate))
      .catch(() => []),
    db.select({id:coursePauses.id,kelasId:coursePauses.kelasId,name:kelasPelatihan.namaKelas,start:coursePauses.startDate,end:coursePauses.endDate})
      .from(coursePauses).leftJoin(kelasPelatihan,eq(kelasPelatihan.id,coursePauses.kelasId))
      .where(and(isNull(coursePauses.cancelledAt),or(isNull(coursePauses.kelasId),ne(kelasPelatihan.status,"cancelled")),lte(coursePauses.startDate,endIso),gte(coursePauses.endDate,addDaysToIsoDate(startIso,-1)))),

  ]);

  const items: CalendarFeedItem[] = [];
  for (const p of pauseRows) {
    const common = {sourceId:p.id,category:"kelas_pelatihan" as const,startTime:null,endTime:null,allDay:true,userId:null,isPublic:true,isMine:false,isMyDuty:false,canEdit:false,href:p.kelasId?`/jadwal-otomatis/${p.kelasId}`:"/jadwal-otomatis"};
    if(p.end>=startIso)items.push({...common,id:`pause-${p.id}`,title:`Jeda kursus: ${p.name??"Seluruh kursus"}`,description:"Penanda jeda; sesi tidak diubah otomatis.",startDateIso:p.start,endDateIso:p.end,meta:{badgeText:"Jeda Kursus"}});
    const resume=addDaysToIsoDate(p.end,1);
    if(resume>=startIso&&resume<=endIso)items.push({...common,id:`resume-${p.id}`,title:`Aktif kembali: ${p.name??"Seluruh kursus"}`,description:"Akhir jeda, bukan konfirmasi jadwal sesi.",startDateIso:resume,endDateIso:resume,meta:{badgeText:"Aktif kembali"}});
  }


  // Map 1: Base calendar_events
  // Note: because of SQL NULL semantics on `ne(entitasType, "project")`, also fetch null entitasType cleanly.
  // Actually let's handle NULL entitasType properly in base query above? Wait: `ne(col, 'project')` excludes NULL in SQL!
  // We'll fix that condition cleanly by filtering out project in JS or using isNull(calendarEvents.entitasType).
  for (const row of baseEventsRows) {
    if (row.entitasType === "project") continue;
    const startIsoDate = toJakartaDateIso(row.startDate);
    const endIsoDate = row.endDate ? toJakartaDateIso(row.endDate) : startIsoDate;
    const isMine = row.userId === userId;
    const isMyDuty = Boolean(
      isMine &&
        (row.eventType === "ujian_pengawas" || row.eventType === "admin_jaga"),
    );
    const canEdit = Boolean(!row.entitasType && isMine);

    items.push({
      id: `cal-${row.id}`,
      sourceId: row.id,
      title: row.title,
      description: row.description,
      category: row.eventType as CalendarFeedCategory,
      startDateIso: startIsoDate,
      endDateIso: endIsoDate >= startIsoDate ? endIsoDate : startIsoDate,
      startTime: row.allDay ? null : toJakartaTimeHm(row.startDate),
      endTime: row.allDay || !row.endDate ? null : toJakartaTimeHm(row.endDate),
      allDay: row.allDay,
      userId: row.userId,
      isPublic: row.isPublic,
      isMine,
      isMyDuty,
      canEdit,
      href: resolveEntityHref(row.entitasType, row.entitasId),
    });
  }

  // Map 2: Cuti Pegawai (Public, privacy-safe)
  for (const row of cutiRows) {
    const isOwnerOrHr = row.userId === userId || canSeeAllHrEvents;
    const jenisLabel = jenisCutiLabels[row.jenisCuti] ?? "Cuti";
    const descParts: string[] = [];
    if (isOwnerOrHr) {
      descParts.push(`${jenisLabel} (${row.jumlahHari} hari)`);
      if (row.alasan) descParts.push(row.alasan);
    } else {
      descParts.push(`Sedang cuti (${row.jumlahHari} hari)`);
    }

    items.push({
      id: `cuti-${row.id}`,
      sourceId: row.id,
      title: `Cuti: ${row.namaLengkap}`,
      description: descParts.join(" — "),
      category: "cuti",
      startDateIso: row.tanggalMulai,
      endDateIso: row.tanggalSelesai >= row.tanggalMulai ? row.tanggalSelesai : row.tanggalMulai,
      startTime: null,
      endTime: null,
      allDay: true,
      userId: row.userId,
      isPublic: true,
      isMine: row.userId === userId,
      isMyDuty: false,
      canEdit: false,
      href: isOwnerOrHr ? "/cuti" : null,
      meta: {
        personName: row.namaLengkap,
        badgeText: isOwnerOrHr ? jenisLabel : "Out of Office",
      },
    });
  }

  // Map 3 & 4: Cuti Bersama + National Holidays (deduplicated by date)
  const holidayDateSeen = new Set<string>();
  for (const row of cutiBersamaRows) {
    holidayDateSeen.add(row.tanggal);
    items.push({
      id: `cutibersama-${row.id}`,
      sourceId: String(row.id),
      title: `Cuti Bersama: ${row.keterangan}`,
      description: "Cuti bersama kantor",
      category: "hari_libur",
      startDateIso: row.tanggal,
      endDateIso: row.tanggal,
      startTime: null,
      endTime: null,
      allDay: true,
      userId: null,
      isPublic: true,
      isMine: false,
      isMyDuty: false,
      canEdit: false,
      href: null,
      meta: { badgeText: "Cuti Bersama" },
    });
  }
  for (const row of holidayRows) {
    if (holidayDateSeen.has(row.date)) continue;
    items.push({
      id: `holiday-${row.id}`,
      sourceId: row.id,
      title: row.name,
      description: "Hari libur nasional",
      category: "hari_libur",
      startDateIso: row.date,
      endDateIso: row.date,
      startTime: null,
      endTime: null,
      allDay: true,
      userId: null,
      isPublic: true,
      isMine: false,
      isMyDuty: false,
      canEdit: false,
      href: null,
      meta: { badgeText: "Libur Nasional" },
    });
  }

  // Map 5: Lembur (Scoped)
  for (const row of lemburRows) {
    const isMine = row.userId === userId;
    items.push({
      id: `lembur-${row.id}`,
      sourceId: row.id,
      title: `Lembur: ${row.namaLengkap}`,
      description: row.alasan,
      category: "lembur",
      startDateIso: row.tanggal,
      endDateIso: row.tanggal,
      startTime: row.jamMulai,
      endTime: row.jamSelesai,
      allDay: false,
      userId: row.userId,
      isPublic: false,
      isMine,
      isMyDuty: isMine,
      canEdit: false,
      href: "/lembur",
      meta: {
        personName: row.namaLengkap,
        statusLabel: row.status === "diajukan" ? "Menunggu Persetujuan" : "Disetujui",
      },
    });
  }

  // Map 6: Penugasan (Scoped)
  for (const row of penugasanRows) {
    const isMine = row.userId === userId;
    const jenisLabel = jenisPenugasanLabels[row.jenis] ?? "Penugasan";
    const descParts: string[] = [jenisLabel];
    if (row.namaKelas) descParts.push(`Kelas: ${row.namaKelas}`);
    if (row.lokasi) descParts.push(`Lokasi: ${row.lokasi}`);

    items.push({
      id: `penugasan-${row.id}`,
      sourceId: row.id,
      title: `Penugasan: ${row.namaLengkap} — ${row.judulKegiatan}`,
      description: descParts.join(" · "),
      category: "penugasan",
      startDateIso: row.tanggal,
      endDateIso: row.tanggal,
      startTime: row.jamMulai,
      endTime: row.jamSelesai,
      allDay: false,
      userId: row.userId,
      isPublic: false,
      isMine,
      isMyDuty: isMine,
      canEdit: false,
      href: "/lembur",
      meta: {
        personName: row.namaLengkap,
        location: row.lokasi,
        kelasNama: row.namaKelas,
        statusLabel: statusPenugasanLabels[row.status] ?? row.status,
      },
    });
  }

  // Map 7: Jadwal Kelas (class_sessions)
  for (const row of classSessionRows) {
    const labelMateri = row.isExamDay
      ? `Ujian (${(row.examSubjects ?? []).join(", ") || "Sesi Ujian"})`
      : row.materiName || (row.sessionNumber ? `Sesi ${row.sessionNumber}` : "Sesi Kelas");
    const descParts: string[] = [labelMateri];
    if (row.mode) descParts.push(row.mode === "online" ? "Online" : "Offline");
    if (row.lokasi) descParts.push(row.lokasi);

    items.push({
      id: `kelas-${row.id}`,
      sourceId: row.id,
      title: `${row.namaKelas}${row.sessionNumber ? ` (Sesi ${row.sessionNumber})` : ""}`,
      description: descParts.join(" · "),
      category: "kelas_pelatihan",
      startDateIso: row.scheduledDate,
      endDateIso: row.scheduledDate,
      startTime: row.timeSlotStart,
      endTime: row.timeSlotEnd,
      allDay: false,
      userId: null,
      isPublic: true,
      isMine: false,
      isMyDuty: false,
      canEdit: false,
      href: "/jadwal-otomatis",
      meta: {
        kelasNama: row.namaKelas,
        location: row.lokasi,
        badgeText: row.isExamDay ? "Hari Ujian Kelas" : row.mode === "online" ? "Online" : "Offline",
      },
    });
  }

  // Map 8: Makeup Sessions
  for (const row of makeupSessionRows) {
    const labelMateri = row.isExamDay
      ? `Ujian Pengganti (${(row.examSubjects ?? []).join(", ") || "Sesi Ujian"})`
      : row.materiName || (row.sessionNumber ? `Sesi ${row.sessionNumber}` : "Sesi Pengganti");

    items.push({
      id: `makeup-${row.id}`,
      sourceId: row.id,
      title: `[Pengganti] ${row.namaKelas}`,
      description: `${labelMateri}${row.lokasi ? ` · ${row.lokasi}` : ""}`,
      category: "kelas_pelatihan",
      startDateIso: row.scheduledDate,
      endDateIso: row.scheduledDate,
      startTime: row.timeSlotStart,
      endTime: row.timeSlotEnd,
      allDay: false,
      userId: null,
      isPublic: true,
      isMine: false,
      isMyDuty: false,
      canEdit: false,
      href: "/jadwal-otomatis",
      meta: {
        kelasNama: row.namaKelas,
        location: row.lokasi,
        badgeText: "Sesi Pengganti",
      },
    });
  }

  // Map 9: Projects
  for (const row of projectRows) {
    if (!row.startDate) continue;
    const endDateIso =
      row.endDate && row.endDate >= row.startDate ? row.endDate : row.startDate;
    const hasTime = Boolean(row.waktuMulai);

    items.push({
      id: `project-${row.id}`,
      sourceId: row.id,
      title: `Project: ${row.title}`,
      description:
        row.lokasi
          ? `Lokasi: ${row.lokasi}`
          : endDateIso !== row.startDate
            ? `Periode: ${row.startDate} s/d ${endDateIso}`
            : null,
      category: "project",
      startDateIso: row.startDate,
      endDateIso,
      startTime: hasTime ? row.waktuMulai : null,
      endTime: hasTime ? row.waktuSelesai : null,
      allDay: !hasTime,
      userId: null,
      isPublic: true,
      isMine: false,
      isMyDuty: false,
      canEdit: false,
      href: `/projects/${row.id}`,
      meta: {
        location: row.lokasi,
        badgeText: "Project",
      },
    });
  }

  // Map 10: Project Milestones
  for (const row of milestoneRows) {
    if (!row.targetDate) continue;
    items.push({
      id: `milestone-${row.id}`,
      sourceId: row.id,
      title: `Milestone: ${row.title}`,
      description: `Project: ${row.projectTitle}${row.isCompleted ? " (Selesai)" : ""}`,
      category: "project",
      startDateIso: row.targetDate,
      endDateIso: row.targetDate,
      startTime: null,
      endTime: null,
      allDay: true,
      userId: null,
      isPublic: true,
      isMine: false,
      isMyDuty: false,
      canEdit: false,
      href: `/projects/${row.projectId}`,
      meta: {
        badgeText: row.isCompleted ? "Milestone Selesai" : "Milestone",
      },
    });
  }

  return {
    monthKey,
    items,
    canSeeAllHrEvents,
  };
}

// ─── MANUAL EVENT CRUD (FOR KALENDER UI) ──────────────────────────────────────

export interface ManualCalendarEventInput {
  title: string;
  description?: string | null;
  category: "rapat" | "reminder" | "other";
  /** YYYY-MM-DD */
  startDateIso: string;
  /** YYYY-MM-DD */
  endDateIso?: string;
  /** HH:mm */
  startTime?: string | null;
  /** HH:mm */
  endTime?: string | null;
  allDay: boolean;
  isPublic: boolean;
}

export async function createManualCalendarEvent(
  input: ManualCalendarEventInput,
): Promise<CalendarFeedItem> {
  const session = await requireSession();
  const userId = session.user.id;

  const title = input.title.trim();
  if (!title) throw new Error("Judul agenda wajib diisi");

  const startDateIso = input.startDateIso;
  const endDateIso =
    input.endDateIso && input.endDateIso >= startDateIso
      ? input.endDateIso
      : startDateIso;

  const startDate = parseIsoDateTimeInJakarta(
    startDateIso,
    input.allDay ? "00:00" : input.startTime || "09:00",
  );
  const endDate =
    input.allDay && endDateIso === startDateIso
      ? null
      : parseIsoDateTimeInJakarta(
          endDateIso,
          input.allDay ? "23:59" : input.endTime || input.startTime || "10:00",
        );

  const created = await createCalendarEvent({
    title,
    description: input.description?.trim() || undefined,
    eventType: input.category,
    startDate,
    endDate: endDate ?? undefined,
    allDay: input.allDay,
    userId,
    isPublic: input.isPublic,
  });

  return {
    id: `cal-${created.id}`,
    sourceId: created.id,
    title: created.title,
    description: created.description,
    category: created.eventType as CalendarFeedCategory,
    startDateIso,
    endDateIso,
    startTime: created.allDay ? null : toJakartaTimeHm(created.startDate),
    endTime:
      created.allDay || !created.endDate ? null : toJakartaTimeHm(created.endDate),
    allDay: created.allDay,
    userId: created.userId,
    isPublic: created.isPublic,
    isMine: true,
    isMyDuty: false,
    canEdit: true,
    href: null,
  };
}

export async function updateManualCalendarEvent(
  sourceId: string,
  input: ManualCalendarEventInput,
): Promise<CalendarFeedItem> {
  const session = await requireSession();
  const userId = session.user.id;

  const title = input.title.trim();
  if (!title) throw new Error("Judul agenda wajib diisi");

  const startDateIso = input.startDateIso;
  const endDateIso =
    input.endDateIso && input.endDateIso >= startDateIso
      ? input.endDateIso
      : startDateIso;

  const startDate = parseIsoDateTimeInJakarta(
    startDateIso,
    input.allDay ? "00:00" : input.startTime || "09:00",
  );
  const endDate =
    input.allDay && endDateIso === startDateIso
      ? undefined
      : parseIsoDateTimeInJakarta(
          endDateIso,
          input.allDay ? "23:59" : input.endTime || input.startTime || "10:00",
        );

  const updated = await updateCalendarEvent(
    sourceId,
    {
      title,
      description: input.description?.trim() || undefined,
      eventType: input.category,
      startDate,
      endDate,
      allDay: input.allDay,
      isPublic: input.isPublic,
    },
    userId,
  );

  return {
    id: `cal-${updated.id}`,
    sourceId: updated.id,
    title: updated.title,
    description: updated.description,
    category: updated.eventType as CalendarFeedCategory,
    startDateIso,
    endDateIso,
    startTime: updated.allDay ? null : toJakartaTimeHm(updated.startDate),
    endTime:
      updated.allDay || !updated.endDate ? null : toJakartaTimeHm(updated.endDate),
    allDay: updated.allDay,
    userId: updated.userId,
    isPublic: updated.isPublic,
    isMine: true,
    isMyDuty: false,
    canEdit: true,
    href: null,
  };
}

export async function deleteManualCalendarEvent(sourceId: string): Promise<void> {
  const session = await requireSession();
  await deleteCalendarEvent(sourceId, session.user.id);
}
