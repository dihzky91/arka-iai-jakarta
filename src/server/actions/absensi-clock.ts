"use server";

import { gpsEvents, tripState } from "@/server/lib/attendance-gps";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isActiveEmployeeAccount } from "@/lib/account-kind";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  absensiConfig,
  absensiKaryawan,
  absensiLocations,
  attendanceDaySnapshots,
  attendancePenugasanSessions,
  users,
  type AttendanceMode,
  type AttendanceScheduleState,
  type AttendanceSnapshotLocation,
} from "@/server/db/schema";
import {
  getAttendanceAccess,
  requireSession,
} from "@/server/actions/auth";
import { revalidateDashboardTag } from "@/server/lib/dashboard-revalidate";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { writeAuditLog } from "@/server/lib/audit";
import { requireGeofenceManagement } from "@/server/lib/geofence-access";
import { addDaysToIsoDate, getTodayIsoInJakarta } from "@/lib/utils";
import {
  calculateLateMinutes,
  calculateLateMinutesFromInstant,
  evaluateGeofencePoints,
  getShiftForJakartaDate,
  getShiftCheckoutGraceEnd,
} from "@/lib/absensi-utils";
import {
  acquireAttendanceDayLock,
  acquireAttendanceDaysLock,
  ensureAttendanceDaySnapshot,
  resolveAttendanceSchedule,
  resolveAttendanceScheduleBatch,
  type ResolvedAttendanceSchedule,
} from "@/server/lib/attendance-schedule";
import {
  AttendanceContextChangedError,
  isRetryableAttendanceConflict,
  lockAttendanceUserRows,
  withAttendanceRetry,
} from "@/server/lib/attendance-lock";
import {
  resolveEffectiveAttendance,
  type AttendanceConflictReason,
  type AttendanceEvidenceSource,
  type EffectiveAttendanceDay,
} from "@/server/lib/attendance-effective";
import {
  findOpenPenugasanSession,
  getPenugasanCheckoutDeadline,
  getPenugasanClockInWindow,
  isOutsideScheduleState,
  listClockPenugasanOptions,
  listPenugasanSessions,
  loadClockPenugasanById,
  verifyClockPenugasan,
  type ClockPenugasanOption,
  type PenugasanSessionRow,
} from "@/server/lib/attendance-penugasan";

export type AbsensiLocationItem = {
  id: number;
  namaLokasi: string;
  lat: number;
  lng: number;
  radiusMeter: number;
  isActive: boolean;
};

export type AbsensiConfigData = {
  id: number;
  namaLokasi: string;
  officeLat: number;
  officeLng: number;
  radiusMeter: number;
  wajibGpsWfo: boolean;
  weekdayJamMasuk: string;
  weekdayJamPulang: string;
  weekendJamMasuk: string;
  weekendJamPulang: string;
  toleransiTerlambatMenit: number;
  locations: AbsensiLocationItem[];
};

const DEFAULT_CONFIG: AbsensiConfigData = {
  id: 0,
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
  locations: [],
};

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const updateConfigSchema = z.object({
  namaLokasi: z.string().trim().min(2).max(150),
  officeLat: z.number().min(-90).max(90),
  officeLng: z.number().min(-180).max(180),
  radiusMeter: z.number().int().min(20).max(5000),
  wajibGpsWfo: z.boolean(),
  weekdayJamMasuk: z.string().regex(timeRegex, "Format HH:mm"),
  weekdayJamPulang: z.string().regex(timeRegex, "Format HH:mm"),
  weekendJamMasuk: z.string().regex(timeRegex, "Format HH:mm"),
  weekendJamPulang: z.string().regex(timeRegex, "Format HH:mm"),
  toleransiTerlambatMenit: z.number().int().min(0).max(120),
});

const clockInSchema = z.object({
  modeKerja: z.enum(["wfo", "wfh", "dinas_luar"]).default("wfo"),
  accuracy: z.number().finite().nonnegative().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  catatan: z.string().trim().max(300).optional(),
  /** C2: wajib untuk Clock In di luar jadwal, ditolak pada hari terjadwal. */
  penugasanId: z.string().trim().min(1).max(64).optional(),
});

const penugasanClockInSchema = z.object({
  penugasanId: z.string().trim().min(1).max(64),
  modeKerja: z.enum(["wfo", "wfh", "dinas_luar"]).default("wfo"),
  accuracy: z.number().finite().nonnegative().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  catatan: z.string().trim().max(300).optional(),
});

const penugasanClockOutSchema = z.object({
  penugasanId: z.string().trim().min(1).max(64),
  accuracy: z.number().finite().nonnegative().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  catatan: z.string().trim().max(300).optional(),
});

const clockOutSchema = z.object({
  tripId: z.number().int().positive().optional(),
  accuracy: z.number().finite().nonnegative().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  catatan: z.string().trim().max(300).optional(),
});

async function getAbsensiConfig(
  executor: DB | DBTransaction = db,
): Promise<AbsensiConfigData> {
  const [[row], locationRows] = await Promise.all([
    executor.select().from(absensiConfig).limit(1),
    executor.select().from(absensiLocations).orderBy(asc(absensiLocations.id)),
  ]);

  const locations: AbsensiLocationItem[] = locationRows.map((loc) => ({
    id: loc.id,
    namaLokasi: loc.namaLokasi,
    lat: loc.lat,
    lng: loc.lng,
    radiusMeter: loc.radiusMeter,
    isActive: loc.isActive,
  }));

  if (!row) return { ...DEFAULT_CONFIG, locations };
  return {
    id: row.id,
    namaLokasi: row.namaLokasi,
    officeLat: row.officeLat,
    officeLng: row.officeLng,
    radiusMeter: row.radiusMeter,
    wajibGpsWfo: row.wajibGpsWfo,
    weekdayJamMasuk: row.weekdayJamMasuk,
    weekdayJamPulang: row.weekdayJamPulang,
    weekendJamMasuk: row.weekendJamMasuk,
    weekendJamPulang: row.weekendJamPulang,
    toleransiTerlambatMenit: row.toleransiTerlambatMenit,
    locations,
  };
}

const createLocationSchema = z.object({
  namaLokasi: z.string().trim().min(2, "Nama lokasi minimal 2 karakter").max(150),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusMeter: z.number().int().min(20).max(5000).default(150),
});

export async function addAbsensiLocation(
  input: z.infer<typeof createLocationSchema>,
) {
  const session = await requireGeofenceManagement("legacy_location_create");

  const parsed = createLocationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data lokasi tidak valid.",
    };
  }

  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(absensiLocations)
      .values({ ...parsed.data, isActive: true })
      .returning();
    if (!row) throw new Error("Lokasi absensi tidak tersimpan.");
    await writeAuditLog({
      userId: session.user.id,
      aksi: "ABSENSI_LOCATION_CREATED",
      entitasType: "absensi_location",
      entitasId: String(row.id),
      detail: { radiusMeter: parsed.data.radiusMeter, isActive: true },
    }, tx);
    return row;
  }).catch(() => {
    throw new Error("Gagal menyimpan lokasi absensi.");
  });

  revalidatePath("/absensi");
  return { ok: true as const, location: created };
}

export async function deleteAbsensiLocation(id: number) {
  const session = await requireGeofenceManagement("legacy_location_delete");
  if (!Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647) {
    return { ok: false as const, error: "ID lokasi tidak valid." };
  }

  await db.transaction(async (tx) => {
    const [deleted] = await tx.delete(absensiLocations)
      .where(eq(absensiLocations.id, id))
      .returning({ id: absensiLocations.id });
    if (!deleted) return;
    await writeAuditLog({
      userId: session.user.id,
      aksi: "ABSENSI_LOCATION_DELETED",
      entitasType: "absensi_location",
      entitasId: String(deleted.id),
    }, tx);
  }).catch(() => {
    throw new Error("Gagal menghapus lokasi absensi.");
  });

  revalidatePath("/absensi");
  return { ok: true as const };
}

function evaluateLegacyLocations(
  latitude: number,
  longitude: number,
  config: AbsensiConfigData,
) {
  const points = [
    {
      namaLokasi: config.namaLokasi,
      lat: config.officeLat,
      lng: config.officeLng,
      radiusMeter: config.radiusMeter,
    },
    ...config.locations
      .filter((loc) => loc.isActive)
      .map((loc) => ({
        namaLokasi: loc.namaLokasi,
        lat: loc.lat,
        lng: loc.lng,
        radiusMeter: loc.radiusMeter,
      })),
  ];
  return evaluateGeofencePoints(latitude, longitude, points);
}

function evaluateSnapshotLocations(
  latitude: number,
  longitude: number,
  locations: readonly AttendanceSnapshotLocation[],
) {
  return evaluateGeofencePoints(
    latitude,
    longitude,
    locations.map((loc) => ({
      locationId: loc.locationId,
      namaLokasi: loc.label,
      lat: loc.lat,
      lng: loc.lng,
      radiusMeter: loc.radiusMeter,
    })),
  );
}

