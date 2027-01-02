"use server";

import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { nanoid } from "nanoid";
import type { z } from "zod";
import { isActiveEmployeeAccount } from "@/lib/account-kind";
import { activeEmployeeIdentity } from "@/server/lib/employee-identity";
import { db } from "@/server/db";
import {
  absensiLocations,
  attendanceDaySnapshots,
  attendanceFixedWeekdays,
  attendanceGroupHolidays,
  attendanceGroupLocations,
  attendanceGroupMemberships,
  attendanceGroups,
  attendanceGroupVersions,
  attendanceRosterDays,
  attendanceShifts,
  attendanceShiftVersions,
  cutiBersama,
  nationalHolidays,
  users,
  type AttendanceMode,
  type AttendanceScheduleType,
} from "@/server/db/schema";
import { requireExplicitCapability } from "@/server/actions/auth";
import {
  listActiveUsersWithExplicitCapability,
  userHasExplicitCapability,
  type CapabilityExecutor,
} from "@/server/lib/user-capabilities";
import { revalidateDashboardTag } from "@/server/lib/dashboard-revalidate";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { writeAuditLog } from "@/server/lib/audit";
import { requireGeofenceManagement } from "@/server/lib/geofence-access";
import {
  computeShiftInstants,
  doShiftIntervalsOverlap,
  normalizeTimeToHHmm,
} from "@/lib/absensi-utils";
import { addDaysToIsoDate, getTodayIsoInJakarta } from "@/lib/utils";
import {
  acquireAttendanceDayLock,
  findOverlappingMembership,
  getGroupShiftStartTimesForDateInTx,
  validateFixedWeekdaysNoOverlap,
  validateFutureEffectiveDate,
  validateShiftWindowNotOpen,
} from "@/server/lib/attendance-schedule";
import {
  commitScheduleOverrideInTx,
  previewScheduleOverride,
} from "@/server/lib/attendance-schedule-override";
import {
  extractPgErrorCode,
  isRetryableAttendanceConflict,
  lockAttendanceGroupRows,
  withAttendanceRetry,
} from "@/server/lib/attendance-lock";
import {
  buildGroupVersionPublishPlan,
  GROUP_CHANGE_REASON_DEFAULT,
} from "@/server/lib/attendance-group-plans";
import {
  commitScheduleChangeInTx,
  previewScheduleChange,
  ScheduleChangeStaleError,
} from "@/server/lib/attendance-schedule-change";
import {
  ATTENDANCE_REMINDER_HORIZON_DAYS,
  markAttendanceReminderScopeDirty,
} from "@/server/lib/attendance-reminders";
import {
  archiveAttendanceLocationSchema,
  archiveAttendanceShiftSchema,
  assignAttendanceGroupMembershipSchema,
  assignAttendanceGroupMembershipsSchema,
  createAttendanceGroupSchema,
  createAttendanceLocationSchema,
  createAttendanceShiftSchema,
  createAttendanceShiftVersionSchema,
  deleteAttendanceGroupHolidaySchema,
  endAttendanceGroupMembershipSchema,
  publishAttendanceGroupVersionSchema,
  publishAttendanceRosterSchema,
  saveAttendanceGroupVersionDraftSchema,
  saveAttendanceRosterDraftSchema,
  updateAttendanceLocationSchema,
  upsertAttendanceGroupHolidaySchema,
  previewAttendanceScheduleOverrideSchema,
  commitAttendanceScheduleOverrideSchema,
  attendanceGroupChangeSchema,
} from "@/lib/validators/attendance-management.schema";

function revalidateAttendancePaths() {
  revalidatePath("/absensi");
  revalidatePath("/absensi/kelola");
  revalidatePath("/dashboard");
  revalidateDashboardTag(DASHBOARD_TAGS.kepegawaian);
}

/**
 * Tanggal horizon reminder mulai `startIso` (dipangkas ke hari ini..horizon).
 * Dipakai untuk menandai cakupan terdampak mutasi jadwal ke rebuild batch.
 */
function horizonDatesFrom(startIso: string, now = new Date()): string[] {
  const today = getTodayIsoInJakarta(now);
  const horizonEnd = addDaysToIsoDate(today, ATTENDANCE_REMINDER_HORIZON_DAYS);
  let cursor = startIso > today ? startIso : today;
  const dates: string[] = [];
  while (cursor <= horizonEnd && dates.length <= ATTENDANCE_REMINDER_HORIZON_DAYS + 1) {
    dates.push(cursor);
    cursor = addDaysToIsoDate(cursor, 1);
  }
  return dates;
}

/**
 * Validasi approver koreksi per versi grup (D-06):
 * - `null` diizinkan untuk kompatibilitas versi lama yang approver-nya kosong.
 * - Jika diisi: akun harus ada, aktif, dan memiliki izin eksplisit
 *   `absensi:correction_approve` (Super Admin diizinkan, admin biasa tanpa
 *   grant ditolak).
 */
async function validateCorrectionApproverSelection(
  executor: CapabilityExecutor,
  approverUserId: string | null | undefined,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!approverUserId) return { ok: true };

  if (
    !(await userHasExplicitCapability(
      approverUserId,
      "absensi:correction_approve",
      executor,
    ))
  ) {
    return {
      ok: false,
      error:
        "Approver koreksi harus akun aktif dengan izin absensi:correction_approve.",
    };
  }

  return { ok: true };
}

// ─── SHIFTS ───────────────────────────────────────────────────────────────────

export interface AttendanceShiftWithVersions {
  id: string;
  code: string;
  name: string;
  archivedAt: string | null;
  versions: Array<{
    id: string;
    version: number;
    startTime: string;
    endTime: string;
    endDayOffset: 0 | 1;
    lateToleranceMinutes: number;
    createdAt: string;
  }>;
}

export async function listAttendanceShifts(): Promise<
  AttendanceShiftWithVersions[]
> {
  await requireExplicitCapability("absensi:manage");

  const [shifts, versions] = await Promise.all([
    db.select().from(attendanceShifts).orderBy(asc(attendanceShifts.code)),
    db
      .select()
      .from(attendanceShiftVersions)
      .orderBy(desc(attendanceShiftVersions.version)),
  ]);

  const versionsByShift = new Map<string, AttendanceShiftWithVersions["versions"]>();
  for (const v of versions) {
    const list = versionsByShift.get(v.shiftId) ?? [];
    list.push({
      id: v.id,
      version: v.version,
      startTime: normalizeTimeToHHmm(v.startTime),
      endTime: normalizeTimeToHHmm(v.endTime),
      endDayOffset: (v.endDayOffset === 1 ? 1 : 0) as 0 | 1,
      lateToleranceMinutes: v.lateToleranceMinutes,
      createdAt: v.createdAt.toISOString(),
    });
    versionsByShift.set(v.shiftId, list);
  }

  return shifts.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    archivedAt: s.archivedAt ? s.archivedAt.toISOString() : null,
    versions: versionsByShift.get(s.id) ?? [],
  }));
}

export async function createAttendanceShift(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = createAttendanceShiftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data shift tidak valid.",
    };
  }

  const normalizedCode = parsed.data.code.toUpperCase();
  const now = new Date();

  const txResult = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: attendanceShifts.id })
      .from(attendanceShifts)
      .where(eq(attendanceShifts.code, normalizedCode))
      .limit(1);

    if (existing) {
      return {
        ok: false as const,
        error: `Kode shift ${normalizedCode} sudah digunakan.`,
      };
    }

    const shiftId = `shift_${nanoid(20)}`;
    const versionId = `shiftv_${nanoid(20)}`;

    await tx.insert(attendanceShifts).values({
      id: shiftId,
      code: normalizedCode,
      name: parsed.data.name,
      archivedAt: null,
      createdBy: session.user.id,
      createdAt: now,
      updatedAt: now,
    });

    await tx.insert(attendanceShiftVersions).values({
      id: versionId,
      shiftId,
      version: 1,
      startTime: parsed.data.startTime,
      endTime: parsed.data.endTime,
      endDayOffset: parsed.data.endDayOffset,
      lateToleranceMinutes: parsed.data.lateToleranceMinutes,
      createdBy: session.user.id,
      createdAt: now,
    });

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_SHIFT_CREATED",
        entitasType: "attendance_shift",
        entitasId: shiftId,
        detail: {
          code: normalizedCode,
          name: parsed.data.name,
          versionId,
          startTime: parsed.data.startTime,
          endTime: parsed.data.endTime,
          endDayOffset: parsed.data.endDayOffset,
          lateToleranceMinutes: parsed.data.lateToleranceMinutes,
        },
      },
      tx,
    );

    return { ok: true as const, shiftId, versionId };
  });

  if (txResult.ok) revalidateAttendancePaths();
  return txResult;
}

export async function createAttendanceShiftVersion(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = createAttendanceShiftVersionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data versi shift tidak valid.",
    };
  }

  const now = new Date();
  const txResult = await db.transaction(async (tx) => {
    const [shift] = await tx
      .select()
      .from(attendanceShifts)
      .where(eq(attendanceShifts.id, parsed.data.shiftId))
      .for("update");

    if (!shift) {
      return { ok: false as const, error: "Master shift tidak ditemukan." };
    }
    if (shift.archivedAt) {
      return {
        ok: false as const,
        error: "Shift yang sudah diarsipkan tidak dapat ditambah versi baru.",
      };
    }

    const [latest] = await tx
      .select({ version: attendanceShiftVersions.version })
      .from(attendanceShiftVersions)
      .where(eq(attendanceShiftVersions.shiftId, shift.id))
      .orderBy(desc(attendanceShiftVersions.version))
      .limit(1);

    const nextVersion = (latest?.version ?? 0) + 1;
    const versionId = `shiftv_${nanoid(20)}`;

    await tx.insert(attendanceShiftVersions).values({
      id: versionId,
      shiftId: shift.id,
      version: nextVersion,
      startTime: parsed.data.startTime,
      endTime: parsed.data.endTime,
      endDayOffset: parsed.data.endDayOffset,
      lateToleranceMinutes: parsed.data.lateToleranceMinutes,
      createdBy: session.user.id,
      createdAt: now,
    });

    await tx
      .update(attendanceShifts)
      .set({ updatedAt: now })
      .where(eq(attendanceShifts.id, shift.id));

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_SHIFT_VERSION_CREATED",
        entitasType: "attendance_shift_version",
        entitasId: versionId,
        detail: {
          shiftId: shift.id,
          version: nextVersion,
          startTime: parsed.data.startTime,
          endTime: parsed.data.endTime,
          endDayOffset: parsed.data.endDayOffset,
          lateToleranceMinutes: parsed.data.lateToleranceMinutes,
        },
      },
      tx,
    );

    return { ok: true as const, versionId, version: nextVersion };
  });

  if (txResult.ok) revalidateAttendancePaths();
  return txResult;
}

