"use server";

import { asc, eq, gte, inArray } from "drizzle-orm";
import { revalidatePath, updateTag } from "next/cache";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/server/db";
import {
  nationalHolidays,
  classExcludedDates,
  kelasPelatihan,
  honorariumItems,
} from "@/server/db/schema";
import { requirePermission, requireSession } from "@/server/actions/auth";
import { writeAuditLog } from "@/server/lib/audit";
import { recordHolidaySourceHistory } from "@/server/lib/attendance-holidays";
import { markAttendanceReminderScopeDirty } from "@/server/lib/attendance-reminders";
import { expandIsoDateRange } from "@/lib/jadwal-otomatis/scheduleSimulator";
import { regenerateScheduleForKelas } from "./kelasOtomatis";

export type GlobalHolidayRow = {
  id: string;
  date: string;
  name: string;
  year: number;
};

function revalidateHolidayPaths(kelasId?: string) {
  updateTag(DASHBOARD_TAGS.agenda);
  revalidatePath("/jadwal-otomatis");
  revalidatePath("/jadwal-otomatis/buat");
  revalidatePath("/jadwal-otomatis/master-data");
  if (kelasId) {
    revalidatePath(`/jadwal-otomatis/${kelasId}`);
  }
}

export async function listGlobalHolidays(): Promise<GlobalHolidayRow[]> {
  await requireSession();
  return db
    .select({
      id: nationalHolidays.id,
      date: nationalHolidays.date,
      name: nationalHolidays.name,
      year: nationalHolidays.year,
    })
    .from(nationalHolidays)
    .orderBy(asc(nationalHolidays.date));
}

const createGlobalHolidaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD"),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal selesai harus YYYY-MM-DD")
    .optional(),
  name: z.string().trim().min(1, "Keterangan libur wajib diisi").max(200),
});

export async function createGlobalHoliday(input: unknown) {
  const session = await requirePermission("jadwalPelatihan", "manage");
  const parsed = createGlobalHolidaySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data tidak valid.",
    };
  }

  const dates = parsed.data.endDate
    ? expandIsoDateRange(parsed.data.date, parsed.data.endDate)
    : [parsed.data.date];

  if (dates.length === 0) {
    return {
      ok: false as const,
      error: "Tanggal selesai harus sama atau setelah tanggal mulai.",
    };
  }

  for (const dateStr of dates) {
    const yr = Number.parseInt(dateStr.slice(0, 4), 10);
    if (Number.isNaN(yr) || yr < 2000 || yr > 2100) {
      return { ok: false as const, error: `Tahun tanggal ${dateStr} tidak valid.` };
    }
  }

  const { addedCount, updatedCount } = await db.transaction(async (tx) => {
    const existingRows = await tx
      .select({ id: nationalHolidays.id, date: nationalHolidays.date })
      .from(nationalHolidays)
      .where(inArray(nationalHolidays.date, dates));
    const existingMap = new Map(existingRows.map((r) => [r.date, r.id]));

    let added = 0;
    let updated = 0;
    const toInsert: Array<{ id: string; date: string; name: string; year: number }> = [];

    for (const dateStr of dates) {
      const year = Number.parseInt(dateStr.slice(0, 4), 10);
      const existingId = existingMap.get(dateStr);
      if (existingId) {
        await tx
          .update(nationalHolidays)
          .set({ name: parsed.data.name, year })
          .where(eq(nationalHolidays.id, existingId));
        updated++;
      } else {
        toInsert.push({
          id: nanoid(),
          date: dateStr,
          name: parsed.data.name,
          year,
        });
        added++;
      }
    }

    if (toInsert.length > 0) {
      await tx.insert(nationalHolidays).values(toInsert).onConflictDoNothing();
    }

    await recordHolidaySourceHistory(
      dates.map((workDate) => ({
        source: "national_holiday" as const,
        workDate,
        operation: "upsert" as const,
        label: parsed.data.name,
        changedBy: session.user.id,
      })),
      tx,
    );

    // F4.1-REV-04: libur bersama memengaruhi eligibility reminder; tandai
    // tanggal terdampak dalam transaksi yang sama.
    await markAttendanceReminderScopeDirty(tx, {
      workDates: dates,
      reason: "shared_holiday_upserted",
    });

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: dates.length > 1 ? "CREATE_GLOBAL_HOLIDAY_RANGE" : "CREATE_GLOBAL_HOLIDAY",
        entitasType: "national_holiday",
        entitasId: toInsert[0]?.id ?? existingRows[0]?.id ?? "bulk",
        detail: {
          startDate: parsed.data.date,
          endDate: parsed.data.endDate ?? parsed.data.date,
          name: parsed.data.name,
          addedCount: added,
          updatedCount: updated,
        },
      },
      tx,
    );

    return { addedCount: added, updatedCount: updated };
  });

  revalidateHolidayPaths();
  revalidatePath("/absensi");
  updateTag(DASHBOARD_TAGS.agenda);
  revalidatePath("/absensi/kelola");
  return {
    ok: true as const,
    updated: dates.length === 1 && updatedCount === 1,
    addedCount,
    updatedCount,
  };
}