export async function updateAbsensiConfig(
  input: z.infer<typeof updateConfigSchema>,
) {
  const session = await requireGeofenceManagement("legacy_config_update");

  const parsed = updateConfigSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data pengaturan tidak valid.",
    };
  }

  await db.transaction(async (tx) => {
    // Serialisasi bootstrap ketika tabel konfigurasi belum berisi baris.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('arka-legacy-absensi-config'))`);
    const [existing] = await tx.select({ id: absensiConfig.id }).from(absensiConfig).limit(1);
    const values = { ...parsed.data, updatedBy: session.user.id, updatedAt: new Date() };
    const [saved] = existing
      ? await tx.update(absensiConfig).set(values).where(eq(absensiConfig.id, existing.id))
        .returning({ id: absensiConfig.id })
      : await tx.insert(absensiConfig).values(values).returning({ id: absensiConfig.id });
    if (!saved) throw new Error("Konfigurasi absensi tidak tersimpan.");
    await writeAuditLog({
      userId: session.user.id,
      aksi: "ABSENSI_CONFIG_UPDATED",
      entitasType: "absensi_config",
      entitasId: String(saved.id),
      detail: {
        radiusMeter: parsed.data.radiusMeter,
        wajibGpsWfo: parsed.data.wajibGpsWfo,
        weekdayJamMasuk: parsed.data.weekdayJamMasuk,
        weekdayJamPulang: parsed.data.weekdayJamPulang,
        weekendJamMasuk: parsed.data.weekendJamMasuk,
        weekendJamPulang: parsed.data.weekendJamPulang,
        toleransiTerlambatMenit: parsed.data.toleransiTerlambatMenit,
      },
    }, tx);
  }).catch(() => {
    throw new Error("Gagal menyimpan pengaturan absensi.");
  });

  revalidatePath("/absensi");
  revalidatePath("/dashboard");

  return { ok: true as const };
}

export type ManagedClockMeta = {
  isManaged: boolean;
  workDate: string;
  calendarDate: string;
  scheduleState: AttendanceScheduleState;
  groupName: string | null;
  shiftName: string | null;
  endDayOffset: 0 | 1;
  allowedModes: AttendanceMode[];
  requireWfoGps: boolean;
  locations: AttendanceSnapshotLocation[];
  holidayLabel: string | null;
  checkInSource: AttendanceEvidenceSource | null;
  checkOutSource: AttendanceEvidenceSource | null;
  conflictReason: AttendanceConflictReason | null;
  canClockIn: boolean;
  canClockOut: boolean;
  blockReason: string | null;
  /** C2: work date tanpa jadwal kerja; Clock In memerlukan Penugasan. */
  outsideSchedule: boolean;
  /** Penugasan aktif milik pegawai pada work date untuk dipilih saat Clock In. */
  penugasanOptions: ClockPenugasanOption[];
  /** Penugasan yang terhubung ke sesi absensi work date ini. */
  linkedPenugasan: ClockPenugasanOption | null;
  /**
   * C2: sesi Penugasan terpisah dari sesi harian (mis. shift 09–16 lalu
   * Penugasan 19–21 pada hari yang sama).
   */
  penugasanSessions: PenugasanSessionStatus[];
};

export type PenugasanSessionStatus = {
  penugasan: ClockPenugasanOption;
  jamMasuk: string | null;
  jamPulang: string | null;
  modeKerja: AttendanceMode | null;
  canClockIn: boolean;
  canClockOut: boolean;
  blockReason: string | null;
};

export type TodayClockStatus = {
  trip?: {id:number; action:string} | null;
  tanggal: string;
  shift: {
    isWeekend: boolean;
    label: string;
    jamMasuk: string;
    jamPulang: string;
  };
  config: AbsensiConfigData;
  record: {
    id: string;
    jamMasuk: string | null;
    jamPulang: string | null;
    status: string;
    modeKerja: "wfo" | "wfh" | "dinas_luar";
    keterlambatanMenit: number;
  } | null;
  managed?: ManagedClockMeta;
};

type LegacyArkaRow = typeof absensiKaryawan.$inferSelect;

interface ActiveClockResolution {
  workDate: string;
  calendarDate: string;
  schedule: ResolvedAttendanceSchedule;
  effective: EffectiveAttendanceDay | null;
  legacyArkaRow: LegacyArkaRow | null;
  isClosingOpenLegacyCutover: boolean;
}