export async function archiveAttendanceShift(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = archiveAttendanceShiftSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: "ID shift tidak valid." };
  }

  const now = new Date();
  const txResult = await db.transaction(async (tx) => {
    const [shift] = await tx
      .select()
      .from(attendanceShifts)
      .where(eq(attendanceShifts.id, parsed.data.shiftId))
      .for("update");

    if (!shift) {
      return { ok: false as const, error: "Master shift tidak ditemukan." };
    }
    if (shift.archivedAt) {
      return { ok: true as const };
    }

    await tx
      .update(attendanceShifts)
      .set({ archivedAt: now, updatedAt: now })
      .where(eq(attendanceShifts.id, shift.id));

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_SHIFT_ARCHIVED",
        entitasType: "attendance_shift",
        entitasId: shift.id,
        detail: { code: shift.code, name: shift.name },
      },
      tx,
    );

    return { ok: true as const };
  });

  if (txResult.ok) revalidateAttendancePaths();
  return txResult;
}

// ─── LOCATIONS ────────────────────────────────────────────────────────────────

export interface AttendanceLocationPoolItem {
  id: number;
  namaLokasi: string;
  lat: number;
  lng: number;
  radiusMeter: number;
  isActive: boolean;
  referencedByGroupCount: number;
}

export async function listAttendanceLocations(): Promise<
  AttendanceLocationPoolItem[]
> {
  await requireExplicitCapability("absensi:manage");

  const [locs, refs] = await Promise.all([
    db.select().from(absensiLocations).orderBy(asc(absensiLocations.id)),
    db
      .select({
        locationId: attendanceGroupLocations.locationId,
        count: sql<number>`count(*)::int`,
      })
      .from(attendanceGroupLocations)
      .groupBy(attendanceGroupLocations.locationId),
  ]);

  const refMap = new Map(refs.map((r) => [r.locationId, r.count]));
  return locs.map((loc) => ({
    id: loc.id,
    namaLokasi: loc.namaLokasi,
    lat: loc.lat,
    lng: loc.lng,
    radiusMeter: loc.radiusMeter,
    isActive: loc.isActive,
    referencedByGroupCount: refMap.get(loc.id) ?? 0,
  }));
}

export async function createAttendanceLocation(input: unknown) {
  const session = await requireGeofenceManagement("location_create");
  const parsed = createAttendanceLocationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data lokasi tidak valid.",
    };
  }

  const now = new Date();
  const created = await db.transaction(async (tx) => {
    const [loc] = await tx
      .insert(absensiLocations)
      .values({
        namaLokasi: parsed.data.namaLokasi,
        lat: parsed.data.lat,
        lng: parsed.data.lng,
        radiusMeter: parsed.data.radiusMeter,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!loc) throw new Error("Gagal menyimpan lokasi.");

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_LOCATION_CREATED",
        entitasType: "absensi_location",
        entitasId: String(loc.id),
        detail: { radiusMeter: parsed.data.radiusMeter, isActive: true },
      },
      tx,
    );

    return loc;
  }).catch(() => {
    throw new Error("Gagal menyimpan lokasi absensi.");
  });

  revalidateAttendancePaths();
  return { ok: true as const, location: created };
}

export async function updateAttendanceLocation(input: unknown) {
  const session = await requireGeofenceManagement("location_update");
  const parsed = updateAttendanceLocationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data lokasi tidak valid.",
    };
  }

  const now = new Date();
  const txResult = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(absensiLocations)
      .where(eq(absensiLocations.id, parsed.data.id))
      .for("update");

    if (!existing) {
      return { ok: false as const, error: "Lokasi absensi tidak ditemukan." };
    }

    await tx
      .update(absensiLocations)
      .set({
        namaLokasi: parsed.data.namaLokasi,
        lat: parsed.data.lat,
        lng: parsed.data.lng,
        radiusMeter: parsed.data.radiusMeter,
        isActive: parsed.data.isActive ?? existing.isActive,
        updatedAt: now,
      })
      .where(eq(absensiLocations.id, existing.id));

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_LOCATION_UPDATED",
        entitasType: "absensi_location",
        entitasId: String(existing.id),
        detail: {
          radiusMeter: parsed.data.radiusMeter,
          isActive: parsed.data.isActive ?? existing.isActive,
        },
      },
      tx,
    );

    return { ok: true as const };
  }).catch(() => {
    throw new Error("Gagal memperbarui lokasi absensi.");
  });

  if (txResult.ok) revalidateAttendancePaths();
  return txResult;
}

export async function archiveAttendanceLocation(input: unknown) {
  const session = await requireGeofenceManagement("location_archive");
  const parsed = archiveAttendanceLocationSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: "ID lokasi tidak valid." };
  }

  const now = new Date();
  const txResult = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(absensiLocations)
      .where(eq(absensiLocations.id, parsed.data.id))
      .for("update");

    if (!existing) {
      return { ok: false as const, error: "Lokasi absensi tidak ditemukan." };
    }

    // Arsipkan (`isActive = false`) agar referensi histori/snapshot tetap utuh
    await tx
      .update(absensiLocations)
      .set({ isActive: false, updatedAt: now })
      .where(eq(absensiLocations.id, existing.id));

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_LOCATION_ARCHIVED",
        entitasType: "absensi_location",
        entitasId: String(existing.id),
        detail: { isActive: false },
      },
      tx,
    );

    return { ok: true as const };
  });

  if (txResult.ok) revalidateAttendancePaths();
  return txResult;
}

// ─── GROUPS, VERSIONS & MEMBERSHIPS ───────────────────────────────────────────

export interface AttendanceGroupSummary {
  id: string;
  code: string;
  name: string;
  archivedAt: string | null;
  versions: Array<{
    id: string;
    effectiveFrom: string;
    state: "draft" | "published" | "superseded";
    scheduleType: AttendanceScheduleType;
    allowedModes: AttendanceMode[];
    requireWfoGps: boolean;
    respectNationalHoliday: boolean;
    respectCollectiveLeave: boolean;
    correctionApproverUserId: string | null;
    publishedAt: string | null;
    locations: Array<{
      locationId: number;
      label: string;
      lat: number;
      lng: number;
      radiusMeter: number;
    }>;
    fixedWeekdays: Array<{
      isoWeekday: number;
      shiftVersionId: string | null;
    }>;
  }>;
  memberships: Array<{
    id: string;
    userId: string;
    userName: string;
    effectiveFrom: string;
    effectiveTo: string | null;
  }>;
}

export async function listAttendanceGroups(): Promise<AttendanceGroupSummary[]> {
  await requireExplicitCapability("absensi:manage");

  const [groups, versions, memberships, locations, fixedWeekdays] =
    await Promise.all([
      db.select().from(attendanceGroups).orderBy(asc(attendanceGroups.code)),
      db
        .select()
        .from(attendanceGroupVersions)
        .orderBy(
          desc(attendanceGroupVersions.effectiveFrom),
          desc(attendanceGroupVersions.createdAt),
        ),
      db
        .select({
          id: attendanceGroupMemberships.id,
          groupId: attendanceGroupMemberships.groupId,
          userId: attendanceGroupMemberships.userId,
          userName: users.namaLengkap,
          effectiveFrom: attendanceGroupMemberships.effectiveFrom,
          effectiveTo: attendanceGroupMemberships.effectiveTo,
        })
        .from(attendanceGroupMemberships)
        .innerJoin(users, eq(users.id, attendanceGroupMemberships.userId))
        .orderBy(desc(attendanceGroupMemberships.effectiveFrom)),
      db.select().from(attendanceGroupLocations),
      db
        .select()
        .from(attendanceFixedWeekdays)
        .orderBy(asc(attendanceFixedWeekdays.isoWeekday)),
    ]);

  const locsByVersion = new Map<string, typeof locations>();
  for (const l of locations) {
    const list = locsByVersion.get(l.groupVersionId) ?? [];
    list.push(l);
    locsByVersion.set(l.groupVersionId, list);
  }

  const fixedByVersion = new Map<string, typeof fixedWeekdays>();
  for (const f of fixedWeekdays) {
    const list = fixedByVersion.get(f.groupVersionId) ?? [];
    list.push(f);
    fixedByVersion.set(f.groupVersionId, list);
  }

  const versionsByGroup = new Map<string, AttendanceGroupSummary["versions"]>();
  for (const v of versions) {
    const list = versionsByGroup.get(v.groupId) ?? [];
    list.push({
      id: v.id,
      effectiveFrom: v.effectiveFrom,
      state: v.state as "draft" | "published" | "superseded",
      scheduleType: v.scheduleType as AttendanceScheduleType,
      allowedModes: (v.allowedModes ?? ["wfo"]) as AttendanceMode[],
      requireWfoGps: v.requireWfoGps,
      respectNationalHoliday: v.respectNationalHoliday,
      respectCollectiveLeave: v.respectCollectiveLeave,
      correctionApproverUserId: v.correctionApproverUserId,
      publishedAt: v.publishedAt ? v.publishedAt.toISOString() : null,
      locations: (locsByVersion.get(v.id) ?? []).map((l) => ({
        locationId: l.locationId,
        label: l.label,
        lat: l.lat,
        lng: l.lng,
        radiusMeter: l.radiusMeter,
      })),
      fixedWeekdays: (fixedByVersion.get(v.id) ?? []).map((f) => ({
        isoWeekday: f.isoWeekday,
        shiftVersionId: f.shiftVersionId,
      })),
    });
    versionsByGroup.set(v.groupId, list);
  }

  const membershipsByGroup = new Map<
    string,
    AttendanceGroupSummary["memberships"]
  >();
  for (const m of memberships) {
    const list = membershipsByGroup.get(m.groupId) ?? [];
    list.push({
      id: m.id,
      userId: m.userId,
      userName: m.userName,
      effectiveFrom: m.effectiveFrom,
      effectiveTo: m.effectiveTo,
    });
    membershipsByGroup.set(m.groupId, list);
  }

  return groups.map((g) => ({
    id: g.id,
    code: g.code,
    name: g.name,
    archivedAt: g.archivedAt ? g.archivedAt.toISOString() : null,
    versions: versionsByGroup.get(g.id) ?? [],
    memberships: membershipsByGroup.get(g.id) ?? [],
  }));
}

