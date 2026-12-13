/**
 * Fase 2 (F2.1 / DB-03): Idempotent Compatibility Seed untuk Attendance Management.
 *
 * Kontrak:
 * - Membaca konfigurasi `absensi_config` existing (fallback ke DEFAULT_CONFIG jika kosong)
 *   dan seluruh `absensi_locations` yang aktif.
 * - Mematerialisasi kantor utama legacy sebagai baris terpisah di `absensi_locations` bila belum ada.
 * - Membuat 2 shift kompatibilitas deterministik (`LEGACY_WEEKDAY` & `LEGACY_WEEKEND`) + v1.
 * - Membuat 1 grup kompatibilitas (`LEGACY_COMPAT_GROUP`) + versi terbit deterministik (`effectiveFrom`).
 * - Memasukkan seluruh lokasi aktif (termasuk kantor utama) ke `attendance_group_locations`.
 * - Memasukkan jadwal fixed 7 hari ISO (Senin–Jumat -> weekday, Sabtu–Minggu -> weekend).
 * - Mengisi ledger awal `attendance_holiday_source_history` untuk data `national_holidays` dan `cuti_bersama`
 *   yang sudah ada secara idempoten (ID deterministik).
 * - TIDAK mengaktifkan anggota secara otomatis kecuali daftar `pilotUserIds` eksplisit diberikan
 *   (sesuai keputusan D-05 butir 5).
 * - Aman dijalankan berulang kali: count dan ID tetap identik.
 */

import { asc, eq, inArray } from "drizzle-orm";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  absensiConfig,
  absensiLocations,
  attendanceFixedWeekdays,
  attendanceGroupLocations,
  attendanceGroupMemberships,
  attendanceGroups,
  attendanceGroupVersions,
  attendanceHolidaySourceHistory,
  attendanceShifts,
  attendanceShiftVersions,
  cutiBersama,
  nationalHolidays,
  users,
  type AttendanceMode,
} from "@/server/db/schema";
import {
  findOverlappingMembership,
  validateShiftDefinition,
} from "@/lib/absensi-utils";
import { addDaysToIsoDate, getTodayIsoInJakarta } from "@/lib/utils";

export const SEED_ATTENDANCE_IDS = {
  shiftWeekday: "shift_seed_legacy_weekday",
  shiftWeekdayV1: "shift_ver_seed_legacy_weekday_v1",
  shiftWeekend: "shift_seed_legacy_weekend",
  shiftWeekendV1: "shift_ver_seed_legacy_weekend_v1",
  groupCompat: "grp_seed_legacy_compat",
  groupCompatV1: "grp_ver_seed_legacy_compat_v1",
} as const;

export const SEED_ATTENDANCE_CODES = {
  shiftWeekday: "LEGACY_WEEKDAY",
  shiftWeekend: "LEGACY_WEEKEND",
  groupCompat: "LEGACY_COMPAT_GROUP",
} as const;

// ─── DEFAULT TEMPLATE (BR-01) ────────────────────────────────────────────────
// Template deterministik ber-ID terpisah dari seed legacy. Tidak mengubah jam
// legacy dan tidak pernah meng-enroll pegawai secara otomatis.
export const SEED_DEFAULT_TEMPLATE_IDS = {
  shiftWeekday: "shift_seed_default_weekday",
  shiftWeekdayV1: "shift_ver_seed_default_weekday_v1",
  shiftWeekend: "shift_seed_default_weekend",
  shiftWeekendV1: "shift_ver_seed_default_weekend_v1",
  group: "grp_seed_default",
  groupVersion: "grp_ver_seed_default_v1",
} as const;

export const SEED_DEFAULT_TEMPLATE_CODES = {
  shiftWeekday: "DEFAULT_WEEKDAY",
  shiftWeekend: "DEFAULT_WEEKEND",
  group: "DEFAULT_WEEKDAY_WEEKEND",
} as const;

export const DEFAULT_TEMPLATE_SHIFTS = {
  weekday: { startTime: "09:00", endTime: "16:00", endDayOffset: 0 as const },
  weekend: { startTime: "08:00", endTime: "17:00", endDayOffset: 0 as const },
} as const;