async function getLegacyArkaRow(
  userId: string,
  workDate: string,
  executor: DB | DBTransaction,
): Promise<LegacyArkaRow | null> {
  const [row] = await executor
    .select()
    .from(absensiKaryawan)
    .where(
      and(
        eq(absensiKaryawan.userId, userId),
        eq(absensiKaryawan.tanggal, workDate),
        eq(absensiKaryawan.sumber, "arka"),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * Memilih work date aktif untuk clock-in / clock-out sesuai kontrak ARCHITECTURE.md & D-05:
 * 1. Prioritaskan clock-out untuk shift malam managed sebelumnya yang masih terbuka dalam window `+8 jam`.
 * 2. Jika pengguna belum managed hari ini (`todaySchedule.state === "legacy"`, termasuk rollout `off`
 *    atau di luar allowlist pilot), gunakan jalur legacy existing pada tanggal Jakarta hari ini
 *    (hanya memeriksa record `sumber = 'arka'`, tanpa memprioritaskan baris kemarin maupun catatan manual).
 * 3. Jika pengguna sudah masuk cohort managed hari ini (`todaySchedule.state !== "legacy"`),
 *    izinkan penutupan row ARKA legacy tanpa snapshot yang masih terbuka saat cutover
 *    (baik dari kemarin < 24 jam maupun dari hari ini sebelum cutover).
 * 4. Bila beberapa window clock-in managed cocok, pilih `startsAt` terbaru yang
 *    sudah mulai; jika belum ada yang mulai, pilih `startsAt` terdekat.
 * 5. Default ke tanggal kalender Jakarta hari ini.
 */
async function resolveActiveClockContext(
  userId: string,
  now: Date,
  executor: DB | DBTransaction,
): Promise<ActiveClockResolution> {
  const todayWib = getTodayIsoInJakarta(now);
  const yesterdayWib = addDaysToIsoDate(todayWib, -1);
  const tomorrowWib = addDaysToIsoDate(todayWib, 1);

  // One read per context. The post-lock check must use a fresh batch.
  const schedules = await resolveAttendanceScheduleBatch({
    userIds: [userId],
    dates: [yesterdayWib, todayWib, tomorrowWib],
    now,
    executor,
  });
  const yesterdaySchedule = schedules.get(`${userId}:${yesterdayWib}`);
  const todaySchedule = schedules.get(`${userId}:${todayWib}`);
  const tomorrowSchedule = schedules.get(`${userId}:${tomorrowWib}`);
  if (!yesterdaySchedule || !todaySchedule || !tomorrowSchedule) {
    throw new Error("Jadwal absensi tidak lengkap. Silakan coba lagi.");
  }

  // 1. Shift malam managed kemarin yang masih terbuka dalam window +8 jam
  const previousCheckoutWindow = getManagedCheckoutWindowEnd(yesterdaySchedule);
  if (
    yesterdaySchedule.state === "scheduled" &&
    now.getTime() <= previousCheckoutWindow
  ) {
    const yesterdayEffective = await resolveEffectiveAttendance(
      userId,
      yesterdayWib,
      { now, executor, schedule: yesterdaySchedule },
    );
    if (yesterdayEffective.checkIn.at && !yesterdayEffective.checkOut.at) {
      return {
        workDate: yesterdayWib,
        calendarDate: todayWib,
        schedule: yesterdaySchedule,
        effective: yesterdayEffective,
        legacyArkaRow: null,
        isClosingOpenLegacyCutover: false,
      };
    }
  }

  // 1b. C2: sesi di luar jadwal kemarin (berbasis Penugasan) yang masih terbuka
  //     tetap dapat ditutup sampai jam selesai Penugasan + 8 jam.
  if (isOutsideScheduleState(yesterdaySchedule.state)) {
    const yesterdayEffective = await resolveEffectiveAttendance(
      userId,
      yesterdayWib,
      { now, executor, schedule: yesterdaySchedule },
    );
    if (
      yesterdayEffective.checkIn.at &&
      !yesterdayEffective.checkOut.at &&
      yesterdayEffective.penugasanId
    ) {
      const penugasan = await loadClockPenugasanById(
        executor,
        yesterdayEffective.penugasanId,
      );
      if (
        penugasan &&
        now.getTime() <= getPenugasanCheckoutDeadline(penugasan).getTime()
      ) {
        return {
          workDate: yesterdayWib,
          calendarDate: todayWib,
          schedule: yesterdaySchedule,
          effective: yesterdayEffective,
          legacyArkaRow: null,
          isClosingOpenLegacyCutover: false,
        };
      }
    }
  }

  // 2. Pengguna BELUM managed hari kalender ini (`todaySchedule.state === "legacy"`):
  //    - Prioritaskan penutupan baris ARKA legacy hari ini jika masih terbuka (belum clock-out).
  //    - F2-REV-07: Jika tidak ada baris legacy hari ini yang terbuka DAN besok adalah shift managed
  //      pertama yang window clock-in-nya sudah terbuka malam ini (mis. shift 00:00 WIB besok dibuka
  //      sejak 20:00 WIB malam ini), pilih `tomorrowWib` (managed) agar clock-in masuk ke workDate yang benar!
  //    - Selain itu pertahankan jalur legacy existing penuh pada `todayWib`.
  if (todaySchedule.state === "legacy") {
    const legacyArkaRow = await getLegacyArkaRow(userId, todayWib, executor);
    const hasOpenTodayLegacy = Boolean(
      legacyArkaRow &&
        !legacyArkaRow.attendanceSnapshotId &&
        legacyArkaRow.jamMasuk &&
        !legacyArkaRow.jamPulang,
    );

    if (
      !hasOpenTodayLegacy &&
      tomorrowSchedule.state === "scheduled" &&
      tomorrowSchedule.clockInWindowStart &&
      tomorrowSchedule.clockInWindowEnd &&
      now.getTime() >= tomorrowSchedule.clockInWindowStart.getTime() &&
      now.getTime() < tomorrowSchedule.clockInWindowEnd.getTime()
    ) {
      const tomorrowEffective = await resolveEffectiveAttendance(
        userId,
        tomorrowWib,
        { now, executor, schedule: tomorrowSchedule },
      );
      return {
        workDate: tomorrowWib,
        calendarDate: todayWib,
        schedule: tomorrowSchedule,
        effective: tomorrowEffective,
        legacyArkaRow: null,
        isClosingOpenLegacyCutover: false,
      };
    }

    return {
      workDate: todayWib,
      calendarDate: todayWib,
      schedule: todaySchedule,
      effective: null,
      legacyArkaRow,
      isClosingOpenLegacyCutover: false,
    };
  }

  // 3. Pengguna SUDAH managed hari ini -> cek cutover row ARKA legacy terbuka tanpa snapshot
  const todayArka = await getLegacyArkaRow(userId, todayWib, executor);

  if (yesterdaySchedule.state === "legacy" && !todayArka?.jamMasuk) {
    const yesterdayLegacyArka = await getLegacyArkaRow(
      userId,
      yesterdayWib,
      executor,
    );
    if (
      yesterdayLegacyArka &&
      !yesterdayLegacyArka.attendanceSnapshotId &&
      yesterdayLegacyArka.jamMasuk &&
      !yesterdayLegacyArka.jamPulang &&
      now.getTime() - yesterdayLegacyArka.jamMasuk.getTime() <=
        24 * 60 * 60 * 1000
    ) {
      return {
        workDate: yesterdayWib,
        calendarDate: todayWib,
        schedule: yesterdaySchedule,
        effective: null,
        legacyArkaRow: yesterdayLegacyArka,
        isClosingOpenLegacyCutover: true,
      };
    }
  }

  if (
    todayArka &&
    !todayArka.attendanceSnapshotId &&
    todayArka.jamMasuk &&
    !todayArka.jamPulang
  ) {
    return {
      workDate: todayWib,
      calendarDate: todayWib,
      schedule: todaySchedule,
      effective: null,
      legacyArkaRow: todayArka,
      isClosingOpenLegacyCutover: true,
    };
  }

  // 4. Evaluasi efektif hari ini untuk cohort managed
  const todayEffective = await resolveEffectiveAttendance(userId, todayWib, {
    now,
    executor,
    schedule: todaySchedule,
  });

  if (
    todayEffective.checkIn.at &&
    !todayEffective.checkOut.at &&
    (todaySchedule.state === "scheduled" ||
      isOutsideScheduleState(todaySchedule.state))
  ) {
    return {
      workDate: todayWib,
      calendarDate: todayWib,
      schedule: todaySchedule,
      effective: todayEffective,
      legacyArkaRow: null,
      isClosingOpenLegacyCutover: false,
    };
  }

  // 5. Evaluasi kandidat window clock-in pada yesterday/today/tomorrow
  const candidates = [yesterdaySchedule, todaySchedule, tomorrowSchedule].filter(
    (s) =>
      s.state === "scheduled" &&
      s.startsAt !== null &&
      s.clockInWindowStart !== null &&
      s.clockInWindowEnd !== null &&
      now.getTime() >= s.clockInWindowStart.getTime() &&
      now.getTime() < s.clockInWindowEnd.getTime(),
  );

  if (candidates.length > 0) {
    const started = candidates
      .filter((c) => c.startsAt!.getTime() <= now.getTime())
      .sort((a, b) => b.startsAt!.getTime() - a.startsAt!.getTime());
    const chosen =
      started[0] ??
      candidates.sort((a, b) => a.startsAt!.getTime() - b.startsAt!.getTime())[0]!;

    const chosenEffective =
      chosen.workDate === todayWib
        ? todayEffective
        : await resolveEffectiveAttendance(userId, chosen.workDate, {
            now,
            executor,
            schedule: chosen,
          });

    return {
      workDate: chosen.workDate,
      calendarDate: todayWib,
      schedule: chosen,
      effective: chosenEffective,
      legacyArkaRow: null,
      isClosingOpenLegacyCutover: false,
    };
  }

  return {
    workDate: todayWib,
    calendarDate: todayWib,
    schedule: todaySchedule,
    effective: todayEffective,
    legacyArkaRow: null,
    isClosingOpenLegacyCutover: false,
  };
}

function getManagedCheckoutWindowEnd(schedule: ResolvedAttendanceSchedule) {
  const expected = schedule.checkoutExpectedAt;
  if (schedule.endDayOffset === 0 && (!expected || getTodayIsoInJakarta(expected) === schedule.workDate)) {
    return schedule.clockOutWindowEnd?.getTime() ?? 0;
  }
  return Math.max(
    schedule.clockOutWindowEnd?.getTime() ?? 0,
    expected ? getShiftCheckoutGraceEnd(expected).getTime() : 0,
  );
}

function describeOutsideSchedule(schedule: ResolvedAttendanceSchedule): string {
  if (schedule.state === "holiday") {
    return schedule.holidayLabel
      ? `Hari libur: ${schedule.holidayLabel}.`
      : "Hari ini merupakan hari libur.";
  }
  if (schedule.state === "unresolved_roster") {
    return "Jadwal kerja untuk tanggal ini belum tersedia.";
  }
  return "Hari ini tidak dijadwalkan bekerja (Off).";
}

function getManagedBlockReason(
  schedule: ResolvedAttendanceSchedule,
  effective: EffectiveAttendanceDay | null,
  legacyArkaRow: LegacyArkaRow | null,
  now: Date,
  isClosingOpenLegacyCutover: boolean,
  penugasanOptionCount = 0,
): { canClockIn: boolean; canClockOut: boolean; blockReason: string | null } {
  if (isClosingOpenLegacyCutover) {
    return { canClockIn: false, canClockOut: true, blockReason: null };
  }

  if (schedule.state === "legacy") {
    return {
      canClockIn: !legacyArkaRow?.jamMasuk,
      canClockOut: Boolean(legacyArkaRow?.jamMasuk && !legacyArkaRow?.jamPulang),
      blockReason: null,
    };
  }

  const hasCheckIn = Boolean(effective?.checkIn.at);
  const hasCheckOut = Boolean(effective?.checkOut.at);

  // C2: di luar jadwal, Clock In lewat Penugasan; sesi terbuka selalu bisa ditutup.
  if (isOutsideScheduleState(schedule.state)) {
    if (hasCheckIn && hasCheckOut) {
      return { canClockIn: false, canClockOut: false, blockReason: null };
    }
    if (hasCheckIn) {
      return { canClockIn: false, canClockOut: true, blockReason: null };
    }
    if (penugasanOptionCount > 0) {
      return { canClockIn: true, canClockOut: false, blockReason: null };
    }
    return {
      canClockIn: false,
      canClockOut: false,
      blockReason: `${describeOutsideSchedule(schedule)} Untuk bekerja di luar jadwal, ajukan Penugasan untuk tanggal ini di menu Penugasan, lalu pilih penugasan tersebut saat Clock In.`,
    };
  }

  // state === "scheduled"
  if (hasCheckIn && hasCheckOut) {
    return { canClockIn: false, canClockOut: false, blockReason: null };
  }

  if (!hasCheckIn) {
    if (
      schedule.clockInWindowStart &&
      now.getTime() < schedule.clockInWindowStart.getTime()
    ) {
      return {
        canClockIn: false,
        canClockOut: false,
        blockReason: `Window Clock In dibuka 4 jam sebelum shift (${schedule.startTime} WIB).`,
      };
    }
    if (
      schedule.clockInWindowEnd &&
      now.getTime() >= schedule.clockInWindowEnd.getTime()
    ) {
      return {
        canClockIn: false,
        canClockOut: false,
        blockReason: "Window Clock In untuk shift hari ini telah berakhir.",
      };
    }
    return { canClockIn: true, canClockOut: false, blockReason: null };
  }

  // Sudah check-in, belum check-out
  const checkoutWindow = getManagedCheckoutWindowEnd(schedule);
  if (checkoutWindow && schedule.checkoutExpectedAt !== null && now.getTime() > checkoutWindow) {
    return {
      canClockIn: false,
      canClockOut: false,
      blockReason:
        "Window Clock Out untuk tanggal kerja ini telah berakhir.",
    };
  }

  return { canClockIn: false, canClockOut: true, blockReason: null };
}

function formatWibHHmm(date: Date): string {
  return date
    .toLocaleTimeString("id-ID", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
    .replace(".", ":");
}

/** Guard tunggal sesi Penugasan, dipakai status UI dan dicek ulang server. */
function evaluatePenugasanSessionGuard(params: {
  penugasan: ClockPenugasanOption;
  session: PenugasanSessionRow | null;
  openSession: PenugasanSessionRow | null;
  regularOpen: boolean;
  now: Date;
}): { canClockIn: boolean; canClockOut: boolean; blockReason: string | null } {
  const { penugasan, session, openSession, regularOpen, now } = params;
  if (session?.jamPulang) {
    return { canClockIn: false, canClockOut: false, blockReason: null };
  }
  if (session) {
    return { canClockIn: false, canClockOut: true, blockReason: null };
  }
  if (penugasan.status === "dibatalkan") {
    return { canClockIn: false, canClockOut: false, blockReason: `Penugasan ${penugasan.kode} sudah dibatalkan.` };
  }
  if (openSession) {
    return {
      canClockIn: false,
      canClockOut: false,
      blockReason: "Clock Out sesi Penugasan lain yang masih terbuka terlebih dahulu.",
    };
  }
  if (regularOpen) {
    return {
      canClockIn: false,
      canClockOut: false,
      blockReason: "Clock Out sesi absensi harian terlebih dahulu sebelum memulai sesi Penugasan.",
    };
  }
  const window = getPenugasanClockInWindow(penugasan);
  if (now.getTime() < window.start.getTime()) {
    return {
      canClockIn: false,
      canClockOut: false,
      blockReason: `Clock In Penugasan dibuka pukul ${formatWibHHmm(window.start)} WIB.`,
    };
  }
  if (now.getTime() >= window.end.getTime()) {
    return {
      canClockIn: false,
      canClockOut: false,
      blockReason: "Waktu Penugasan sudah berakhir.",
    };
  }
  return { canClockIn: true, canClockOut: false, blockReason: null };
}

async function buildPenugasanSessionStatuses(params: {
  userId: string;
  workDate: string;
  schedule: ResolvedAttendanceSchedule;
  effective: EffectiveAttendanceDay | null;
  now: Date;
  executor: DB | DBTransaction;
  openSession: PenugasanSessionRow | null;
}): Promise<PenugasanSessionStatus[]> {
  const { openSession } = params;
  const { userId, workDate, schedule, effective, now, executor } = params;
  // Di luar jadwal, Penugasan pertama dipakai sesi harian (alur off/libur).
  // Sesi terpisah tersedia pada hari terjadwal, atau setelah sesi harian di
  // luar jadwal dimulai.
  const showSeparate =
    schedule.state === "scheduled" ||
    (isOutsideScheduleState(schedule.state) && Boolean(effective?.checkIn.at));

  const options: ClockPenugasanOption[] = showSeparate
    ? await listClockPenugasanOptions(userId, workDate, executor)
    : [];
  const candidates = options.filter((opt) => opt.id !== effective?.penugasanId);
  if (
    openSession?.penugasanId &&
    !candidates.some((opt) => opt.id === openSession.penugasanId)
  ) {
    const carried = await loadClockPenugasanById(executor, openSession.penugasanId);
    if (carried) candidates.push(carried);
  }
  if (candidates.length === 0) return [];

  const sessions = await listPenugasanSessions(
    executor,
    userId,
    candidates.map((opt) => opt.id),
  );
  const byPenugasan = new Map(sessions.map((s) => [s.penugasanId, s]));
  const regularOpen = Boolean(effective?.checkIn.at && !effective?.checkOut.at);

  return candidates.map((penugasan) => {
    const session = byPenugasan.get(penugasan.id) ?? null;
    const guard = evaluatePenugasanSessionGuard({
      penugasan,
      session,
      openSession: openSession && openSession.id !== session?.id ? openSession : null,
      regularOpen,
      now,
    });
    return {
      penugasan,
      jamMasuk: session?.jamMasuk.toISOString() ?? null,
      jamPulang: session?.jamPulang?.toISOString() ?? null,
      modeKerja: session?.modeKerja ?? null,
      ...guard,
    };
  });
}

export async function getTodayClockStatus(): Promise<TodayClockStatus | null> {
  const access = await getAttendanceAccess();
  if (!access) throw new Error("Unauthorized");
  if (!access.isActive) return null;
  const now = new Date();

  const [config, ctx] = await Promise.all([
    getAbsensiConfig(),
    resolveActiveClockContext(access.userId, now, db),
  ]);

  const {
    schedule,
    effective,
    legacyArkaRow,
    workDate,
    calendarDate,
    isClosingOpenLegacyCutover,
  } = ctx;
  const isManaged = schedule.state !== "legacy";
  const legacyShift = getShiftForJakartaDate(workDate, config);

  const shift =
    isManaged &&
    !isClosingOpenLegacyCutover &&
    schedule.state === "scheduled" &&
    schedule.startTime &&
    schedule.endTime
      ? {
          isWeekend: legacyShift.isWeekend,
          label: schedule.shiftName ?? "Terjadwal",
          jamMasuk: schedule.startTime,
          jamPulang: schedule.sessionState === "open" || schedule.sessionState === "completed"
            ? schedule.checkoutExpectedAt?.toLocaleTimeString("id-ID", {
                timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
              }).replace(".", ":") ?? "—"
            : schedule.endTime,
        }
      : isManaged && !isClosingOpenLegacyCutover
        ? {
            isWeekend: legacyShift.isWeekend,
            label:
              schedule.state === "holiday"
                ? "Libur"
                : schedule.state === "unresolved_roster"
                  ? "Jadwal belum tersedia"
                  : "Tidak dijadwalkan",
            jamMasuk: "—",
            jamPulang: "—",
          }
        : legacyShift;

  const outsideSchedule =
    isManaged && !isClosingOpenLegacyCutover && isOutsideScheduleState(schedule.state);
  const [penugasanOptions, linkedPenugasan] = await Promise.all([
    outsideSchedule && !effective?.checkIn.at
      ? listClockPenugasanOptions(access.userId, workDate, db)
      : Promise.resolve([] as ClockPenugasanOption[]),
    effective?.penugasanId
      ? loadClockPenugasanById(db, effective.penugasanId)
      : Promise.resolve(null),
  ]);

  const guard = getManagedBlockReason(
    schedule,
    effective,
    legacyArkaRow,
    now,
    isClosingOpenLegacyCutover,
    penugasanOptions.length,
  );
  const openPenugasanSession =
    isManaged && !isClosingOpenLegacyCutover
      ? await findOpenPenugasanSession(db, access.userId)
      : null;
  if (openPenugasanSession && guard.canClockIn) {
    guard.canClockIn = false;
    guard.blockReason =
      "Clock Out sesi Penugasan yang masih terbuka sebelum Clock In absensi harian.";
  }
  // A non-employee may finish a pre-existing session, never start one.
  if (!access.isEmployee && !guard.canClockOut && !openPenugasanSession) return null;
  if (!access.isEmployee) {
    guard.canClockIn = false;
    guard.blockReason = "Hanya pegawai aktif yang dapat melakukan Clock In.";
  }
  const penugasanSessions =
    isManaged && !isClosingOpenLegacyCutover
      ? await buildPenugasanSessionStatuses({
          openSession: openPenugasanSession,
          userId: access.userId,
          workDate,
          schedule,
          effective,
          now,
          executor: db,
        })
      : [];

  let record: TodayClockStatus["record"] = null;
  if (schedule.state === "legacy" || isClosingOpenLegacyCutover) {
    if (legacyArkaRow) {
      record = {
        id: legacyArkaRow.id,
        jamMasuk: legacyArkaRow.jamMasuk
          ? legacyArkaRow.jamMasuk.toISOString()
          : null,
        jamPulang: legacyArkaRow.jamPulang
          ? legacyArkaRow.jamPulang.toISOString()
          : null,
        status: legacyArkaRow.status,
        modeKerja: legacyArkaRow.modeKerja,
        keterlambatanMenit: legacyArkaRow.keterlambatanMenit ?? 0,
      };
    }
  } else if (
    effective &&
    (effective.checkIn.at || effective.checkOut.at || effective.arkaRecordId)
  ) {
    record = {
      id:
        effective.arkaRecordId ??
        effective.checkIn.evidenceId ??
        effective.checkOut.evidenceId ??
        "effective",
      jamMasuk: effective.checkIn.at ? effective.checkIn.at.toISOString() : null,
      jamPulang: effective.checkOut.at
        ? effective.checkOut.at.toISOString()
        : null,
      status: effective.status ?? "hadir",
      modeKerja: effective.modeKerja,
      keterlambatanMenit: effective.lateMinutes,
    };
  }

  return {
    trip: record?.jamMasuk && !record.jamPulang && record.modeKerja === "wfo"
      ? await tripState(db,access.userId,workDate) : null,
    tanggal: workDate,
    shift,
    config: access.canManageLegacyAbsensiConfig
      ? config
      : { ...config, locations: config.locations.filter((loc) => loc.isActive) },
    record,
    managed: {
      isManaged,
      workDate,
      calendarDate,
      scheduleState: schedule.state,
      groupName: schedule.groupName,
      shiftName: schedule.shiftName,
      endDayOffset: schedule.checkoutExpectedAt
        ? (getTodayIsoInJakarta(schedule.checkoutExpectedAt) > workDate ? 1 : 0)
        : (schedule.endDayOffset ?? 0),
      allowedModes:
        isManaged && !isClosingOpenLegacyCutover
          ? schedule.allowedModes
          : ["wfo", "wfh", "dinas_luar"],
      requireWfoGps:
        isManaged && !isClosingOpenLegacyCutover
          ? schedule.requireWfoGps
          : config.wajibGpsWfo,
      locations:
        isManaged && !isClosingOpenLegacyCutover ? schedule.locations : [],
      holidayLabel: schedule.holidayLabel,
      checkInSource:
        schedule.state === "legacy" || isClosingOpenLegacyCutover
          ? legacyArkaRow?.jamMasuk
            ? "arka"
            : null
          : (effective?.checkIn.source ?? null),
      checkOutSource:
        schedule.state === "legacy" || isClosingOpenLegacyCutover
          ? legacyArkaRow?.jamPulang
            ? "arka"
            : null
          : (effective?.checkOut.source ?? null),
      conflictReason:
        schedule.state === "legacy" || isClosingOpenLegacyCutover
          ? null
          : (effective?.conflictReason ?? null),
      canClockIn: guard.canClockIn,
      canClockOut: guard.canClockOut,
      blockReason: guard.blockReason,
      outsideSchedule,
      penugasanOptions,
      linkedPenugasan,
      penugasanSessions: access.isEmployee ? penugasanSessions : penugasanSessions.map((session) => ({ ...session, canClockIn: false })),
    },
  };
}

export async function clockIn(input: z.infer<typeof clockInSchema>) {
  const session = await requireSession();
  const parsed = clockInSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data Clock In tidak valid.",
    };
  }

  const { modeKerja, latitude, longitude, catatan, penugasanId } = parsed.data;
  const now = new Date();
  const hasCoords = typeof latitude === "number" && typeof longitude === "number";
  const accuracy = parsed.data.accuracy;
  if (latitude == null || longitude == null || accuracy == null) return {ok:false as const,error:"GPS wajib. Coba lagi atau ajukan koreksi absensi."};
  const point = {latitude,longitude,accuracy};

  const txResult = await withAttendanceRetry(
    () =>
      db.transaction(async (tx) => {
        // Lock protokol deterministik: user row (NO KEY UPDATE) lalu day lock.
        await lockAttendanceUserRows(tx, [session.user.id]);
        const [userRow] = await tx
          .select({ id: users.id, isActive: users.isActive, accountKind: users.accountKind })
          .from(users)
          .where(eq(users.id, session.user.id))
          .limit(1);

        if (!userRow || !isActiveEmployeeAccount(userRow)) {
          return {
            ok: false as const,
            error: "Hanya pegawai aktif yang dapat melakukan Clock In.",
          };
        }

        if (await findOpenPenugasanSession(tx, session.user.id)) {
          return {
            ok: false as const,
            error:
              "Clock Out sesi Penugasan yang masih terbuka sebelum Clock In absensi harian.",
          };
        }

        const ctx = await resolveActiveClockContext(session.user.id, now, tx);
        if (ctx.isClosingOpenLegacyCutover) {
          return {
            ok: false as const,
            error:
              "Anda masih memiliki Clock In legacy yang terbuka. Lakukan Clock Out terlebih dahulu.",
          };
        }

        const targetWorkDate = ctx.workDate;

        // Lock hari kerja sebelum cek dedup, snapshot, dan write atomik
        await acquireAttendanceDayLock(tx, session.user.id, targetWorkDate);

        // Revalidasi konteks setelah lock untuk cohort managed (overnight).
        if (ctx.schedule.state !== "legacy" && !ctx.isClosingOpenLegacyCutover) {
          const rechecked = await resolveActiveClockContext(
            session.user.id,
            new Date(),
            tx,
          );
          if (rechecked.workDate !== targetWorkDate) {
            throw new AttendanceContextChangedError();
          }
        }

        // Re-evaluate jadwal di bawah lock
        const schedule = await resolveAttendanceSchedule(
          session.user.id,
          targetWorkDate,
          { now, executor: tx },
        );

    if (
      (modeKerja === "wfh" || modeKerja === "dinas_luar") &&
      (!catatan || catatan.length < 3)
    ) {
      return {
        ok: false as const,
        error: `Catatan wajib diisi untuk mode ${modeKerja === "wfh" ? "WFH" : "Dinas Luar"}.`,
      };
    }

    // ── Cabang MANAGED COHORT ──────────────────────────────────────────────
    if (schedule.state !== "legacy") {
      const effective = await resolveEffectiveAttendance(
        session.user.id,
        targetWorkDate,
        { now, executor: tx, schedule },
      );

      if (effective.checkIn.at) {
        return {
          ok: false as const,
          error: "Anda sudah melakukan Clock In untuk hari kerja ini.",
        };
      }
      // C2: hari terjadwal mengikuti jadwal tetap; di luar jadwal wajib Penugasan.
      let linkedPenugasanId: string | null = null;
      const outsideSchedule = isOutsideScheduleState(schedule.state);
      if (outsideSchedule) {
        if (!penugasanId) {
          return {
            ok: false as const,
            error: `${describeOutsideSchedule(schedule)} Pilih Penugasan untuk tanggal ini agar dapat Clock In di luar jadwal.`,
          };
        }
        const verified = await verifyClockPenugasan(tx, {
          userId: session.user.id,
          workDate: targetWorkDate,
          penugasanId,
        });
        if (!verified.ok) {
          return { ok: false as const, error: verified.error };
        }
        linkedPenugasanId = verified.penugasan.id;
      } else if (schedule.state !== "scheduled") {
        return { ok: false as const, error: describeOutsideSchedule(schedule) };
      } else if (penugasanId) {
        return {
          ok: false as const,
          error: "Referensi Penugasan hanya dipakai untuk absensi di luar jadwal.",
        };
      }

      if (
        schedule.clockInWindowStart &&
        now.getTime() < schedule.clockInWindowStart.getTime()
      ) {
        return {
          ok: false as const,
          error: `Belum memasuki window Clock In (dibuka 4 jam sebelum shift ${schedule.startTime} WIB).`,
        };
      }
      if (
        schedule.clockInWindowEnd &&
        now.getTime() >= schedule.clockInWindowEnd.getTime()
      ) {
        return {
          ok: false as const,
          error: "Window Clock In untuk shift ini sudah berakhir.",
        };
      }

      if (!schedule.allowedModes.includes(modeKerja)) {
        return {
          ok: false as const,
          error: `Mode ${modeKerja.toUpperCase().replace("_", " ")} tidak diizinkan pada grup absensi Anda.`,
        };
      }

      const locationEval = hasCoords
        ? evaluateSnapshotLocations(latitude, longitude, schedule.locations)
        : null;
      const jarakMeter = locationEval
        ? (locationEval.matched?.distance ?? locationEval.nearest?.distance ?? null)
        : null;

      if (modeKerja === "wfo" && schedule.requireWfoGps) {
        if (!hasCoords || !locationEval || !locationEval.nearest) {
          return {
            ok: false as const,
            error:
              "Lokasi GPS wajib diaktifkan untuk Clock In WFO. Izinkan akses lokasi di browser Anda.",
          };
        }
        if (!locationEval.matched) {
          return {
            ok: false as const,
            error: `Anda berada ${locationEval.nearest.distance} meter dari lokasi terdekat (${locationEval.nearest.namaLokasi}, maksimal ${locationEval.nearest.radiusMeter} meter).`,
          };
        }
      }

      // Ambil/kunci snapshot immutable hari kerja di bawah lock
      const { snapshotId, schedule: lockedSchedule } =
        await ensureAttendanceDaySnapshot(
          session.user.id,
          targetWorkDate,
          tx,
          now,
        );

      const keterlambatanMenit = lockedSchedule.startsAt
        ? calculateLateMinutesFromInstant(
            now,
            lockedSchedule.startsAt,
            lockedSchedule.lateToleranceMinutes,
          )
        : 0;
      const status =
        modeKerja === "dinas_luar"
          ? "dinas_luar"
          : keterlambatanMenit > 0
            ? "terlambat"
            : "hadir";

      const [existingArka] = await tx
        .select()
        .from(absensiKaryawan)
        .where(
          and(
            eq(absensiKaryawan.userId, session.user.id),
            eq(absensiKaryawan.tanggal, targetWorkDate),
            eq(absensiKaryawan.sumber, "arka"),
          ),
        )
        .limit(1);

      const id = existingArka?.id ?? crypto.randomUUID();
      if (existingArka) {
        await tx
          .update(absensiKaryawan)
          .set({
            jamMasuk: now,
            status,
            modeKerja,
            keterlambatanMenit,
            latMasuk: hasCoords ? latitude : null,
            lngMasuk: hasCoords ? longitude : null,
            jarakMasukMeter: jarakMeter,
            catatan: catatan || existingArka.catatan,
            attendanceSnapshotId: snapshotId,
            penugasanId: linkedPenugasanId,
            updatedAt: now,
          })
          .where(eq(absensiKaryawan.id, existingArka.id));
      } else {
        await tx.insert(absensiKaryawan).values({
          id,
          userId: session.user.id,
          tanggal: targetWorkDate,
          jamMasuk: now,
          status,
          modeKerja,
          keterlambatanMenit,
          sumber: "arka",
          latMasuk: hasCoords ? latitude : null,
          lngMasuk: hasCoords ? longitude : null,
          jarakMasukMeter: jarakMeter,
          catatan: catatan || null,
          attendanceSnapshotId: snapshotId,
          penugasanId: linkedPenugasanId,
          updatedAt: now,
        });
      }

      await tx.insert(gpsEvents).values({
        ...point, userId:session.user.id, workDate:targetWorkDate,
        recordId:id, action:"in", mode:modeKerja,
        note:catatan ?? null,
      });
      await writeAuditLog(
        {
          userId: session.user.id,
          aksi: "ABSENSI_CLOCK_IN",
          entitasType: "absensi_karyawan",
          entitasId: id,
          detail: {
            workDate: targetWorkDate,
            snapshotId,
            modeKerja,
            status,
            keterlambatanMenit,
            outsideSchedule,
            penugasanId: linkedPenugasanId,
          },
        },
        tx,
      );

      return {
        ok: true as const,
        data: {
          id,
          workDate: targetWorkDate,
          jamMasuk: now.toISOString(),
          status,
          keterlambatanMenit,
          jarakMeter,
          outsideSchedule,
          penugasanId: linkedPenugasanId,
        },
      };
    }

    // ── Cabang LEGACY ──────────────────────────────────────────────────────
    const existing = await getLegacyArkaRow(
      session.user.id,
      targetWorkDate,
      tx,
    );
    if (existing?.jamMasuk) {
      return {
        ok: false as const,
        error: "Anda sudah melakukan Clock In hari ini.",
      };
    }
    if (penugasanId) {
      return {
        ok: false as const,
        error: "Referensi Penugasan hanya dipakai untuk absensi di luar jadwal.",
      };
    }

    const config = await getAbsensiConfig(tx);
    const locationEval = hasCoords
      ? evaluateLegacyLocations(latitude, longitude, config)
      : null;
    const jarakMeter = locationEval
      ? (locationEval.matched?.distance ?? locationEval.nearest?.distance ?? null)
      : null;

    if (modeKerja === "wfo" && config.wajibGpsWfo) {
      if (!hasCoords || !locationEval || !locationEval.nearest) {
        return {
          ok: false as const,
          error:
            "Lokasi GPS wajib diaktifkan untuk Clock In WFO. Izinkan akses lokasi di browser Anda.",
        };
      }
      if (!locationEval.matched) {
        return {
          ok: false as const,
          error: `Anda berada ${locationEval.nearest.distance} meter dari lokasi terdekat (${locationEval.nearest.namaLokasi}, maksimal ${locationEval.nearest.radiusMeter} meter). Gunakan mode WFH atau Dinas Luar jika sedang di luar kantor.`,
        };
      }
    }

    const shift = getShiftForJakartaDate(targetWorkDate, config);
    const keterlambatanMenit = calculateLateMinutes(
      now,
      targetWorkDate,
      shift.jamMasuk,
      config.toleransiTerlambatMenit,
    );
    const status =
      modeKerja === "dinas_luar"
        ? "dinas_luar"
        : keterlambatanMenit > 0
          ? "terlambat"
          : "hadir";

    const id = existing?.id ?? crypto.randomUUID();
    if (existing) {
      await tx
        .update(absensiKaryawan)
        .set({
          jamMasuk: now,
          status,
          modeKerja,
          keterlambatanMenit,
          latMasuk: hasCoords ? latitude : null,
          lngMasuk: hasCoords ? longitude : null,
          jarakMasukMeter: jarakMeter,
          catatan: catatan || existing.catatan,
          updatedAt: now,
        })
        .where(eq(absensiKaryawan.id, existing.id));
    } else {
      await tx.insert(absensiKaryawan).values({
        id,
        userId: session.user.id,
        tanggal: targetWorkDate,
        jamMasuk: now,
        status,
        modeKerja,
        keterlambatanMenit,
        sumber: "arka",
        latMasuk: hasCoords ? latitude : null,
        lngMasuk: hasCoords ? longitude : null,
        jarakMasukMeter: jarakMeter,
        catatan: catatan || null,
        updatedAt: now,
      });
    }

    await tx.insert(gpsEvents).values({
      ...point, userId:session.user.id, workDate:targetWorkDate,
      recordId:id, action:"in", mode:modeKerja,
      note:catatan ?? null,
    });
    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ABSENSI_CLOCK_IN",
        entitasType: "absensi_karyawan",
        entitasId: id,
        detail: {
          tanggal: targetWorkDate,
          modeKerja,
          status,
          keterlambatanMenit,
        },
      },
      tx,
    );

    return {
      ok: true as const,
      data: {
        id,
        workDate: targetWorkDate,
        jamMasuk: now.toISOString(),
        status,
        keterlambatanMenit,
        jarakMeter,
        outsideSchedule: false,
        penugasanId: null,
      },
    };
      }),
    3,
  ).catch(() => {
    throw new Error("Gagal mencatat Clock In.");
  });

  if (!txResult.ok) return txResult;

  revalidatePath("/dashboard");
  revalidatePath("/absensi");
  revalidateDashboardTag(DASHBOARD_TAGS.kepegawaian);
  return txResult;
}