export async function createAttendanceGroup(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = createAttendanceGroupSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data grup tidak valid.",
    };
  }

  const normalizedCode = parsed.data.code.toUpperCase();
  const now = new Date();

  const txResult = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: attendanceGroups.id })
      .from(attendanceGroups)
      .where(eq(attendanceGroups.code, normalizedCode))
      .limit(1);

    if (existing) {
      return {
        ok: false as const,
        error: `Kode grup ${normalizedCode} sudah digunakan.`,
      };
    }

    const groupId = `grp_${nanoid(20)}`;
    await tx.insert(attendanceGroups).values({
      id: groupId,
      code: normalizedCode,
      name: parsed.data.name,
      archivedAt: null,
      createdBy: session.user.id,
      createdAt: now,
      updatedAt: now,
    });

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_GROUP_CREATED",
        entitasType: "attendance_group",
        entitasId: groupId,
        detail: { code: normalizedCode, name: parsed.data.name },
      },
      tx,
    );

    return { ok: true as const, groupId };
  });

  if (txResult.ok) revalidateAttendancePaths();
  return txResult;
}

const TRIAL_DRAFT_ID_PREFIX = "grpvt_";

export async function saveAttendanceGroupVersionDraft(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = saveAttendanceGroupVersionDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data versi grup tidak valid.",
    };
  }

  const data = parsed.data;
  const now = new Date();

  const txResult = await db.transaction(async (tx) => {
    const [group] = await tx
      .select()
      .from(attendanceGroups)
      .where(eq(attendanceGroups.id, data.groupId))
      .for("update");

    if (!group) {
      return { ok: false as const, error: "Grup absensi tidak ditemukan." };
    }
    if (group.archivedAt) {
      return {
        ok: false as const,
        error: "Grup yang diarsipkan tidak dapat diubah.",
      };
    }

    // Validasi approver, lokasi, dan shift versions secara paralel
    const uniqueLocIds = Array.from(new Set(data.locationIds));
    const fixedDays = data.scheduleType === "fixed" ? (data.fixedWeekdays ?? []) : [];
    const shiftVersionIds = Array.from(
      new Set(
        fixedDays
          .map((d) => d.shiftVersionId)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const [approverCheck, selectedLocations, shiftVersionRows] = await Promise.all([
      validateCorrectionApproverSelection(tx, data.correctionApproverUserId),
      uniqueLocIds.length > 0
        ? tx
            .select()
            .from(absensiLocations)
            .where(inArray(absensiLocations.id, uniqueLocIds))
        : Promise.resolve([]),
      shiftVersionIds.length > 0
        ? tx
            .select({
              id: attendanceShiftVersions.id,
              startTime: attendanceShiftVersions.startTime,
              endTime: attendanceShiftVersions.endTime,
              endDayOffset: attendanceShiftVersions.endDayOffset,
              shiftName: attendanceShifts.name,
              archivedAt: attendanceShifts.archivedAt,
            })
            .from(attendanceShiftVersions)
            .innerJoin(
              attendanceShifts,
              eq(attendanceShifts.id, attendanceShiftVersions.shiftId),
            )
            .where(inArray(attendanceShiftVersions.id, shiftVersionIds))
        : Promise.resolve([]),
    ]);

    if (!approverCheck.ok) {
      return { ok: false as const, error: approverCheck.error };
    }
    if (selectedLocations.length !== uniqueLocIds.length) {
      return {
        ok: false as const,
        error: "Sebagian lokasi yang dipilih tidak ditemukan.",
      };
    }
    const archivedLoc = selectedLocations.find((l) => !l.isActive);
    if (archivedLoc) {
      return {
        ok: false as const,
        error: `Lokasi "${archivedLoc.namaLokasi}" sudah diarsipkan dan tidak dapat dipilih untuk versi baru.`,
      };
    }

    if (shiftVersionRows.length !== shiftVersionIds.length) {
      return {
        ok: false as const,
        error: "Sebagian versi shift yang dipilih tidak ditemukan.",
      };
    }
    const archivedShift = shiftVersionRows.find((s) => s.archivedAt !== null);
    if (archivedShift) {
      return {
        ok: false as const,
        error: `Shift "${archivedShift.shiftName}" sudah diarsipkan dan tidak dapat dipilih.`,
      };
    }

    if (data.scheduleType === "fixed") {
      const svMap = new Map(shiftVersionRows.map((s) => [s.id, s]));
      const dayShiftMap = new Map<
        number,
        {
          startTime: string;
          endTime: string;
          endDayOffset: 0 | 1;
          shiftName: string;
        }
      >();
      for (const d of fixedDays) {
        if (!d.shiftVersionId) continue;
        const sv = svMap.get(d.shiftVersionId)!;
        dayShiftMap.set(d.isoWeekday, {
          startTime: normalizeTimeToHHmm(sv.startTime),
          endTime: normalizeTimeToHHmm(sv.endTime),
          endDayOffset: (sv.endDayOffset === 1 ? 1 : 0) as 0 | 1,
          shiftName: sv.shiftName,
        });
      }
      const overlapCheck = validateFixedWeekdaysNoOverlap(dayShiftMap);
      if (!overlapCheck.ok) return overlapCheck;
    }

    let versionId = data.versionId;
    if (versionId) {
      const [existingVer] = await tx
        .select()
        .from(attendanceGroupVersions)
        .where(eq(attendanceGroupVersions.id, versionId))
        .for("update");
      if (!existingVer || existingVer.groupId !== group.id) {
        return { ok: false as const, error: "Versi grup tidak ditemukan." };
      }
      if (existingVer.state !== "draft" || existingVer.publishedAt !== null) {
        return {
          ok: false as const,
          error:
            "Versi grup yang sudah diterbitkan bersifat immutable. Buat versi draft baru untuk perubahan mendatang.",
        };
      }

      await Promise.all([
        tx
          .update(attendanceGroupVersions)
          .set({
            effectiveFrom: data.effectiveFrom,
            scheduleType: data.scheduleType,
            allowedModes: data.allowedModes,
            requireWfoGps: data.requireWfoGps,
            respectNationalHoliday: data.respectNationalHoliday,
            respectCollectiveLeave: data.respectCollectiveLeave,
            correctionApproverUserId: data.correctionApproverUserId ?? null,
            updatedAt: now,
          })
          .where(eq(attendanceGroupVersions.id, versionId)),
        tx
          .delete(attendanceGroupLocations)
          .where(eq(attendanceGroupLocations.groupVersionId, versionId)),
        tx
          .delete(attendanceFixedWeekdays)
          .where(eq(attendanceFixedWeekdays.groupVersionId, versionId)),
      ]);
    } else {
      const prefix = data.trial ? TRIAL_DRAFT_ID_PREFIX : "grpv_";
      versionId = `${prefix}${nanoid(20)}`;
      await tx.insert(attendanceGroupVersions).values({
        id: versionId,
        groupId: group.id,
        effectiveFrom: data.effectiveFrom,
        state: "draft",
        scheduleType: data.scheduleType,
        allowedModes: data.allowedModes,
        requireWfoGps: data.requireWfoGps,
        respectNationalHoliday: data.respectNationalHoliday,
        respectCollectiveLeave: data.respectCollectiveLeave,
        correctionApproverUserId: data.correctionApproverUserId ?? null,
        publishedAt: null,
        createdBy: session.user.id,
        createdAt: now,
        updatedAt: now,
      });
    }

    await Promise.all([
      selectedLocations.length > 0
        ? tx.insert(attendanceGroupLocations).values(
            selectedLocations.map((loc) => ({
              groupVersionId: versionId!,
              locationId: loc.id,
              label: loc.namaLokasi,
              lat: loc.lat,
              lng: loc.lng,
              radiusMeter: loc.radiusMeter,
            })),
          )
        : Promise.resolve(),
      data.scheduleType === "fixed" && fixedDays.length > 0
        ? tx.insert(attendanceFixedWeekdays).values(
            fixedDays.map((d) => ({
              groupVersionId: versionId!,
              isoWeekday: d.isoWeekday,
              shiftVersionId: d.shiftVersionId,
            })),
          )
        : Promise.resolve(),
      writeAuditLog(
        {
          userId: session.user.id,
          aksi: "ATTENDANCE_GROUP_VERSION_DRAFT_SAVED",
          entitasType: "attendance_group_version",
          entitasId: versionId,
          detail: {
            groupId: group.id,
            effectiveFrom: data.effectiveFrom,
            scheduleType: data.scheduleType,
          },
        },
        tx,
      ),
    ]);

    return { ok: true as const, versionId };
  });

  if (txResult.ok && !data.trial) revalidateAttendancePaths();
  return txResult;
}

/**
 * Buang draf percobaan yang batal diterbitkan. Hanya draf percobaan milik
 * pemanggil yang belum pernah terbit; lokasi dan hari tetapnya ikut terhapus
 * lewat cascade. Lock grup menyerialkan penghapusan dengan penerbitan.
 */
export async function discardAttendanceGroupVersionDraft(versionId: string) {
  const session = await requireExplicitCapability("absensi:manage");

  const notFound = { ok: false as const, error: "Draf tidak ditemukan." };
  if (!versionId.startsWith(TRIAL_DRAFT_ID_PREFIX)) return notFound;

  const result = await db.transaction(async (tx) => {
    const [draft] = await tx
      .select({ groupId: attendanceGroupVersions.groupId })
      .from(attendanceGroupVersions)
      .where(eq(attendanceGroupVersions.id, versionId));
    if (!draft) return notFound;
    await lockAttendanceGroupRows(tx, [draft.groupId]);

    const [removed] = await tx
      .delete(attendanceGroupVersions)
      .where(
        and(
          eq(attendanceGroupVersions.id, versionId),
          eq(attendanceGroupVersions.state, "draft"),
          isNull(attendanceGroupVersions.publishedAt),
          eq(attendanceGroupVersions.createdBy, session.user.id),
        ),
      )
      .returning({ groupId: attendanceGroupVersions.groupId });

    if (!removed) return notFound;

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_GROUP_VERSION_DRAFT_DISCARDED",
        entitasType: "attendance_group_version",
        entitasId: versionId,
        detail: { groupId: removed.groupId },
      },
      tx,
    );
    return { ok: true as const };
  });

  if (result.ok && !versionId.startsWith(TRIAL_DRAFT_ID_PREFIX)) {
    revalidateAttendancePaths();
  }
  return result;
}