export async function deleteGlobalHoliday(id: string) {
  const session = await requirePermission("jadwalPelatihan", "manage");

  const deletedRow = await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(nationalHolidays)
      .where(eq(nationalHolidays.id, id))
      .returning({
        id: nationalHolidays.id,
        date: nationalHolidays.date,
        name: nationalHolidays.name,
      });

    if (deleted.length === 0) return null;

    await recordHolidaySourceHistory(
      [
        {
          source: "national_holiday",
          workDate: deleted[0]!.date,
          operation: "delete",
          label: deleted[0]!.name,
          changedBy: session.user.id,
        },
      ],
      tx,
    );

    // F4.1-REV-04: tanggal yang kembali menjadi hari kerja perlu dibangun ulang.
    await markAttendanceReminderScopeDirty(tx, {
      workDates: [deleted[0]!.date],
      reason: "shared_holiday_deleted",
    });

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "DELETE_GLOBAL_HOLIDAY",
        entitasType: "national_holiday",
        entitasId: id,
        detail: { date: deleted[0]?.date, name: deleted[0]?.name },
      },
      tx,
    );

    return deleted[0]!;
  });

  if (!deletedRow) {
    return { ok: false as const, error: "Tanggal libur global tidak ditemukan." };
  }

  revalidateHolidayPaths();
  revalidatePath("/absensi");
  updateTag(DASHBOARD_TAGS.agenda);
  revalidatePath("/absensi/kelola");
  return { ok: true as const };
}

/**
 * Mengimpor seluruh tanggal eksklusi yang sudah pernah diinput pada kelas-kelas aktif
 * ke dalam daftar Libur Global (national_holidays) agar tidak perlu input ulang satu per satu.
 */
export async function importGlobalHolidaysFromExistingClasses() {
  const session = await requirePermission("jadwalPelatihan", "manage");

  const classExclusions = await db
    .select({
      date: classExcludedDates.date,
      reason: classExcludedDates.reason,
    })
    .from(classExcludedDates)
    .orderBy(asc(classExcludedDates.date));

  if (classExclusions.length === 0) {
    return {
      ok: false as const,
      error: "Belum ada tanggal eksklusi pada kelas manapun untuk diimpor.",
    };
  }

  const importedCount = await db.transaction(async (tx) => {
    const existingGlobals = await tx
      .select({ date: nationalHolidays.date })
      .from(nationalHolidays);
    const existingSet = new Set(existingGlobals.map((g) => g.date));

    const toInsert: Array<{ id: string; date: string; name: string; year: number }> = [];
    const seen = new Set<string>();

    for (const item of classExclusions) {
      if (existingSet.has(item.date) || seen.has(item.date)) continue;
      const year = Number.parseInt(item.date.slice(0, 4), 10);
      if (Number.isNaN(year)) continue;
      seen.add(item.date);
      toInsert.push({
        id: nanoid(),
        date: item.date,
        name: item.reason?.trim() || "Libur Nasional / Eksklusi",
        year,
      });
    }

    if (toInsert.length > 0) {
      await tx.insert(nationalHolidays).values(toInsert).onConflictDoNothing();
      await recordHolidaySourceHistory(
        toInsert.map((item) => ({
          source: "national_holiday" as const,
          workDate: item.date,
          operation: "upsert" as const,
          label: item.name,
          changedBy: session.user.id,
        })),
        tx,
      );

      // F4.1-REV-04: tandai seluruh tanggal impor untuk rebuild reminder.
      await markAttendanceReminderScopeDirty(tx, {
        workDates: toInsert.map((item) => item.date),
        reason: "shared_holiday_imported",
      });
    }

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "IMPORT_GLOBAL_HOLIDAYS_FROM_CLASSES",
        entitasType: "national_holiday",
        entitasId: "bulk",
        detail: { importedCount: toInsert.length },
      },
      tx,
    );

    return toInsert.length;
  });

  revalidateHolidayPaths();
  revalidatePath("/absensi");
  updateTag(DASHBOARD_TAGS.agenda);
  revalidatePath("/absensi/kelola");
  return { ok: true as const, importedCount };
}