export async function clockOut(input: z.infer<typeof clockOutSchema>) {
  const session = await requireSession();
  const parsed = clockOutSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data Clock Out tidak valid.",
    };
  }

  const { latitude, longitude, catatan } = parsed.data;
  const now = new Date();
  const hasCoords = typeof latitude === "number" && typeof longitude === "number";
  const accuracy = parsed.data.accuracy;
  if (latitude == null || longitude == null || accuracy == null) return {ok:false as const,error:"GPS wajib. Coba lagi atau ajukan koreksi absensi."};
  const point = {latitude,longitude,accuracy};

  const txResult = await withAttendanceRetry(
    () =>
      db.transaction(async (tx) => {
        // Lock protokol deterministik: user row (NO KEY UPDATE) lalu day lock.
        await lockAttendanceUserRows(tx, [session.user.id]);
        const [userRow] = await tx
          .select({ id: users.id, isActive: users.isActive })
          .from(users)
          .where(eq(users.id, session.user.id))
          .limit(1);

        if (!userRow || !userRow.isActive) {
          return {
            ok: false as const,
            error: "Akun Anda tidak aktif dan tidak dapat melakukan Clock Out.",
          };
        }

        const ctx = await resolveActiveClockContext(session.user.id, now, tx);
        const targetWorkDate = ctx.workDate;

        await acquireAttendanceDayLock(tx, session.user.id, targetWorkDate);

        // Revalidasi konteks setelah lock untuk cohort managed (overnight).
        if (ctx.schedule.state !== "legacy" && !ctx.isClosingOpenLegacyCutover) {
          const rechecked = await resolveActiveClockContext(
            session.user.id,
            new Date(),
            tx,
          );
          if (rechecked.workDate !== targetWorkDate) {
            throw new AttendanceContextChangedError();
          }
        }

        const schedule = await resolveAttendanceSchedule(
          session.user.id,
          targetWorkDate,
          { now, executor: tx },
        );

    const trip = await tripState(tx,session.user.id,targetWorkDate);
    if (trip?.id !== parsed.data.tripId || (trip && trip.recordId !== (ctx.effective?.arkaRecordId ?? ctx.legacyArkaRow?.id))) {
      return {ok:false as const,error:"Status dinas berubah. Muat ulang sebelum Clock Out."};
    }

    // ── Cabang MANAGED COHORT (bukan penutupan row legacy cutover) ─────────
    if (schedule.state !== "legacy" && !ctx.isClosingOpenLegacyCutover) {
      const effective = await resolveEffectiveAttendance(
        session.user.id,
        targetWorkDate,
        { now, executor: tx, schedule },
      );

      if (!effective.checkIn.at) {
        return {
          ok: false as const,
          error: "Anda belum melakukan Clock In untuk hari kerja ini.",
        };
      }
      if (effective.checkOut.at) {
        return {
          ok: false as const,
          error: "Anda sudah melakukan Clock Out untuk hari kerja ini.",
        };
      }
      if (now.getTime() < effective.checkIn.at.getTime()) {
        return {
          ok: false as const,
          error: "Waktu Clock Out tidak boleh mendahului waktu Clock In.",
        };
      }

      const effectiveMode: AttendanceMode = effective.modeKerja ?? "wfo";

      // Ekspektasi pulang & window mengikuti jadwal efektif (live), bukan snapshot
      // lama. Sesi yang sudah dimulai tetap boleh ditutup walau jadwal berubah off.
      const liveSchedule = await resolveAttendanceSchedule(
        session.user.id,
        targetWorkDate,
        { now, executor: tx, purpose: "live" },
      );
      if (
        liveSchedule.state === "scheduled" &&
        liveSchedule.clockOutWindowEnd &&
        now.getTime() > Math.max(
          getManagedCheckoutWindowEnd(schedule),
          getManagedCheckoutWindowEnd(liveSchedule),
        )
      ) {
        return {
          ok: false as const,
          error:
            "Window Clock Out untuk tanggal kerja ini telah berakhir.",
        };
      }

      const locationEval = hasCoords
        ? evaluateSnapshotLocations(latitude, longitude, schedule.locations)
        : null;
      const jarakMeter = locationEval
        ? (locationEval.matched?.distance ?? locationEval.nearest?.distance ?? null)
        : null;

      if (!trip && effectiveMode === "wfo" && schedule.requireWfoGps) {
        if (!hasCoords || !locationEval || !locationEval.nearest) {
          return {
            ok: false as const,
            error: "Lokasi GPS wajib diaktifkan untuk Clock Out WFO.",
          };
        }
        if (!locationEval.matched) {
          return {
            ok: false as const,
            error: `Anda berada ${locationEval.nearest.distance} meter dari lokasi terdekat (${locationEval.nearest.namaLokasi}, maksimal ${locationEval.nearest.radiusMeter} meter).`,
          };
        }
      }

      const { snapshotId } = await ensureAttendanceDaySnapshot(
        session.user.id,
        targetWorkDate,
        tx,
        now,
      );

      const [existingArka] = await tx
        .select()
        .from(absensiKaryawan)
        .where(
          and(
            eq(absensiKaryawan.userId, session.user.id),
            eq(absensiKaryawan.tanggal, targetWorkDate),
            eq(absensiKaryawan.sumber, "arka"),
          ),
        )
        .limit(1);

      let recordId: string;
      if (existingArka) {
        const mergedCatatan = catatan
          ? existingArka.catatan
            ? `${existingArka.catatan} | Pulang: ${catatan}`
            : `Pulang: ${catatan}`
          : existingArka.catatan;
        await tx
          .update(absensiKaryawan)
          .set({
            jamPulang: now,
            latPulang: hasCoords ? latitude : null,
            lngPulang: hasCoords ? longitude : null,
            jarakPulangMeter: jarakMeter,
            catatan: mergedCatatan,
            attendanceSnapshotId: existingArka.attendanceSnapshotId ?? snapshotId,
            updatedAt: now,
          })
          .where(eq(absensiKaryawan.id, existingArka.id));
        recordId = existingArka.id;
      } else {
        // Clock-out setelah masuk manual lokal: buat baris `sumber='arka'` hanya berisi jamPulang,
        // tanpa menyalin atau menimpa jamMasuk sumber manual.
        recordId = crypto.randomUUID();
        const status =
          effectiveMode === "dinas_luar"
            ? "dinas_luar"
            : effective.lateMinutes > 0
              ? "terlambat"
              : "hadir";
        await tx.insert(absensiKaryawan).values({
          id: recordId,
          userId: session.user.id,
          tanggal: targetWorkDate,
          jamMasuk: null,
          jamPulang: now,
          status,
          modeKerja: effectiveMode,
          keterlambatanMenit: effective.lateMinutes,
          sumber: "arka",
          latPulang: hasCoords ? latitude : null,
          lngPulang: hasCoords ? longitude : null,
          jarakPulangMeter: jarakMeter,
          catatan: catatan ? `Pulang: ${catatan}` : null,
          attendanceSnapshotId: snapshotId,
          updatedAt: now,
        });
      }

      // Finalisasi ekspektasi pulang live sekali (atomik di clock-out). Perubahan
      // jadwal berikutnya tidak lagi menulis snapshot karena marker sudah terisi.
      await tx
        .update(attendanceDaySnapshots)
        .set({
          checkoutExpectedAt: liveSchedule.endsAt ?? null,
          checkoutFinalizedAt: now,
        })
        .where(
          and(
            eq(attendanceDaySnapshots.id, snapshotId),
            isNull(attendanceDaySnapshots.checkoutFinalizedAt),
          ),
        );

      await tx.insert(gpsEvents).values({
        ...point, userId:session.user.id, workDate:targetWorkDate,
        recordId:recordId, action:"out", mode:trip ? "dinas_luar" : effectiveMode,
        note:catatan ?? null,
      });
      await writeAuditLog(
        {
          userId: session.user.id,
          aksi: "ABSENSI_CLOCK_OUT",
          entitasType: "absensi_karyawan",
          entitasId: recordId,
          detail: {
            workDate: targetWorkDate,
            snapshotId,
            checkInSource: effective.checkIn.source,
            checkoutExpectedAt: liveSchedule.endsAt
              ? liveSchedule.endsAt.toISOString()
              : null,
          },
        },
        tx,
      );

      return {
        ok: true as const,
        data: {
          id: recordId,
          workDate: targetWorkDate,
          jamPulang: now.toISOString(),
          jarakMeter,
        },
      };
    }

    // ── Cabang LEGACY (termasuk menutup row legacy terbuka saat cutover) ───
    const existingArka = await getLegacyArkaRow(
      session.user.id,
      targetWorkDate,
      tx,
    );
    if (!existingArka || !existingArka.jamMasuk) {
      return {
        ok: false as const,
        error: "Anda belum melakukan Clock In hari ini.",
      };
    }
    if (existingArka.jamPulang) {
      return {
        ok: false as const,
        error: "Anda sudah melakukan Clock Out hari ini.",
      };
    }
    if (now.getTime() < existingArka.jamMasuk.getTime()) {
      return {
        ok: false as const,
        error: "Waktu Clock Out tidak boleh mendahului waktu Clock In.",
      };
    }

    const effectiveMode: AttendanceMode = existingArka.modeKerja ?? "wfo";
    const config = await getAbsensiConfig(tx);
    const locationEval = hasCoords
      ? evaluateLegacyLocations(latitude, longitude, config)
      : null;
    const jarakMeter = locationEval
      ? (locationEval.matched?.distance ?? locationEval.nearest?.distance ?? null)
      : null;

    if (!trip && effectiveMode === "wfo" && config.wajibGpsWfo) {
      if (!hasCoords || !locationEval || !locationEval.nearest) {
        return {
          ok: false as const,
          error: "Lokasi GPS wajib diaktifkan untuk Clock Out WFO.",
        };
      }
      if (!locationEval.matched) {
        return {
          ok: false as const,
          error: `Anda berada ${locationEval.nearest.distance} meter dari lokasi terdekat (${locationEval.nearest.namaLokasi}, maksimal ${locationEval.nearest.radiusMeter} meter).`,
        };
      }
    }

    const mergedCatatan = catatan
      ? existingArka.catatan
        ? `${existingArka.catatan} | Pulang: ${catatan}`
        : `Pulang: ${catatan}`
      : existingArka.catatan;
    await tx
      .update(absensiKaryawan)
      .set({
        jamPulang: now,
        latPulang: hasCoords ? latitude : null,
        lngPulang: hasCoords ? longitude : null,
        jarakPulangMeter: jarakMeter,
        catatan: mergedCatatan,
        updatedAt: now,
      })
      .where(eq(absensiKaryawan.id, existingArka.id));
    const recordId = existingArka.id;

    await tx.insert(gpsEvents).values({
      ...point, userId:session.user.id, workDate:targetWorkDate,
      recordId:recordId, action:"out", mode:trip ? "dinas_luar" : effectiveMode,
      note:catatan ?? null,
    });
    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ABSENSI_CLOCK_OUT",
        entitasType: "absensi_karyawan",
        entitasId: recordId,
        detail: { tanggal: targetWorkDate },
      },
      tx,
    );

    return {
      ok: true as const,
      data: {
        id: recordId,
        workDate: targetWorkDate,
        jamPulang: now.toISOString(),
        jarakMeter,
      },
    };
      }),
    3,
  ).catch(() => {
    throw new Error("Gagal mencatat Clock Out.");
  });

  if (!txResult.ok) return txResult;

  revalidatePath("/dashboard");
  revalidatePath("/absensi");
  revalidateDashboardTag(DASHBOARD_TAGS.kepegawaian);
  return txResult;
}