type AttendanceGroupChangeInput = z.infer<typeof attendanceGroupChangeSchema>;

async function buildAttendanceGroupChangePlan(
  executor: Parameters<typeof buildGroupVersionPublishPlan>[0],
  input: AttendanceGroupChangeInput,
  now: Date,
) {
  return buildGroupVersionPublishPlan(executor, {
    versionId: input.versionId,
    reason: input.reason,
    now,
  });
}

async function commitAttendanceGroupChangeWithToken(params: {
  actorUserId: string;
  input: AttendanceGroupChangeInput;
  token: string;
  now: Date;
}) {
  const { actorUserId, input, token, now } = params;
  try {
    return await withAttendanceRetry(
      () =>
        db.transaction(async (tx) => {
          const built = await buildAttendanceGroupChangePlan(tx, input, now);
          if (!built.ok) {
            return {
              ok: false as const,
              code: built.code as
                | "INVALID_INPUT"
                | "NOT_FOUND"
                | "SCHEDULE_CONFLICT",
              error: built.error,
            };
          }
          return commitScheduleChangeInTx({
            tx,
            actorUserId,
            plan: built.plan,
            rebuildPlan: () => buildAttendanceGroupChangePlan(tx, input, now),
            token,
            confirmed: input.confirmed,
            now,
          });
        }),
      3,
    );
  } catch (error) {
    if (error instanceof ScheduleChangeStaleError) {
      return {
        ok: false as const,
        code: "PREVIEW_STALE" as const,
        error: error.message,
      };
    }
    if (isRetryableAttendanceConflict(error)) {
      console.error(
        "[attendance] group change retryable conflict",
        extractPgErrorCode(error) ?? "unknown",
      );
      return {
        ok: false as const,
        code: "RETRYABLE_CONFLICT" as const,
        error: "Konflik konkurensi saat menyimpan. Ulangi preview dan commit.",
      };
    }
    console.error(
      "[attendance] group change failed",
      extractPgErrorCode(error) ?? "unknown",
    );
    throw new Error("Gagal menyimpan perubahan jadwal absensi.");
  }
}

/**
 * Preview Smart Validation group-level: group version publish, group holiday,
 * membership assign/end dan roster publish. Read-only.
 */
export async function previewAttendanceGroupChange(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = attendanceGroupChangeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false as const,
      ok: false as const,
      code: "INVALID_INPUT" as const,
      error: parsed.error.issues[0]?.message ?? "Intent perubahan grup tidak valid.",
    };
  }
  const now = new Date();
  const built = await buildAttendanceGroupChangePlan(db, parsed.data, now);
  if (!built.ok) {
    return {
      success: false as const,
      ok: false as const,
      code: built.code,
      error: built.error,
    };
  }
  const preview = await previewScheduleChange({
    actorUserId: session.user.id,
    plan: built.plan,
    now,
  });
  if (!preview.ok) {
    return {
      success: false as const,
      ok: false as const,
      code: preview.code,
      error: preview.error,
    };
  }
  return { success: true as const, ok: true as const, data: preview.data };
}

/**
 * Commit Smart Validation group-level dengan token preview.
 */
export async function commitAttendanceGroupChange(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = attendanceGroupChangeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false as const,
      ok: false as const,
      code: "INVALID_INPUT" as const,
      error: parsed.error.issues[0]?.message ?? "Intent perubahan grup tidak valid.",
    };
  }
  if (!parsed.data.previewToken) {
    return {
      success: false as const,
      ok: false as const,
      code: "INVALID_INPUT" as const,
      error: "Token preview wajib ada. Jalankan preview terlebih dahulu.",
    };
  }
  const now = new Date();
  const result = await commitAttendanceGroupChangeWithToken({
    actorUserId: session.user.id,
    input: parsed.data,
    token: parsed.data.previewToken,
    now,
  });
  if (!result.ok) {
    return {
      success: false as const,
      ok: false as const,
      code: result.code,
      error: result.error,
    };
  }
  revalidateAttendancePaths();
  return { success: true as const, ok: true as const, data: result.data };
}

/**
 * Jalur backward-compatible: bila token tidak diberikan, hitung preview lebih
 * dulu lalu commit jika tidak memerlukan konfirmasi. Jika konfirmasi diperlukan,
 * kembalikan CONFIRMATION_REQUIRED beserta token preview agar client dapat
 * meminta alasan eksplisit.
 */
async function runGroupChangeAutoCommit(params: {
  actorUserId: string;
  input: AttendanceGroupChangeInput;
}) {
  const now = new Date();
  let result:
    | Awaited<ReturnType<typeof commitScheduleChangeInTx>>
    | {
        ok: false;
        code: "INVALID_INPUT" | "NOT_FOUND" | "SCHEDULE_CONFLICT" | "PREVIEW_STALE" | "CONFIRMATION_REQUIRED";
        error: string;
        preview?: unknown;
      };
  try {
    result = await withAttendanceRetry(
      () =>
        db.transaction(async (tx) => {
          const built = await buildAttendanceGroupChangePlan(tx, params.input, now);
          if (!built.ok) {
            return {
              ok: false as const,
              code: built.code as
                | "INVALID_INPUT"
                | "NOT_FOUND"
                | "SCHEDULE_CONFLICT",
              error: built.error,
            };
          }
          const preview = await previewScheduleChange({
            actorUserId: params.actorUserId,
            plan: built.plan,
            executor: tx,
            now,
          });
          if (!preview.ok) {
            return {
              ok: false as const,
              code: preview.code,
              error: preview.error,
            };
          }
          if (preview.data.requiresConfirmation) {
            return {
              ok: false as const,
              code: "CONFIRMATION_REQUIRED" as const,
              error:
                "Perubahan jam pulang <= jam masuk aktual (atau menjadi off). Konfirmasi eksplisit dan alasan diperlukan.",
              preview: preview.data,
            };
          }
          return commitScheduleChangeInTx({
            tx,
            actorUserId: params.actorUserId,
            plan: built.plan,
            rebuildPlan: () => buildAttendanceGroupChangePlan(tx, params.input, now),
            token: preview.data.token,
            now,
          });
        }),
      3,
    );
  } catch (error) {
    if (error instanceof ScheduleChangeStaleError) {
      return {
        success: false as const,
        ok: false as const,
        code: "PREVIEW_STALE" as const,
        error: error.message,
      };
    }
    if (isRetryableAttendanceConflict(error)) {
      console.error(
        "[attendance] group change retryable conflict",
        extractPgErrorCode(error) ?? "unknown",
      );
      return {
        success: false as const,
        ok: false as const,
        code: "RETRYABLE_CONFLICT" as const,
        error: "Konflik konkurensi saat menyimpan. Ulangi preview dan commit.",
      };
    }
    console.error(
      "[attendance] group change failed",
      extractPgErrorCode(error) ?? "unknown",
    );
    throw new Error("Gagal menyimpan perubahan jadwal absensi.");
  }
  if (!result.ok) {
    return {
      success: false as const,
      ok: false as const,
      code: result.code,
      error: result.error,
      ...(("preview" in result && result.preview) ? { preview: result.preview } : {}),
    };
  }
  revalidateAttendancePaths();
  return { success: true as const, ok: true as const, data: result.data };
}