const DEFAULT_LEGACY_CONFIG = {
  namaLokasi: "Kantor IAI Wilayah DKI Jakarta",
  officeLat: -6.2088,
  officeLng: 106.8456,
  radiusMeter: 150,
  wajibGpsWfo: true,
  weekdayJamMasuk: "09:00",
  weekdayJamPulang: "18:00",
  weekendJamMasuk: "09:00",
  weekendJamPulang: "17:00",
  toleransiTerlambatMenit: 0,
};

export interface SeedAttendanceOptions {
  /** Tanggal efektif versi grup kompatibilitas (default: besok WIB). */
  effectiveFrom?: string;
  /** Daftar userId pilot yang disetujui pemilik/HR; default kosong (tidak auto-enroll). */
  pilotUserIds?: readonly string[];
  /** Actor ID opsional untuk kolom `createdBy`. */
  actorId?: string | null;
  /** Waktu seed deterministik opsional untuk pengujian. */
  now?: Date;
}

export interface SeedAttendanceSummary {
  effectiveFrom: string;
  usedExistingConfig: boolean;
  shiftIds: string[];
  shiftVersionIds: string[];
  groupId: string;
  groupVersionId: string;
  mainOfficeLocationId: number;
  attachedLocationCount: number;
  fixedWeekdayCount: number;
  holidayHistorySeedCount: number;
  enrolledPilotCount: number;
  skippedOverlapUserIds: string[];
}

type SeedExecutor = DB | DBTransaction;

function coordsMatch(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-5;
}