// ─── C2: SESI PENUGASAN TERPISAH ─────────────────────────────────────────────

function hasOpenRegularSession(ctx: ActiveClockResolution): boolean {
  if (ctx.isClosingOpenLegacyCutover) return true;
  if (ctx.legacyArkaRow?.jamMasuk && !ctx.legacyArkaRow.jamPulang) return true;
  return Boolean(ctx.effective?.checkIn.at && !ctx.effective.checkOut.at);
}

/**
 * Clock In sesi Penugasan yang terpisah dari absensi harian. Sesi reguler di
 * `absensi_karyawan` tidak diubah. Lock mengikuti protokol clock: user row
 * lalu day lock terurut.
 */
export async function clockInPenugasan(
  input: z.input<typeof penugasanClockInSchema>,
) {
  const session = await requireSession();
  const parsed = penugasanClockInSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data Clock In Penugasan tidak valid.",
    };
  }
  const { penugasanId, modeKerja, latitude, longitude, catatan } = parsed.data;
  if ((modeKerja === "wfh" || modeKerja === "dinas_luar") && (!catatan || catatan.length < 3)) {
    return {
      ok: false as const,
      error: `Catatan wajib diisi untuk mode ${modeKerja === "wfh" ? "WFH" : "Dinas Luar"}.`,
    };
  }
  const now = new Date();
  const hasCoords = typeof latitude === "number" && typeof longitude === "number";
  const accuracy = parsed.data.accuracy;
  if (latitude == null || longitude == null || accuracy == null) return {ok:false as const,error:"GPS wajib. Coba lagi atau ajukan koreksi absensi."};
  const point = {latitude,longitude,accuracy};
  const userId = session.user.id;

  const txResult = await withAttendanceRetry(
    () =>
      db.transaction(async (tx) => {
        await lockAttendanceUserRows(tx, [userId]);
        const [userRow] = await tx
          .select({ isActive: users.isActive, accountKind: users.accountKind })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        if (!userRow || !isActiveEmployeeAccount(userRow)) {
          return { ok: false as const, error: "Hanya pegawai aktif yang dapat melakukan Clock In." };
        }

        const loaded = await loadClockPenugasanById(tx, penugasanId);
        const verified = loaded
          ? await verifyClockPenugasan(tx, { userId, workDate: loaded.tanggal, penugasanId })
          : ({ ok: false, error: "Penugasan tidak ditemukan." } as const);
        if (!verified.ok) return { ok: false as const, error: verified.error };
        const penugasan = verified.penugasan;

        const ctx = await resolveActiveClockContext(userId, now, tx);
        await acquireAttendanceDaysLock(tx, userId, [penugasan.tanggal, ctx.workDate]);

        const [existing] = await tx
          .select()
          .from(attendancePenugasanSessions)
          .where(eq(attendancePenugasanSessions.penugasanId, penugasan.id))
          .limit(1);
        const openSession = await findOpenPenugasanSession(tx, userId);
        const guard = evaluatePenugasanSessionGuard({
          penugasan,
          session: existing ?? null,
          openSession: openSession && openSession.id !== existing?.id ? openSession : null,
          regularOpen: hasOpenRegularSession(ctx),
          now,
        });
        if (!guard.canClockIn) {
          return {
            ok: false as const,
            error: guard.blockReason ?? "Sesi Penugasan ini sudah tercatat.",
          };
        }

        const schedule = await resolveAttendanceSchedule(userId, penugasan.tanggal, {
          now,
          executor: tx,
          purpose: "live",
        });
        if (schedule.state === "legacy") {
          return {
            ok: false as const,
            error: "Sesi Penugasan terpisah hanya tersedia untuk pegawai dengan jadwal absensi terkelola.",
          };
        }
        if (!schedule.allowedModes.includes(modeKerja)) {
          return {
            ok: false as const,
            error: `Mode ${modeKerja.toUpperCase().replace("_", " ")} tidak diizinkan pada grup absensi Anda.`,
          };
        }
        const locationEval = hasCoords
          ? evaluateSnapshotLocations(latitude, longitude, schedule.locations)
          : null;
        if (modeKerja === "wfo" && schedule.requireWfoGps) {
          if (!hasCoords || !locationEval?.nearest) {
            return { ok: false as const, error: "Lokasi GPS wajib diaktifkan untuk Clock In WFO. Izinkan akses lokasi di browser Anda." };
          }
          if (!locationEval.matched) {
            return {
              ok: false as const,
              error: `Anda berada ${locationEval.nearest.distance} meter dari lokasi terdekat (${locationEval.nearest.namaLokasi}, maksimal ${locationEval.nearest.radiusMeter} meter).`,
            };
          }
        }
        const jarakMeter = locationEval
          ? (locationEval.matched?.distance ?? locationEval.nearest?.distance ?? null)
          : null;

        const id = crypto.randomUUID();
        await tx.insert(attendancePenugasanSessions).values({
          id,
          userId,
          penugasanId: penugasan.id,
          workDate: penugasan.tanggal,
          modeKerja,
          jamMasuk: now,
          latMasuk: hasCoords ? latitude : null,
          lngMasuk: hasCoords ? longitude : null,
          jarakMasukMeter: jarakMeter,
          catatan: catatan || null,
          createdAt: now,
          updatedAt: now,
        });
        await tx.insert(gpsEvents).values({
          ...point, userId:session.user.id, workDate:penugasan.tanggal,
          recordId:id, action:"task_in", mode:modeKerja,
          note:catatan ?? null,
        });
        await writeAuditLog(
          {
            userId,
            aksi: "ABSENSI_PENUGASAN_CLOCK_IN",
            entitasType: "attendance_penugasan_session",
            entitasId: id,
            detail: { workDate: penugasan.tanggal, penugasanId: penugasan.id, modeKerja },
          },
          tx,
        );
        return {
          ok: true as const,
          data: { id, penugasanId: penugasan.id, workDate: penugasan.tanggal, jamMasuk: now.toISOString(), jarakMeter },
        };
      }),
    3,
  ).catch(() => {
    throw new Error("Gagal mencatat Clock In Penugasan.");
  });

  if (!txResult.ok) return txResult;
  revalidatePath("/dashboard");
  revalidatePath("/absensi");
  revalidatePath("/lembur");
  revalidateDashboardTag(DASHBOARD_TAGS.kepegawaian);
  return txResult;
}