export async function publishAttendanceGroupVersion(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = publishAttendanceGroupVersionSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, ok: false as const, code: "INVALID_INPUT" as const, error: "ID versi grup tidak valid." };
  }
  const intent = {
    kind: "group_version_publish" as const,
    versionId: parsed.data.versionId,
    reason: parsed.data.reason ?? GROUP_CHANGE_REASON_DEFAULT,
    previewToken: parsed.data.previewToken,
    confirmed: parsed.data.confirmed,
  };
  if (parsed.data.previewToken && parsed.data.reason) {
    return commitAttendanceGroupChange({
      ...intent,
      reason: parsed.data.reason,
      previewToken: parsed.data.previewToken,
    });
  }
  if (parsed.data.confirmed || parsed.data.previewToken) {
    return {
      success: false as const,
      ok: false as const,
      code: "CONFIRMATION_REQUIRED" as const,
      error: "Konfirmasi memerlukan token preview dan alasan perubahan.",
    };
  }
  return runGroupChangeAutoCommit({ actorUserId: session.user.id, input: intent });
}
async function assignMembershipsBatch(params: {
  actorUserId: string;
  userIds: readonly string[];
  groupId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}) {
  const { actorUserId, groupId, effectiveFrom, effectiveTo } = params;
  const sortedUserIds = Array.from(new Set(params.userIds)).sort();
  if (sortedUserIds.length === 0) {
    return { ok: false as const, error: "Pilih minimal satu pegawai." };
  }

  const now = new Date();
  const futureCheck = validateFutureEffectiveDate(effectiveFrom, now);
  if (!futureCheck.ok) return futureCheck;

  const txResult = await db.transaction(async (tx) => {
    const sourceGroups = await tx
      .select({ groupId: attendanceGroupMemberships.groupId })
      .from(attendanceGroupMemberships)
      .where(inArray(attendanceGroupMemberships.userId, sortedUserIds));
    const lockedGroupIds = new Set([
      groupId,
      ...sourceGroups.map((row) => row.groupId),
    ]);
    await lockAttendanceGroupRows(tx, [...lockedGroupIds]);

    // Lock baris `users` dalam urutan ascending sebelum cek overlap & mutasi
    const targetUsers = await tx
      .select({
        id: users.id,
        isActive: users.isActive,
        accountKind: users.accountKind,
        namaLengkap: users.namaLengkap,
      })
      .from(users)
      .where(inArray(users.id, sortedUserIds))
      .orderBy(asc(users.id))
      .for("update");

    const userById = new Map(targetUsers.map((u) => [u.id, u]));
    for (const uid of sortedUserIds) {
      const targetUser = userById.get(uid);
      if (!targetUser || !isActiveEmployeeAccount(targetUser)) {
        return {
          ok: false as const,
          error: targetUser
            ? `Pegawai ${targetUser.namaLengkap} bukan pegawai aktif.`
            : "Pegawai tidak ditemukan atau berstatus nonaktif.",
        };
      }
    }

    const [group] = await tx
      .select({ id: attendanceGroups.id, archivedAt: attendanceGroups.archivedAt })
      .from(attendanceGroups)
      .where(eq(attendanceGroups.id, groupId))
      .limit(1);

    if (!group || group.archivedAt) {
      return {
        ok: false as const,
        error: "Grup absensi tidak ditemukan atau sudah diarsipkan.",
      };
    }

    // Serialisasi terhadap pembentukan snapshot pada tanggal efektif (urut ascending)
    for (const uid of sortedUserIds) {
      await acquireAttendanceDayLock(tx, uid, effectiveFrom);
    }

    const [lockedSnaps, existingMemberships] = await Promise.all([
      tx
        .select({
          userId: attendanceDaySnapshots.userId,
          workDate: attendanceDaySnapshots.workDate,
        })
        .from(attendanceDaySnapshots)
        .where(
          and(
            inArray(attendanceDaySnapshots.userId, sortedUserIds),
            gte(attendanceDaySnapshots.workDate, effectiveFrom),
          ),
        ),
      tx
        .select()
        .from(attendanceGroupMemberships)
        .where(inArray(attendanceGroupMemberships.userId, sortedUserIds))
        .orderBy(asc(attendanceGroupMemberships.effectiveFrom)),
    ]);

    if (lockedSnaps.length > 0) {
      const snap = lockedSnaps[0]!;
      const name = userById.get(snap.userId)?.namaLengkap ?? snap.userId;
      return {
        ok: false as const,
        error: `Tanggal ${snap.workDate} sudah terkunci snapshot untuk ${name}.`,
      };
    }

    if (existingMemberships.some((row) => !lockedGroupIds.has(row.groupId))) {
      return {
        ok: false as const,
        error: "Keanggotaan berubah saat diproses. Muat ulang dan coba lagi.",
      };
    }

    const membershipsByUser = new Map<string, typeof existingMemberships>();
    for (const m of existingMemberships) {
      const list = membershipsByUser.get(m.userId) ?? [];
      list.push(m);
      membershipsByUser.set(m.userId, list);
    }

    // Periksa cutoff pembekuan terhadap jadwal SEBELUM & SESUDAH perubahan
    const shiftStartChecks = await Promise.all(
      sortedUserIds.flatMap((uid) => {
        const userMemberships = membershipsByUser.get(uid) ?? [];
        const previousGroupOnDate = userMemberships.find(
          (m) =>
            m.effectiveFrom <= effectiveFrom &&
            (m.effectiveTo === null || m.effectiveTo > effectiveFrom),
        );
        return [
          previousGroupOnDate
            ? getGroupShiftStartTimesForDateInTx(tx, {
                groupId: previousGroupOnDate.groupId,
                workDate: effectiveFrom,
                userId: uid,
              })
            : Promise.resolve([] as string[]),
          getGroupShiftStartTimesForDateInTx(tx, {
            groupId,
            workDate: effectiveFrom,
            userId: uid,
          }),
        ];
      }),
    );

    const postLockNow = new Date();
    const allStartTimes = shiftStartChecks.flat();
    const windowCheck = validateShiftWindowNotOpen(
      effectiveFrom,
      postLockNow,
      allStartTimes,
    );
    if (!windowCheck.ok) return windowCheck;

    const toCloseIds: string[] = [];
    const newRows: Array<{
      id: string;
      userId: string;
      groupId: string;
      effectiveFrom: string;
      effectiveTo: string | null;
      createdBy: string;
      createdAt: Date;
      updatedAt: Date;
      closedPreviousIds: string[];
    }> = [];

    for (const uid of sortedUserIds) {
      const userMemberships = membershipsByUser.get(uid) ?? [];
      const userCloseIds: string[] = [];
      const remainingMemberships = userMemberships.filter((m) => {
        if (m.effectiveTo === null && m.effectiveFrom < effectiveFrom) {
          userCloseIds.push(m.id);
          toCloseIds.push(m.id);
          return false;
        }
        return true;
      });

      const overlapping = findOverlappingMembership(remainingMemberships, {
        effectiveFrom,
        effectiveTo,
      });
      if (overlapping) {
        const name = userById.get(uid)?.namaLengkap ?? uid;
        return {
          ok: false as const,
          error: `Rentang keanggotaan ${name} [${effectiveFrom}, ${effectiveTo ?? "∞"}) bertumpuk dengan keanggotaan existing [${overlapping.effectiveFrom}, ${overlapping.effectiveTo ?? "∞"}).`,
        };
      }

      newRows.push({
        id: `mem_${nanoid(20)}`,
        userId: uid,
        groupId,
        effectiveFrom,
        effectiveTo,
        createdBy: actorUserId,
        createdAt: postLockNow,
        updatedAt: postLockNow,
        closedPreviousIds: userCloseIds,
      });
    }

    if (toCloseIds.length > 0) {
      await tx
        .update(attendanceGroupMemberships)
        .set({ effectiveTo: effectiveFrom, updatedAt: postLockNow })
        .where(inArray(attendanceGroupMemberships.id, toCloseIds));
    }

    await tx.insert(attendanceGroupMemberships).values(
      newRows.map(({ closedPreviousIds: _, ...row }) => row),
    );

    const dirtyDates = horizonDatesFrom(effectiveFrom, postLockNow);
    await Promise.all([
      ...newRows.map((row) =>
        writeAuditLog(
          {
            userId: actorUserId,
            aksi: "ATTENDANCE_MEMBERSHIP_ASSIGNED",
            entitasType: "attendance_group_membership",
            entitasId: row.id,
            detail: {
              targetUserId: row.userId,
              groupId,
              effectiveFrom,
              effectiveTo,
              closedPreviousIds: row.closedPreviousIds,
            },
          },
          tx,
        ),
      ),
      ...sortedUserIds.map((uid) =>
        markAttendanceReminderScopeDirty(tx, {
          workDates: dirtyDates,
          userId: uid,
          reason: "membership_assigned",
          now: postLockNow,
        }),
      ),
    ]);

    return {
      ok: true as const,
      membershipId: newRows[0]!.id,
      membershipIds: newRows.map((r) => r.id),
      count: newRows.length,
    };
  });

  if (txResult.ok) revalidateAttendancePaths();
  return txResult;
}

export async function assignAttendanceGroupMembership(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = assignAttendanceGroupMembershipSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data keanggotaan tidak valid.",
    };
  }
  const result = await assignMembershipsBatch({
    actorUserId: session.user.id,
    userIds: [parsed.data.userId],
    groupId: parsed.data.groupId,
    effectiveFrom: parsed.data.effectiveFrom,
    effectiveTo: parsed.data.effectiveTo ?? null,
  });
  if (!result.ok) return result;
  return { ok: true as const, membershipId: result.membershipId };
}

export async function assignAttendanceGroupMemberships(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = assignAttendanceGroupMembershipsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data keanggotaan tidak valid.",
    };
  }
  const result = await assignMembershipsBatch({
    actorUserId: session.user.id,
    userIds: parsed.data.userIds,
    groupId: parsed.data.groupId,
    effectiveFrom: parsed.data.effectiveFrom,
    effectiveTo: parsed.data.effectiveTo ?? null,
  });
  if (!result.ok) return result;
  return {
    ok: true as const,
    membershipIds: result.membershipIds,
    count: result.count,
  };
}

export async function endAttendanceGroupMembership(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = endAttendanceGroupMembershipSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: "Data akhir keanggotaan tidak valid." };
  }

  const now = new Date();
  const futureCheck = validateFutureEffectiveDate(parsed.data.effectiveTo, now);
  if (!futureCheck.ok) return futureCheck;

  const { membershipId, effectiveTo } = parsed.data;

  const txResult = await db.transaction(async (tx) => {
    // 1. Cari userId dari membership terlebih dahulu (tanpa lock) agar urutan lock selalu `users` -> `dayLock`
    //    identik dengan `assignAttendanceGroupMembership` (bebas deadlock & bebas race end vs assign).
    const [lookup] = await tx
      .select({ userId: attendanceGroupMemberships.userId, groupId: attendanceGroupMemberships.groupId })
      .from(attendanceGroupMemberships)
      .where(eq(attendanceGroupMemberships.id, membershipId))
      .limit(1);

    if (!lookup) {
      return { ok: false as const, error: "Keanggotaan tidak ditemukan." };
    }

    await lockAttendanceGroupRows(tx, [lookup.groupId]);
    // 2. Lock row `users` untuk serialisasi seluruh mutasi keanggotaan milik user yang sama
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, lookup.userId))
      .for("update");

    const allMemberships = await tx
      .select()
      .from(attendanceGroupMemberships)
      .where(eq(attendanceGroupMemberships.userId, lookup.userId))
      .orderBy(asc(attendanceGroupMemberships.effectiveFrom));

    const membership = allMemberships.find((m) => m.id === membershipId);
    if (!membership) {
      return { ok: false as const, error: "Keanggotaan tidak ditemukan." };
    }
    if (effectiveTo <= membership.effectiveFrom) {
      return {
        ok: false as const,
        error: "Tanggal akhir harus setelah tanggal mulai efektif keanggotaan.",
      };
    }

    // F2-REV-02: `end` hanya boleh memendekkan rentang (tidak boleh memperpanjang rentang yang sudah ditutup)
    if (membership.effectiveTo !== null && effectiveTo > membership.effectiveTo) {
      return {
        ok: false as const,
        error:
          "Tanggal akhir keanggotaan yang sudah ditutup tidak dapat diperpanjang. Buat penugasan baru jika diperlukan.",
      };
    }

    // F2-REV-02: Pastikan rentang hasil `[membership.effectiveFrom, effectiveTo)` tidak bertumpuk dengan rentang lain
    const overlapping = findOverlappingMembership(
      allMemberships,
      {
        effectiveFrom: membership.effectiveFrom,
        effectiveTo,
      },
      membership.id,
    );
    if (overlapping) {
      return {
        ok: false as const,
        error: `Rentang keanggotaan [${membership.effectiveFrom}, ${effectiveTo}) bertumpuk dengan keanggotaan lain [${overlapping.effectiveFrom}, ${overlapping.effectiveTo ?? "∞"}).`,
      };
    }

    // F2-REV-03: Serialisasi terhadap pembentukan snapshot & cek cutoff jadwal terdampak pada `effectiveTo`
    await acquireAttendanceDayLock(tx, membership.userId, effectiveTo);

    const [lockedSnap] = await tx
      .select({ workDate: attendanceDaySnapshots.workDate })
      .from(attendanceDaySnapshots)
      .where(
        and(
          eq(attendanceDaySnapshots.userId, membership.userId),
          gte(attendanceDaySnapshots.workDate, effectiveTo),
        ),
      )
      .limit(1);

    if (lockedSnap) {
      return {
        ok: false as const,
        error: `Tanggal ${lockedSnap.workDate} sudah terkunci snapshot untuk pegawai ini.`,
      };
    }

    const beforeStarts = await getGroupShiftStartTimesForDateInTx(tx, {
      groupId: membership.groupId,
      workDate: effectiveTo,
      userId: membership.userId,
    });
    // F2-REV-08: Evaluasi ulang cutoff dengan waktu server terbaru SETELAH seluruh lock diperoleh
    const postLockNow = new Date();
    const windowCheck = validateShiftWindowNotOpen(
      effectiveTo,
      postLockNow,
      beforeStarts,
    );
    if (!windowCheck.ok) return windowCheck;

    await tx
      .update(attendanceGroupMemberships)
      .set({ effectiveTo, updatedAt: postLockNow })
      .where(eq(attendanceGroupMemberships.id, membership.id));

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_MEMBERSHIP_ENDED",
        entitasType: "attendance_group_membership",
        entitasId: membership.id,
        detail: {
          targetUserId: membership.userId,
          previousEffectiveTo: membership.effectiveTo,
          effectiveTo,
        },
      },
      tx,
    );

    // F4.1: pengakhiran keanggotaan mengubah eligibility sejak `effectiveTo`.
    await markAttendanceReminderScopeDirty(tx, {
      workDates: horizonDatesFrom(effectiveTo, postLockNow),
      userId: membership.userId,
      reason: "membership_ended",
      now: postLockNow,
    });

    return { ok: true as const };
  });

  if (txResult.ok) revalidateAttendancePaths();
  return txResult;
}

