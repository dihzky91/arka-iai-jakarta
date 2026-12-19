import "server-only";

// Helper sinkronisasi kalender INTERNAL. Sengaja BUKAN berkas "use server":
// fungsi di sini tidak boleh menjadi endpoint publik (CP-09 R01/R02). Dipanggil hanya dari
// server action yang sudah melakukan otorisasi modulnya sendiri.
import { updateTag } from "next/cache";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { db } from "@/server/db";
import { calendarEvents, type CalendarEvent } from "@/server/db/schema";
import { eq, and } from "drizzle-orm";
import { nanoid } from "nanoid";
import { parseIsoDateTimeInJakarta } from "@/lib/utils";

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

// Sync disposisi deadline to calendar
export async function syncDisposisiDeadline(
  disposisiId: string,
  suratPerihal: string,
  batasWaktu: Date,
  userId: string
): Promise<void> {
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
  await db
    .delete(calendarEvents)
    .where(
      and(eq(calendarEvents.entitasType, "jadwal_admin_jaga"), eq(calendarEvents.entitasId, jadwalId)),
    );
  updateTag(DASHBOARD_TAGS.agenda);
}