/**
 * Clock Out sesi Penugasan. Tidak dibatasi tenggat agar sesi yang terlupa
 * tidak mengunci Clock In absensi harian berikutnya.
 */
export async function clockOutPenugasan(
  input: z.input<typeof penugasanClockOutSchema>,
) {
  const session = await requireSession();
  const parsed = penugasanClockOutSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data Clock Out Penugasan tidak valid.",
    };
  }
  const { penugasanId, latitude, longitude, catatan } = parsed.data;
  const now = new Date();
  const hasCoords = typeof latitude === "number" && typeof longitude === "number";
  const accuracy = parsed.data.accuracy;
  if (latitude == null || longitude == null || accuracy == null) return {ok:false as const,error:"GPS wajib. Coba lagi atau ajukan koreksi absensi."};
  const point = {latitude,longitude,accuracy};
  const userId = session.user.id;

  const txResult = await withAttendanceRetry(
    () =>
      db.transaction(async (tx) => {
        await lockAttendanceUserRows(tx, [userId]);
        const [actor] = await tx.select({active:users.isActive}).from(users).where(eq(users.id,userId));
        if (!actor?.active) return {ok:false as const,error:"Akun tidak aktif."};
        const [open] = await tx
          .select()
          .from(attendancePenugasanSessions)
          .where(
            and(
              eq(attendancePenugasanSessions.userId, userId),
              eq(attendancePenugasanSessions.penugasanId, penugasanId),
              isNull(attendancePenugasanSessions.jamPulang),
            ),
          )
          .limit(1);
        if (!open) {
          return { ok: false as const, error: "Tidak ada sesi Penugasan terbuka untuk penugasan ini." };
        }
        await acquireAttendanceDayLock(tx, userId, open.workDate);
        if (now.getTime() < open.jamMasuk.getTime()) {
          return { ok: false as const, error: "Waktu Clock Out tidak boleh lebih awal dari Clock In." };
        }

        const schedule = await resolveAttendanceSchedule(userId, open.workDate, {
          now,
          executor: tx,
          purpose: "live",
        });
        const locationEval = hasCoords
          ? evaluateSnapshotLocations(latitude, longitude, schedule.locations)
          : null;
        if (open.modeKerja === "wfo" && schedule.state !== "legacy" && schedule.requireWfoGps) {
          if (!hasCoords || !locationEval?.nearest) {
            return { ok: false as const, error: "Lokasi GPS wajib diaktifkan untuk Clock Out WFO. Izinkan akses lokasi di browser Anda." };
          }
          if (!locationEval.matched) {
            return {
              ok: false as const,
              error: `Anda berada ${locationEval.nearest.distance} meter dari lokasi terdekat (${locationEval.nearest.namaLokasi}, maksimal ${locationEval.nearest.radiusMeter} meter).`,
            };
          }
        }
        const jarakMeter = locationEval
          ? (locationEval.matched?.distance ?? locationEval.nearest?.distance ?? null)
          : null;

        await tx
          .update(attendancePenugasanSessions)
          .set({
            jamPulang: now,
            latPulang: hasCoords ? latitude : null,
            lngPulang: hasCoords ? longitude : null,
            jarakPulangMeter: jarakMeter,
            catatan: catatan
              ? open.catatan ? `${open.catatan} | Pulang: ${catatan}` : `Pulang: ${catatan}`
              : open.catatan,
            updatedAt: now,
          })
          .where(eq(attendancePenugasanSessions.id, open.id));
        await tx.insert(gpsEvents).values({
          ...point, userId:session.user.id, workDate:open.workDate,
          recordId:open.id, action:"task_out", mode:open.modeKerja,
          note:catatan ?? null,
        });
        await writeAuditLog(
          {
            userId,
            aksi: "ABSENSI_PENUGASAN_CLOCK_OUT",
            entitasType: "attendance_penugasan_session",
            entitasId: open.id,
            detail: { workDate: open.workDate, penugasanId },
          },
          tx,
        );
        return {
          ok: true as const,
          data: { id: open.id, penugasanId, workDate: open.workDate, jamPulang: now.toISOString() },
        };
      }),
    3,
  ).catch(() => {
    throw new Error("Gagal mencatat Clock Out Penugasan.");
  });

  if (!txResult.ok) return txResult;
  revalidatePath("/dashboard");
  revalidatePath("/absensi");
  revalidatePath("/lembur");
  revalidateDashboardTag(DASHBOARD_TAGS.kepegawaian);
  return txResult;
}