// ─── ROSTER ───────────────────────────────────────────────────────────────────

export interface AttendanceRosterItem {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  workDate: string;
  shiftVersionId: string | null;
  state: "draft" | "published";
  publishedAt: string | null;
}

export async function listAttendanceRoster(params: {
  groupId: string;
  fromDate: string;
  toDate: string;
}): Promise<AttendanceRosterItem[]> {
  await requireExplicitCapability("absensi:manage");

  const rows = await db
    .select({
      id: attendanceRosterDays.id,
      groupId: attendanceRosterDays.groupId,
      userId: attendanceRosterDays.userId,
      userName: users.namaLengkap,
      workDate: attendanceRosterDays.workDate,
      shiftVersionId: attendanceRosterDays.shiftVersionId,
      state: attendanceRosterDays.state,
      publishedAt: attendanceRosterDays.publishedAt,
    })
    .from(attendanceRosterDays)
    .innerJoin(users, eq(users.id, attendanceRosterDays.userId))
    .where(
      and(
        eq(attendanceRosterDays.groupId, params.groupId),
        gte(attendanceRosterDays.workDate, params.fromDate),
        lte(attendanceRosterDays.workDate, params.toDate),
      ),
    )
    .orderBy(asc(attendanceRosterDays.workDate), asc(users.namaLengkap));

  return rows.map((r) => ({
    ...r,
    state: r.state as "draft" | "published",
    publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
  }));
}

export async function saveAttendanceRosterDraft(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = saveAttendanceRosterDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data draft roster tidak valid.",
    };
  }

  const { groupId, entries } = parsed.data;

  const txResult = await db.transaction(async (tx) => {
    const [group] = await tx
      .select({ id: attendanceGroups.id, archivedAt: attendanceGroups.archivedAt })
      .from(attendanceGroups)
      .where(eq(attendanceGroups.id, groupId))
      .for("update");

    if (!group || group.archivedAt) {
      return { ok: false as const, error: "Grup absensi tidak ditemukan atau nonaktif." };
    }

    const svIds = Array.from(
      new Set(
        entries
          .map((e) => e.shiftVersionId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const svRows =
      svIds.length > 0
        ? await tx
            .select({
              id: attendanceShiftVersions.id,
              startTime: attendanceShiftVersions.startTime,
              archivedAt: attendanceShifts.archivedAt,
            })
            .from(attendanceShiftVersions)
            .innerJoin(
              attendanceShifts,
              eq(attendanceShifts.id, attendanceShiftVersions.shiftId),
            )
            .where(inArray(attendanceShiftVersions.id, svIds))
        : [];

    if (svRows.length !== svIds.length) {
      return { ok: false as const, error: "Sebagian versi shift tidak ditemukan." };
    }
    if (svRows.some((s) => s.archivedAt !== null)) {
      return {
        ok: false as const,
        error: "Shift yang diarsipkan tidak dapat dipilih di roster.",
      };
    }

    const svById = new Map(svRows.map((s) => [s.id, s]));
    // F2-REV-08 & F2-REV-10: Validasi cutoff SELURUH entri memakai waktu server terbaru
    // setelah lock grup diperoleh, SEBELUM melakukan write draft apa pun (all-or-nothing).
    const postLockNow = new Date();

    for (const entry of entries) {
      const startTime = entry.shiftVersionId
        ? normalizeTimeToHHmm(svById.get(entry.shiftVersionId)!.startTime)
        : null;
      const beforeStarts = await getGroupShiftStartTimesForDateInTx(tx, {
        groupId,
        workDate: entry.workDate,
        userId: entry.userId,
      });
      const dateCheck = validateShiftWindowNotOpen(entry.workDate, postLockNow, [
        startTime,
        ...beforeStarts,
      ]);
      if (!dateCheck.ok) {
        return {
          ok: false as const,
          error: `Tanggal ${entry.workDate}: ${dateCheck.error}`,
        };
      }
    }

    for (const entry of entries) {
      // Upsert satu draft per (groupId, userId, workDate)
      const [existingDraft] = await tx
        .select({ id: attendanceRosterDays.id })
        .from(attendanceRosterDays)
        .where(
          and(
            eq(attendanceRosterDays.groupId, groupId),
            eq(attendanceRosterDays.userId, entry.userId),
            eq(attendanceRosterDays.workDate, entry.workDate),
            eq(attendanceRosterDays.state, "draft"),
          ),
        )
        .limit(1);

      if (existingDraft) {
        await tx
          .update(attendanceRosterDays)
          .set({
            shiftVersionId: entry.shiftVersionId,
            updatedBy: session.user.id,
            updatedAt: postLockNow,
          })
          .where(eq(attendanceRosterDays.id, existingDraft.id));
      } else {
        await tx.insert(attendanceRosterDays).values({
          id: `rost_${nanoid(20)}`,
          groupId,
          userId: entry.userId,
          workDate: entry.workDate,
          shiftVersionId: entry.shiftVersionId,
          state: "draft",
          publishedAt: null,
          updatedBy: session.user.id,
          createdAt: postLockNow,
          updatedAt: postLockNow,
        });
      }
    }

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_ROSTER_DRAFT_SAVED",
        entitasType: "attendance_group",
        entitasId: groupId,
        detail: { entryCount: entries.length },
      },
      tx,
    );

    // F4.1: draft roster dapat mengubah jadwal efektif tanggal terkait.
    const rosterDirtyByUser = new Map<string, string[]>();
    for (const entry of entries) {
      const list = rosterDirtyByUser.get(entry.userId) ?? [];
      list.push(entry.workDate);
      rosterDirtyByUser.set(entry.userId, list);
    }
    for (const [dirtyUserId, workDates] of rosterDirtyByUser) {
      await markAttendanceReminderScopeDirty(tx, {
        workDates,
        userId: dirtyUserId,
        reason: "roster_draft_saved",
        now: postLockNow,
      });
    }

    return { ok: true as const, savedCount: entries.length };
  });

  if (txResult.ok) revalidateAttendancePaths();
  return txResult;
}

export interface RosterConflictItem {
  userId: string;
  workDate: string;
  reason: string;
}