/**
 * Menyalin Libur Global (yang >= startDate kelas) ke daftar eksklusi kelas tertentu,
 * lalu men-generate ulang jadwal kelas tersebut.
 */
export async function syncGlobalHolidaysToKelas(kelasId: string) {
  const session = await requirePermission("jadwalPelatihan", "manage");

  const kelas = await db
    .select({
      id: kelasPelatihan.id,
      programId: kelasPelatihan.programId,
      classTypeId: kelasPelatihan.classTypeId,
      startDate: kelasPelatihan.startDate,
      status: kelasPelatihan.status,
    })
    .from(kelasPelatihan)
    .where(eq(kelasPelatihan.id, kelasId))
    .then((rows) => rows[0] ?? null);

  if (!kelas) {
    return { ok: false as const, error: "Kelas tidak ditemukan." };
  }

  if (kelas.status !== "active") {
    return { ok: false as const, error: "Hanya kelas aktif yang dapat diubah eksklusinya." };
  }

  const linkedHonorarium = await db
    .select({ id: honorariumItems.id })
    .from(honorariumItems)
    .where(eq(honorariumItems.kelasId, kelasId))
    .limit(1);

  if (linkedHonorarium.length > 0) {
    return {
      ok: false as const,
      error: "Kelas sudah masuk perhitungan honorarium. Ubah eksklusi diblokir untuk menjaga konsistensi data keuangan.",
    };
  }

  const globalHolidays = await db
    .select()
    .from(nationalHolidays)
    .where(gte(nationalHolidays.date, kelas.startDate))
    .orderBy(asc(nationalHolidays.date));

  if (globalHolidays.length === 0) {
    return {
      ok: false as const,
      error: "Tidak ada tanggal libur global mulai dari tanggal mulai kelas ini.",
    };
  }

  const existingClassExclusions = await db
    .select({ date: classExcludedDates.date })
    .from(classExcludedDates)
    .where(eq(classExcludedDates.kelasId, kelasId));

  const existingDates = new Set(existingClassExclusions.map((e) => e.date));
  const newEntries = globalHolidays.filter((h) => !existingDates.has(h.date));

  if (newEntries.length === 0) {
    return {
      ok: true as const,
      addedCount: 0,
    };
  }

  await db
    .insert(classExcludedDates)
    .values(
      newEntries.map((h) => ({
        id: nanoid(),
        kelasId,
        date: h.date,
        reason: h.name,
      })),
    )
    .onConflictDoNothing();

  // Regenerate schedule for kelas while preserving instructor assignments
  const regen = await regenerateScheduleForKelas({
    id: kelas.id,
    programId: kelas.programId,
    classTypeId: kelas.classTypeId,
    startDate: kelas.startDate,
  });

  await writeAuditLog({
    userId: session.user.id,
    aksi: "SYNC_GLOBAL_HOLIDAYS_TO_KELAS",
    entitasType: "kelas_pelatihan",
    entitasId: kelasId,
    detail: { addedCount: newEntries.length },
  });

  revalidateHolidayPaths(kelasId);
  return {
    ok: true as const,
    addedCount: newEntries.length,
    endDate: regen.endDate,
    preservedAssignmentsCount: regen.preservedAssignmentsCount,
  };
}