const tripInput = z.object({
  action:z.enum(["depart","arrive","finish"]),
  recordId:z.string().min(1).max(128),
  tripId:z.number().int().positive().optional(),
  note:z.string().trim().max(300),
  latitude:z.number().min(-90).max(90),
  longitude:z.number().min(-180).max(180),
  accuracy:z.number().finite().nonnegative(),
}).strict();

export async function recordTrip(input: unknown) {
  const {user} = await requireSession();
  const {action,recordId,tripId,note,...point} = tripInput.parse(input);
  if (action==="depart" && note.length<3) throw new Error("Tujuan wajib diisi.");
  await db.transaction(async tx=>{
    await lockAttendanceUserRows(tx,[user.id]);
    const [account] = await tx.select({active:users.isActive, accountKind:users.accountKind}).from(users).where(eq(users.id,user.id));
    if (!account?.active || (action === "depart" && account.accountKind !== "employee")) throw new Error("Forbidden");
    const now = new Date();
    const {workDate} = await resolveActiveClockContext(user.id,now,tx);
    await acquireAttendanceDayLock(tx,user.id,workDate);
    const ctx = await resolveActiveClockContext(user.id,now,tx);
    const row = await getLegacyArkaRow(user.id,workDate,tx);
    if (ctx.workDate!==workDate || !row?.jamMasuk || row.jamPulang || row.id!==recordId ||
      row.modeKerja!=="wfo" || ctx.effective?.checkOut.at || !hasOpenRegularSession(ctx))
      throw new Error("Sesi WFO tidak aktif.");
    if (action==="depart" && ctx.schedule.state!=="legacy" && !ctx.schedule.allowedModes.includes("dinas_luar"))
      throw new Error("Mode dinas tidak tersedia.");
    const last = await tripState(tx,user.id,workDate);
    if (last?.id!==tripId || (last && last.recordId!==recordId) ||
        (action==="depart" ? !!last : !last || (action==="arrive" && last.action!=="depart")))
      throw new Error("Status dinas berubah.");
    await tx.insert(gpsEvents).values({...point,userId:user.id,workDate,recordId,action,mode:"dinas_luar",note:note||null});
    await writeAuditLog({userId:user.id,aksi:"ABSENSI_DINAS_"+action.toUpperCase(),
      entitasType:"absensi_karyawan",entitasId:recordId,detail:{workDate}},tx);
  });
  revalidatePath("/absensi");
}