export async function publishAttendanceRoster(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = publishAttendanceRosterSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Parameter publish roster tidak valid.",
      conflicts: [] as RosterConflictItem[],
    };
  }

  const { groupId, fromDate, toDate, userIds, dryRun } = parsed.data;
  if (toDate < fromDate) {
    return {
      ok: false as const,
      error: "Tanggal akhir harus sama atau setelah tanggal mulai.",
      conflicts: [] as RosterConflictItem[],
    };
  }

  const txResult = await db.transaction(async (tx) => {
    const [group] = await tx
      .select({ id: attendanceGroups.id, archivedAt: attendanceGroups.archivedAt })
      .from(attendanceGroups)
      .where(eq(attendanceGroups.id, groupId))
      .for("update");

    if (!group || group.archivedAt) {
      return {
        ok: false as const,
        error: "Grup tidak ditemukan atau sudah diarsipkan.",
        conflicts: [] as RosterConflictItem[],
      };
    }

    const draftConditions = [
      eq(attendanceRosterDays.groupId, groupId),
      eq(attendanceRosterDays.state, "draft"),
      gte(attendanceRosterDays.workDate, fromDate),
      lte(attendanceRosterDays.workDate, toDate),
    ];
    if (userIds && userIds.length > 0) {
      draftConditions.push(inArray(attendanceRosterDays.userId, userIds));
    }

    const drafts = await tx
      .select()
      .from(attendanceRosterDays)
      .where(and(...draftConditions))
      .orderBy(asc(attendanceRosterDays.userId), asc(attendanceRosterDays.workDate));

    if (drafts.length === 0) {
      return {
        ok: false as const,
        error: "Tidak ada draft roster pada rentang tanggal yang dipilih.",
        conflicts: [] as RosterConflictItem[],
      };
    }

    const targetUserIds = Array.from(new Set(drafts.map((d) => d.userId)));
    const neighborFrom = addDaysToIsoDate(fromDate, -1);
    const neighborTo = addDaysToIsoDate(toDate, 1);

    // F2-REV-03: Serialisasi terhadap pembentukan snapshot (clockIn/clockOut) sebelum membaca snapshots
    if (!dryRun) {
      const lockKeys = Array.from(
        new Set(drafts.map((d) => `${d.userId}\u0000${d.workDate}`)),
      ).sort();
      for (const key of lockKeys) {
        const [uid, wd] = key.split("\u0000") as [string, string];
        await acquireAttendanceDayLock(tx, uid, wd);
      }
    }

    const [memberships, existingPublished, existingSnapshots] = await Promise.all([
      tx
        .select()
        .from(attendanceGroupMemberships)
        .where(
          and(
            eq(attendanceGroupMemberships.groupId, groupId),
            inArray(attendanceGroupMemberships.userId, targetUserIds),
          ),
        ),
      tx
        .select()
        .from(attendanceRosterDays)
        .where(
          and(
            eq(attendanceRosterDays.groupId, groupId),
            eq(attendanceRosterDays.state, "published"),
            inArray(attendanceRosterDays.userId, targetUserIds),
            gte(attendanceRosterDays.workDate, neighborFrom),
            lte(attendanceRosterDays.workDate, neighborTo),
          ),
        ),
      tx
        .select({
          userId: attendanceDaySnapshots.userId,
          workDate: attendanceDaySnapshots.workDate,
        })
        .from(attendanceDaySnapshots)
        .where(
          and(
            inArray(attendanceDaySnapshots.userId, targetUserIds),
            gte(attendanceDaySnapshots.workDate, fromDate),
            lte(attendanceDaySnapshots.workDate, toDate),
          ),
        ),
    ]);

    const allShiftVersionIds = Array.from(
      new Set(
        [
          ...drafts.map((d) => d.shiftVersionId),
          ...existingPublished.map((p) => p.shiftVersionId),
        ].filter((id): id is string => Boolean(id)),
      ),
    );
    const svRows =
      allShiftVersionIds.length > 0
        ? await tx
            .select({
              id: attendanceShiftVersions.id,
              startTime: attendanceShiftVersions.startTime,
              endTime: attendanceShiftVersions.endTime,
              endDayOffset: attendanceShiftVersions.endDayOffset,
              shiftName: attendanceShifts.name,
            })
            .from(attendanceShiftVersions)
            .innerJoin(
              attendanceShifts,
              eq(attendanceShifts.id, attendanceShiftVersions.shiftId),
            )
            .where(inArray(attendanceShiftVersions.id, allShiftVersionIds))
        : [];
    const svMap = new Map(
      svRows.map((s) => [
        s.id,
        {
          startTime: normalizeTimeToHHmm(s.startTime),
          endTime: normalizeTimeToHHmm(s.endTime),
          endDayOffset: (s.endDayOffset === 1 ? 1 : 0) as 0 | 1,
          shiftName: s.shiftName,
        },
      ]),
    );

    const snapshotKeySet = new Set(
      existingSnapshots.map((s) => `${s.userId}:${s.workDate}`),
    );

    // Gabungkan published existing + draft calon publish untuk cek overlap hari bertetangga
    const effectiveAfterPublish = new Map<string, string | null>();
    for (const p of existingPublished) {
      effectiveAfterPublish.set(`${p.userId}:${p.workDate}`, p.shiftVersionId);
    }
    for (const d of drafts) {
      effectiveAfterPublish.set(`${d.userId}:${d.workDate}`, d.shiftVersionId);
    }

    const conflicts: RosterConflictItem[] = [];
    // F2-REV-08: Ambil waktu server terbaru SETELAH seluruh day lock diperoleh sebelum validasi cutoff & publish
    const postLockNow = new Date();

    for (const draft of drafts) {
      // 1. Cek membership aktif pada workDate
      const hasMembership = memberships.some(
        (m) =>
          m.userId === draft.userId &&
          m.effectiveFrom <= draft.workDate &&
          (m.effectiveTo === null || m.effectiveTo > draft.workDate),
      );
      if (!hasMembership) {
        conflicts.push({
          userId: draft.userId,
          workDate: draft.workDate,
          reason: "Pegawai tidak berstatus anggota aktif grup pada tanggal ini.",
        });
        continue;
      }

      // 2. Cek tanggal belum terkunci snapshot & belum mulai/beku
      if (snapshotKeySet.has(`${draft.userId}:${draft.workDate}`)) {
        conflicts.push({
          userId: draft.userId,
          workDate: draft.workDate,
          reason: "Tanggal sudah terkunci snapshot absensi.",
        });
        continue;
      }

      const sv = draft.shiftVersionId ? svMap.get(draft.shiftVersionId) : null;
      const existingPubForDay = existingPublished.find(
        (p) => p.userId === draft.userId && p.workDate === draft.workDate,
      );
      const prevSv = existingPubForDay?.shiftVersionId
        ? svMap.get(existingPubForDay.shiftVersionId)
        : null;
      const futureCheck = validateShiftWindowNotOpen(draft.workDate, postLockNow, [
        sv?.startTime ?? null,
        prevSv?.startTime ?? null,
      ]);
      if (!futureCheck.ok) {
        conflicts.push({
          userId: draft.userId,
          workDate: draft.workDate,
          reason: futureCheck.error,
        });
        continue;
      }

      // 3. Cek overlap dengan hari sebelum (`workDate - 1`) dan sesudah (`workDate + 1`)
      if (sv) {
        const curInstants = computeShiftInstants(draft.workDate, sv);
        const prevDate = addDaysToIsoDate(draft.workDate, -1);
        const nextDate = addDaysToIsoDate(draft.workDate, 1);

        const prevSvId = effectiveAfterPublish.get(`${draft.userId}:${prevDate}`);
        if (prevSvId && svMap.has(prevSvId)) {
          const prevInstants = computeShiftInstants(prevDate, svMap.get(prevSvId)!);
          if (doShiftIntervalsOverlap(prevInstants, curInstants)) {
            conflicts.push({
              userId: draft.userId,
              workDate: draft.workDate,
              reason: `Shift bertumpuk dengan shift tanggal sebelumnya (${prevDate}).`,
            });
          }
        }

        const nextSvId = effectiveAfterPublish.get(`${draft.userId}:${nextDate}`);
        if (nextSvId && svMap.has(nextSvId)) {
          const nextInstants = computeShiftInstants(nextDate, svMap.get(nextSvId)!);
          if (doShiftIntervalsOverlap(curInstants, nextInstants)) {
            conflicts.push({
              userId: draft.userId,
              workDate: draft.workDate,
              reason: `Shift bertumpuk dengan shift tanggal berikutnya (${nextDate}).`,
            });
          }
        }
      }
    }

    if (conflicts.length > 0) {
      return {
        ok: false as const,
        error: `Ditemukan ${conflicts.length} konflik roster. Perbaiki sebelum menerbitkan.`,
        conflicts,
      };
    }

    if (dryRun) {
      return {
        ok: true as const,
        publishedCount: drafts.length,
        conflicts: [] as RosterConflictItem[],
        dryRun: true as const,
      };
    }

    // Publish transaksional: hapus published lama pada key yang sama, ubah draft -> published
    for (const draft of drafts) {
      await tx
        .delete(attendanceRosterDays)
        .where(
          and(
            eq(attendanceRosterDays.groupId, groupId),
            eq(attendanceRosterDays.userId, draft.userId),
            eq(attendanceRosterDays.workDate, draft.workDate),
            eq(attendanceRosterDays.state, "published"),
          ),
        );

      await tx
        .update(attendanceRosterDays)
        .set({
          state: "published",
          publishedAt: postLockNow,
          updatedBy: session.user.id,
          updatedAt: postLockNow,
        })
        .where(eq(attendanceRosterDays.id, draft.id));
    }

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_ROSTER_PUBLISHED",
        entitasType: "attendance_group",
        entitasId: groupId,
        detail: {
          fromDate,
          toDate,
          publishedCount: drafts.length,
        },
      },
      tx,
    );

    // F4.1: roster terbit mengubah jadwal efektif tanggal terkait.
    const publishedDirtyByUser = new Map<string, string[]>();
    for (const draft of drafts) {
      const list = publishedDirtyByUser.get(draft.userId) ?? [];
      list.push(draft.workDate);
      publishedDirtyByUser.set(draft.userId, list);
    }
    for (const [dirtyUserId, workDates] of publishedDirtyByUser) {
      await markAttendanceReminderScopeDirty(tx, {
        workDates,
        userId: dirtyUserId,
        reason: "roster_published",
        now: postLockNow,
      });
    }

    return {
      ok: true as const,
      publishedCount: drafts.length,
      conflicts: [] as RosterConflictItem[],
      dryRun: false as const,
    };
  });

  if (txResult.ok && !txResult.dryRun) revalidateAttendancePaths();
  return txResult;
}

// ─── GROUP HOLIDAYS & SHARED HOLIDAY VIEW ─────────────────────────────────────

export async function listAttendanceHolidayOverview(groupId?: string) {
  await requireExplicitCapability("absensi:manage");

  const [natRows, cbRows, groupRows] = await Promise.all([
    db
      .select({
        id: nationalHolidays.id,
        date: nationalHolidays.date,
        name: nationalHolidays.name,
        year: nationalHolidays.year,
      })
      .from(nationalHolidays)
      .orderBy(desc(nationalHolidays.date)),
    db
      .select({
        id: cutiBersama.id,
        tanggal: cutiBersama.tanggal,
        keterangan: cutiBersama.keterangan,
        tahun: cutiBersama.tahun,
        memotongSaldo: cutiBersama.memotongSaldo,
      })
      .from(cutiBersama)
      .orderBy(desc(cutiBersama.tanggal)),
    groupId
      ? db
          .select()
          .from(attendanceGroupHolidays)
          .where(eq(attendanceGroupHolidays.groupId, groupId))
          .orderBy(desc(attendanceGroupHolidays.workDate))
      : db
          .select()
          .from(attendanceGroupHolidays)
          .orderBy(desc(attendanceGroupHolidays.workDate)),
  ]);

  return {
    nationalHolidays: natRows,
    cutiBersama: cbRows,
    groupHolidays: groupRows.map((h) => ({
      groupId: h.groupId,
      workDate: h.workDate,
      kind: h.kind as "off" | "working_override",
      label: h.label,
    })),
  };
}