export async function seedAttendanceManagement(
  executor: SeedExecutor = db,
  options: SeedAttendanceOptions = {},
): Promise<SeedAttendanceSummary> {
  const now = options.now ?? new Date();
  const effectiveFrom =
    options.effectiveFrom ?? addDaysToIsoDate(getTodayIsoInJakarta(now), 1);
  const actorId = options.actorId ?? null;

  const [configRows, existingLocations, natHolidays, cbHolidays] =
    await Promise.all([
      executor.select().from(absensiConfig).limit(1),
      executor.select().from(absensiLocations).orderBy(asc(absensiLocations.id)),
      executor
        .select({ date: nationalHolidays.date, name: nationalHolidays.name })
        .from(nationalHolidays),
      executor
        .select({
          tanggal: cutiBersama.tanggal,
          keterangan: cutiBersama.keterangan,
        })
        .from(cutiBersama),
    ]);

  const rawConfig = configRows[0];
  const usedExistingConfig = Boolean(rawConfig);
  const cfg = rawConfig ?? DEFAULT_LEGACY_CONFIG;

  // 1. Materialisasi kantor utama legacy sebagai baris `absensi_locations` jika belum ada
  let mainLoc = existingLocations.find(
    (loc) =>
      loc.namaLokasi.trim().toLowerCase() ===
        cfg.namaLokasi.trim().toLowerCase() ||
      (coordsMatch(loc.lat, cfg.officeLat) &&
        coordsMatch(loc.lng, cfg.officeLng)),
  );

  if (!mainLoc) {
    const [insertedLoc] = await executor
      .insert(absensiLocations)
      .values({
        namaLokasi: cfg.namaLokasi,
        lat: cfg.officeLat,
        lng: cfg.officeLng,
        radiusMeter: cfg.radiusMeter,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!insertedLoc) {
      throw new Error("Gagal mematerialisasi lokasi kantor utama.");
    }
    mainLoc = insertedLoc;
  }

  const activeLocations = [
    mainLoc,
    ...existingLocations.filter((loc) => loc.isActive && loc.id !== mainLoc!.id),
  ];

  // 2. Shift master + v1 deterministik (weekday & weekend)
  await executor
    .insert(attendanceShifts)
    .values([
      {
        id: SEED_ATTENDANCE_IDS.shiftWeekday,
        code: SEED_ATTENDANCE_CODES.shiftWeekday,
        name: "Shift Reguler Weekday (Legacy)",
        archivedAt: null,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: SEED_ATTENDANCE_IDS.shiftWeekend,
        code: SEED_ATTENDANCE_CODES.shiftWeekend,
        name: "Shift Akhir Pekan (Legacy)",
        archivedAt: null,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
      },
    ])
    .onConflictDoNothing();

  await executor
    .insert(attendanceShiftVersions)
    .values([
      {
        id: SEED_ATTENDANCE_IDS.shiftWeekdayV1,
        shiftId: SEED_ATTENDANCE_IDS.shiftWeekday,
        version: 1,
        startTime: cfg.weekdayJamMasuk,
        endTime: cfg.weekdayJamPulang,
        endDayOffset: 0,
        lateToleranceMinutes: cfg.toleransiTerlambatMenit,
        createdBy: actorId,
        createdAt: now,
      },
      {
        id: SEED_ATTENDANCE_IDS.shiftWeekendV1,
        shiftId: SEED_ATTENDANCE_IDS.shiftWeekend,
        version: 1,
        startTime: cfg.weekendJamMasuk,
        endTime: cfg.weekendJamPulang,
        endDayOffset: 0,
        lateToleranceMinutes: cfg.toleransiTerlambatMenit,
        createdBy: actorId,
        createdAt: now,
      },
    ])
    .onConflictDoNothing();

  // 3. Compatibility group + versi published v1
  await executor
    .insert(attendanceGroups)
    .values({
      id: SEED_ATTENDANCE_IDS.groupCompat,
      code: SEED_ATTENDANCE_CODES.groupCompat,
      name: "Grup Kompatibilitas Legacy",
      archivedAt: null,
      createdBy: actorId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  await executor
    .insert(attendanceGroupVersions)
    .values({
      id: SEED_ATTENDANCE_IDS.groupCompatV1,
      groupId: SEED_ATTENDANCE_IDS.groupCompat,
      effectiveFrom,
      state: "published",
      scheduleType: "fixed",
      allowedModes: ["wfo", "wfh", "dinas_luar"],
      requireWfoGps: cfg.wajibGpsWfo,
      respectNationalHoliday: true,
      respectCollectiveLeave: true,
      correctionApproverUserId: null,
      publishedAt: now,
      createdBy: actorId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  // 4. Salinan geofence lokasi aktif ke group version
  if (activeLocations.length > 0) {
    await executor
      .insert(attendanceGroupLocations)
      .values(
        activeLocations.map((loc) => ({
          groupVersionId: SEED_ATTENDANCE_IDS.groupCompatV1,
          locationId: loc.id,
          label: loc.namaLokasi,
          lat: loc.lat,
          lng: loc.lng,
          radiusMeter: loc.radiusMeter,
        })),
      )
      .onConflictDoNothing();
  }

  // 5. Fixed 7 weekday (Senin–Jumat = weekday shift, Sabtu–Minggu = weekend shift)
  const fixedWeekdays = [1, 2, 3, 4, 5, 6, 7].map((isoWeekday) => ({
    groupVersionId: SEED_ATTENDANCE_IDS.groupCompatV1,
    isoWeekday,
    shiftVersionId:
      isoWeekday <= 5
        ? SEED_ATTENDANCE_IDS.shiftWeekdayV1
        : SEED_ATTENDANCE_IDS.shiftWeekendV1,
  }));
  await executor
    .insert(attendanceFixedWeekdays)
    .values(fixedWeekdays)
    .onConflictDoNothing();

  // 6. Seed awal holiday ledger untuk data national_holidays & cuti_bersama existing
  const holidayHistoryValues = [
    ...natHolidays.map((h) => ({
      id: `hsh_seed_nat_${h.date}`,
      source: "national_holiday" as const,
      workDate: h.date,
      operation: "upsert" as const,
      label: h.name,
      changedBy: actorId,
      changedAt: now,
    })),
    ...cbHolidays.map((h) => ({
      id: `hsh_seed_cb_${h.tanggal}`,
      source: "cuti_bersama" as const,
      workDate: h.tanggal,
      operation: "upsert" as const,
      label: h.keterangan,
      changedBy: actorId,
      changedAt: now,
    })),
  ];

  if (holidayHistoryValues.length > 0) {
    await executor
      .insert(attendanceHolidaySourceHistory)
      .values(holidayHistoryValues)
      .onConflictDoNothing();
  }

  // 7. Enrollment eksplisit hanya jika daftar pilotUserIds disetujui & disediakan.
  //    F2-REV-02: Terapkan invariant overlap & lock row `users` yang sama dengan `assignAttendanceGroupMembership`
  //    agar seed ulang tidak pernah membuat dua grup aktif bertumpuk untuk pegawai yang sudah memiliki grup.
  const uniquePilotUsers = Array.from(
    new Set((options.pilotUserIds ?? []).filter(Boolean)),
  ).sort();
  let enrolledPilotCount = 0;
  const skippedOverlapUserIds: string[] = [];

  for (const userId of uniquePilotUsers) {
    // Kunci baris `users` bila executor mendukung `for("update")` (transaksi Postgres nyata)
    const userQuery = executor
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId));
    if (typeof (userQuery as { for?: unknown }).for === "function") {
      await (userQuery as unknown as { for: (mode: "update") => Promise<unknown> }).for("update");
    } else {
      await userQuery;
    }

    const existingMemberships = await executor
      .select({
        id: attendanceGroupMemberships.id,
        groupId: attendanceGroupMemberships.groupId,
        effectiveFrom: attendanceGroupMemberships.effectiveFrom,
        effectiveTo: attendanceGroupMemberships.effectiveTo,
      })
      .from(attendanceGroupMemberships)
      .where(eq(attendanceGroupMemberships.userId, userId));

    const deterministicId = `mem_seed_${SEED_ATTENDANCE_IDS.groupCompat}_${userId}`;
    const alreadySeeded = existingMemberships.some(
      (m) =>
        m.id === deterministicId ||
        (m.groupId === SEED_ATTENDANCE_IDS.groupCompat &&
          m.effectiveFrom === effectiveFrom),
    );
    if (alreadySeeded) {
      enrolledPilotCount += 1;
      continue;
    }

    const overlapping = findOverlappingMembership(existingMemberships, {
      effectiveFrom,
      effectiveTo: null,
    });
    if (overlapping) {
      skippedOverlapUserIds.push(userId);
      continue;
    }

    await executor
      .insert(attendanceGroupMemberships)
      .values({
        id: deterministicId,
        userId,
        groupId: SEED_ATTENDANCE_IDS.groupCompat,
        effectiveFrom,
        effectiveTo: null,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
    enrolledPilotCount += 1;
  }

  return {
    effectiveFrom,
    usedExistingConfig,
    shiftIds: [
      SEED_ATTENDANCE_IDS.shiftWeekday,
      SEED_ATTENDANCE_IDS.shiftWeekend,
    ],
    shiftVersionIds: [
      SEED_ATTENDANCE_IDS.shiftWeekdayV1,
      SEED_ATTENDANCE_IDS.shiftWeekendV1,
    ],
    groupId: SEED_ATTENDANCE_IDS.groupCompat,
    groupVersionId: SEED_ATTENDANCE_IDS.groupCompatV1,
    mainOfficeLocationId: mainLoc.id,
    attachedLocationCount: activeLocations.length,
    fixedWeekdayCount: fixedWeekdays.length,
    holidayHistorySeedCount: holidayHistoryValues.length,
    enrolledPilotCount,
    skippedOverlapUserIds,
  };
}

export interface SeedDefaultTemplateOptions {
  /** Tanggal efektif versi grup template (default: besok WIB). */
  effectiveFrom?: string;
  /** Jam template (default BR-01: Weekday 09.00–16.00, Weekend 08.00–17.00 WIB). */
  weekdayStart?: string;
  weekdayEnd?: string;
  weekendStart?: string;
  weekendEnd?: string;
  lateToleranceMinutes?: number;
  requireWfoGps?: boolean;
  allowedModes?: readonly AttendanceMode[];
  /** Lokasi opsional yang disalin ke versi grup template. Default kosong. */
  locationIds?: readonly number[];
  actorId?: string | null;
  now?: Date;
}

export interface SeedDefaultTemplateSummary {
  effectiveFrom: string;
  shiftIds: string[];
  shiftVersionIds: string[];
  groupId: string;
  groupVersionId: string;
  fixedWeekdayCount: number;
  attachedLocationCount: number;
  enrolledCount: number;
}

/**
 * Seed template default BR-01 (Weekday Senin–Jumat 09.00–16.00, Weekend
 * Sabtu–Minggu 08.00–17.00 WIB). Idempotent, configurable, ber-ID deterministik
 * terpisah dari seed legacy, tanpa auto-enrollment, dan tidak menulis ulang
 * jam legacy.
 */
export async function seedDefaultAttendanceTemplate(
  executor: SeedExecutor = db,
  options: SeedDefaultTemplateOptions = {},
): Promise<SeedDefaultTemplateSummary> {
  const now = options.now ?? new Date();
  const effectiveFrom =
    options.effectiveFrom ?? addDaysToIsoDate(getTodayIsoInJakarta(now), 1);
  const actorId = options.actorId ?? null;

  const weekdayStart = options.weekdayStart ?? DEFAULT_TEMPLATE_SHIFTS.weekday.startTime;
  const weekdayEnd = options.weekdayEnd ?? DEFAULT_TEMPLATE_SHIFTS.weekday.endTime;
  const weekendStart = options.weekendStart ?? DEFAULT_TEMPLATE_SHIFTS.weekend.startTime;
  const weekendEnd = options.weekendEnd ?? DEFAULT_TEMPLATE_SHIFTS.weekend.endTime;
  const lateToleranceMinutes = options.lateToleranceMinutes ?? 0;
  const requireWfoGps = options.requireWfoGps ?? true;
  const allowedModes = (options.allowedModes ?? [
    "wfo",
    "wfh",
    "dinas_luar",
  ]) as AttendanceMode[];

  for (const [label, startTime, endTime] of [
    ["weekday", weekdayStart, weekdayEnd],
    ["weekend", weekendStart, weekendEnd],
  ] as const) {
    const check = validateShiftDefinition({
      startTime,
      endTime,
      endDayOffset: 0,
      lateToleranceMinutes,
    });
    if (!check.ok) {
      throw new Error(`Template shift ${label} tidak valid: ${check.error}`);
    }
  }

  await executor
    .insert(attendanceShifts)
    .values([
      {
        id: SEED_DEFAULT_TEMPLATE_IDS.shiftWeekday,
        code: SEED_DEFAULT_TEMPLATE_CODES.shiftWeekday,
        name: "Weekday",
        archivedAt: null,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: SEED_DEFAULT_TEMPLATE_IDS.shiftWeekend,
        code: SEED_DEFAULT_TEMPLATE_CODES.shiftWeekend,
        name: "Weekend",
        archivedAt: null,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
      },
    ])
    .onConflictDoNothing();

  await executor
    .insert(attendanceShiftVersions)
    .values([
      {
        id: SEED_DEFAULT_TEMPLATE_IDS.shiftWeekdayV1,
        shiftId: SEED_DEFAULT_TEMPLATE_IDS.shiftWeekday,
        version: 1,
        startTime: weekdayStart,
        endTime: weekdayEnd,
        endDayOffset: 0,
        lateToleranceMinutes,
        createdBy: actorId,
        createdAt: now,
      },
      {
        id: SEED_DEFAULT_TEMPLATE_IDS.shiftWeekendV1,
        shiftId: SEED_DEFAULT_TEMPLATE_IDS.shiftWeekend,
        version: 1,
        startTime: weekendStart,
        endTime: weekendEnd,
        endDayOffset: 0,
        lateToleranceMinutes,
        createdBy: actorId,
        createdAt: now,
      },
    ])
    .onConflictDoNothing();

  await executor
    .insert(attendanceGroups)
    .values({
      id: SEED_DEFAULT_TEMPLATE_IDS.group,
      code: SEED_DEFAULT_TEMPLATE_CODES.group,
      name: "Grup Default (Weekday & Weekend)",
      archivedAt: null,
      createdBy: actorId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  await executor
    .insert(attendanceGroupVersions)
    .values({
      id: SEED_DEFAULT_TEMPLATE_IDS.groupVersion,
      groupId: SEED_DEFAULT_TEMPLATE_IDS.group,
      effectiveFrom,
      state: "published",
      scheduleType: "fixed",
      allowedModes,
      requireWfoGps,
      respectNationalHoliday: true,
      respectCollectiveLeave: true,
      correctionApproverUserId: null,
      publishedAt: now,
      createdBy: actorId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  const fixedWeekdays = [1, 2, 3, 4, 5, 6, 7].map((isoWeekday) => ({
    groupVersionId: SEED_DEFAULT_TEMPLATE_IDS.groupVersion,
    isoWeekday,
    shiftVersionId:
      isoWeekday <= 5
        ? SEED_DEFAULT_TEMPLATE_IDS.shiftWeekdayV1
        : SEED_DEFAULT_TEMPLATE_IDS.shiftWeekendV1,
  }));
  await executor
    .insert(attendanceFixedWeekdays)
    .values(fixedWeekdays)
    .onConflictDoNothing();

  const locationIds = Array.from(new Set(options.locationIds ?? []));
  let attachedLocationCount = 0;
  if (locationIds.length > 0) {
    const locationRows = await executor
      .select()
      .from(absensiLocations)
      .where(inArray(absensiLocations.id, locationIds));
    if (locationRows.length > 0) {
      await executor
        .insert(attendanceGroupLocations)
        .values(
          locationRows.map((loc) => ({
            groupVersionId: SEED_DEFAULT_TEMPLATE_IDS.groupVersion,
            locationId: loc.id,
            label: loc.namaLokasi,
            lat: loc.lat,
            lng: loc.lng,
            radiusMeter: loc.radiusMeter,
          })),
        )
        .onConflictDoNothing();
      attachedLocationCount = locationRows.length;
    }
  }

  return {
    effectiveFrom,
    shiftIds: [
      SEED_DEFAULT_TEMPLATE_IDS.shiftWeekday,
      SEED_DEFAULT_TEMPLATE_IDS.shiftWeekend,
    ],
    shiftVersionIds: [
      SEED_DEFAULT_TEMPLATE_IDS.shiftWeekdayV1,
      SEED_DEFAULT_TEMPLATE_IDS.shiftWeekendV1,
    ],
    groupId: SEED_DEFAULT_TEMPLATE_IDS.group,
    groupVersionId: SEED_DEFAULT_TEMPLATE_IDS.groupVersion,
    fixedWeekdayCount: fixedWeekdays.length,
    attachedLocationCount,
    enrolledCount: 0,
  };
}

// CLI entry point (dijalankan manual di staging setelah D-01 & D-05 pilot disetujui)
if (
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith("seed-attendance-management.ts")
) {
  const effectiveFromArg = process.argv
    .find((arg) => arg.startsWith("--effective-from="))
    ?.split("=")[1];
  const pilotArg = process.argv
    .find((arg) => arg.startsWith("--pilot-users="))
    ?.split("=")[1];
  const pilotUserIds = pilotArg
    ? pilotArg
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
    : [];

  const useDefaultTemplate = process.argv.includes("--default-template");
  db.transaction<SeedDefaultTemplateSummary | SeedAttendanceSummary>((tx) =>
    useDefaultTemplate
      ? seedDefaultAttendanceTemplate(tx, { effectiveFrom: effectiveFromArg })
      : seedAttendanceManagement(tx, { effectiveFrom: effectiveFromArg, pilotUserIds }),
  )
    .then((summary) => {
      console.log("[seed-attendance-management] selesai:", summary);
      process.exit(0);
    })
    .catch((err) => {
      console.error("[seed-attendance-management] gagal:", err);
      process.exit(1);
    });
}