export async function upsertAttendanceGroupHoliday(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = upsertAttendanceGroupHolidaySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data libur grup tidak valid.",
    };
  }

  const now = new Date();
  const futureCheck = validateFutureEffectiveDate(parsed.data.workDate, now);
  if (!futureCheck.ok) return futureCheck;

  const { groupId, workDate, kind, label } = parsed.data;

  const txResult = await db.transaction(async (tx) => {
    const [group] = await tx
      .select({ id: attendanceGroups.id })
      .from(attendanceGroups)
      .where(eq(attendanceGroups.id, groupId))
      .for("update");

    if (!group) {
      return { ok: false as const, error: "Grup absensi tidak ditemukan." };
    }

    // F2-REV-03: Lock day untuk seluruh anggota aktif pada `workDate` agar aman dari race snapshot
    const affectedMembers = await tx
      .select({ userId: attendanceGroupMemberships.userId })
      .from(attendanceGroupMemberships)
      .where(
        and(
          eq(attendanceGroupMemberships.groupId, groupId),
          lte(attendanceGroupMemberships.effectiveFrom, workDate),
          or(
            isNull(attendanceGroupMemberships.effectiveTo),
            sql`${attendanceGroupMemberships.effectiveTo} > ${workDate}`,
          ),
        ),
      );
    const affectedUserIds = Array.from(
      new Set(affectedMembers.map((m) => m.userId)),
    ).sort();
    for (const uid of affectedUserIds) {
      await acquireAttendanceDayLock(tx, uid, workDate);
    }

    if (affectedUserIds.length > 0) {
      const [existingSnap] = await tx
        .select({ workDate: attendanceDaySnapshots.workDate })
        .from(attendanceDaySnapshots)
        .where(
          and(
            inArray(attendanceDaySnapshots.userId, affectedUserIds),
            eq(attendanceDaySnapshots.workDate, workDate),
          ),
        )
        .limit(1);
      if (existingSnap) {
        return {
          ok: false as const,
          error: `Tanggal ${workDate} sudah terkunci snapshot untuk anggota grup ini.`,
        };
      }
    }

    // F2-REV-03 & F2-REV-08: Cek cutoff pembukaan window shift grup memakai waktu server SETELAH seluruh lock diperoleh
    const shiftStartTimes = await getGroupShiftStartTimesForDateInTx(tx, {
      groupId,
      workDate,
    });
    const postLockNow = new Date();
    const windowCheck = validateShiftWindowNotOpen(
      workDate,
      postLockNow,
      shiftStartTimes,
    );
    if (!windowCheck.ok) return windowCheck;

    await tx
      .insert(attendanceGroupHolidays)
      .values({
        groupId,
        workDate,
        kind,
        label,
        updatedBy: session.user.id,
        createdAt: postLockNow,
        updatedAt: postLockNow,
      })
      .onConflictDoUpdate({
        target: [
          attendanceGroupHolidays.groupId,
          attendanceGroupHolidays.workDate,
        ],
        set: {
          kind,
          label,
          updatedBy: session.user.id,
          updatedAt: postLockNow,
        },
      });

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_GROUP_HOLIDAY_UPSERTED",
        entitasType: "attendance_group",
        entitasId: groupId,
        detail: { workDate, kind, label },
      },
      tx,
    );

    // F4.1: libur/override grup mengubah eligibility seluruh anggota pada tanggal tersebut.
    await markAttendanceReminderScopeDirty(tx, {
      workDates: [workDate],
      reason: "group_holiday_upserted",
      now: postLockNow,
    });

    return { ok: true as const };
  });

  if (txResult.ok) revalidateAttendancePaths();
  return txResult;
}

export async function deleteAttendanceGroupHoliday(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = deleteAttendanceGroupHolidaySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: "Parameter hapus libur grup tidak valid." };
  }

  const now = new Date();
  const futureCheck = validateFutureEffectiveDate(parsed.data.workDate, now);
  if (!futureCheck.ok) return futureCheck;

  const { groupId, workDate } = parsed.data;
  const txResult = await db.transaction(async (tx) => {
    const [group] = await tx
      .select({ id: attendanceGroups.id })
      .from(attendanceGroups)
      .where(eq(attendanceGroups.id, groupId))
      .for("update");

    if (!group) {
      return { ok: false as const, error: "Grup absensi tidak ditemukan." };
    }

    const affectedMembers = await tx
      .select({ userId: attendanceGroupMemberships.userId })
      .from(attendanceGroupMemberships)
      .where(
        and(
          eq(attendanceGroupMemberships.groupId, groupId),
          lte(attendanceGroupMemberships.effectiveFrom, workDate),
          or(
            isNull(attendanceGroupMemberships.effectiveTo),
            sql`${attendanceGroupMemberships.effectiveTo} > ${workDate}`,
          ),
        ),
      );
    const affectedUserIds = Array.from(
      new Set(affectedMembers.map((m) => m.userId)),
    ).sort();
    for (const uid of affectedUserIds) {
      await acquireAttendanceDayLock(tx, uid, workDate);
    }

    if (affectedUserIds.length > 0) {
      const [existingSnap] = await tx
        .select({ workDate: attendanceDaySnapshots.workDate })
        .from(attendanceDaySnapshots)
        .where(
          and(
            inArray(attendanceDaySnapshots.userId, affectedUserIds),
            eq(attendanceDaySnapshots.workDate, workDate),
          ),
        )
        .limit(1);
      if (existingSnap) {
        return {
          ok: false as const,
          error: `Tanggal ${workDate} sudah terkunci snapshot untuk anggota grup ini.`,
        };
      }
    }

    const shiftStartTimes = await getGroupShiftStartTimesForDateInTx(tx, {
      groupId,
      workDate,
    });
    // F2-REV-08: Evaluasi ulang cutoff memakai waktu server terbaru SETELAH seluruh lock diperoleh
    const postLockNow = new Date();
    const windowCheck = validateShiftWindowNotOpen(
      workDate,
      postLockNow,
      shiftStartTimes,
    );
    if (!windowCheck.ok) return windowCheck;

    await tx
      .delete(attendanceGroupHolidays)
      .where(
        and(
          eq(attendanceGroupHolidays.groupId, groupId),
          eq(attendanceGroupHolidays.workDate, workDate),
        ),
      );

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_GROUP_HOLIDAY_DELETED",
        entitasType: "attendance_group",
        entitasId: groupId,
        detail: { workDate },
      },
      tx,
    );

    // F4.1: penghapusan libur/override mengubah eligibility pada tanggal tersebut.
    await markAttendanceReminderScopeDirty(tx, {
      workDates: [workDate],
      reason: "group_holiday_deleted",
      now: postLockNow,
    });

    return { ok: true as const };
  });

  if (txResult.ok) revalidateAttendancePaths();
  return txResult;
}

// ─── SCHEDULE OVERRIDE & SMART VALIDATION ────────────────────────────────────

/**
 * Preview Smart Validation (read-only) untuk override jadwal individu.
 * Mengembalikan dampak, affected set, dan token preview terikat actor/intent.
 */
export async function previewAttendanceScheduleOverride(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = previewAttendanceScheduleOverrideSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false as const,
      ok: false as const,
      code: "INVALID_INPUT" as const,
      error:
        parsed.error.issues[0]?.message ?? "Intent override jadwal tidak valid.",
    };
  }

  const result = await previewScheduleOverride({
    actorUserId: session.user.id,
    intent: parsed.data.intent,
  });
  if (!result.ok) {
    return {
      success: false as const,
      ok: false as const,
      code: result.code,
      error: result.error,
    };
  }
  return { success: true as const, ok: true as const, data: result.data };
}

/**
 * Commit Smart Validation. Reauthorize, lock, re-read, recompute fingerprint,
 * tolak preview stale, minta konfirmasi bila perlu, lalu simpan + audit atomik.
 */
export async function commitAttendanceScheduleOverride(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = commitAttendanceScheduleOverrideSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      code: "INVALID_INPUT" as const,
      error:
        parsed.error.issues[0]?.message ?? "Permintaan commit override tidak valid.",
    };
  }

  let txResult: Awaited<ReturnType<typeof commitScheduleOverrideInTx>>;
  try {
    txResult = await withAttendanceRetry(() =>
      db.transaction((tx) =>
        commitScheduleOverrideInTx({
          tx,
          actorUserId: session.user.id,
          token: parsed.data.token,
          intent: parsed.data.intent,
          confirmed: parsed.data.confirmed,
        }),
      ),
    );
  } catch (error) {
    const pgCode = extractPgErrorCode(error);
    if (pgCode && isRetryableAttendanceConflict(error)) {
      console.error("[attendance] schedule override retryable conflict", pgCode);
      return {
        success: false as const,
        ok: false as const,
        code: "RETRYABLE_CONFLICT" as const,
        error: "Konflik konkurensi saat menyimpan. Ulangi preview dan commit.",
      };
    }
    console.error("[attendance] schedule override failed", pgCode ?? "unknown");
    throw new Error("Gagal menyimpan perubahan jadwal absensi.");
  }

  if (!txResult.ok) {
    return {
      success: false as const,
      ok: false as const,
      code: txResult.code,
      error: txResult.error,
    };
  }

  revalidateAttendancePaths();
  return { success: true as const, ok: true as const, data: txResult.data };
}

export async function listAttendanceEligibleUsers(): Promise<
  Array<{ id: string; namaLengkap: string; email: string; role: string }>
> {
  await requireExplicitCapability("absensi:manage");
  const rows = await db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      role: users.role,
    })
    .from(users)
    .where(activeEmployeeIdentity())
    .orderBy(asc(users.namaLengkap));

  return rows.map((r) => ({
    id: r.id,
    namaLengkap: r.namaLengkap,
    email: r.email,
    role: r.role ?? "staff",
  }));
}

/**
 * Kandidat approver koreksi: user aktif dengan izin eksplisit
 * `absensi:correction_approve` (termasuk Super Admin). Role `admin` biasa
 * tanpa grant tidak otomatis menjadi kandidat.
 */
export async function listAttendanceCorrectionApprovers(): Promise<
  Array<{ id: string; namaLengkap: string; email: string; role: string }>
> {
  await requireExplicitCapability("absensi:manage");
  return listActiveUsersWithExplicitCapability("absensi:correction_approve");
}
