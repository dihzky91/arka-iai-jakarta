import "server-only";

import { and, asc, eq, gt, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { DBTransaction } from "@/server/db";
import {
  attendanceFixedWeekdays,
  attendanceGroupLocations,
  attendanceGroupMemberships,
  attendanceGroups,
  attendanceGroupVersions,
  attendanceScheduleOverrides,
  attendanceShiftVersions,
  attendanceShifts,
  type AttendanceMode,
} from "@/server/db/schema";
import type { ScheduleExecutor } from "@/server/lib/attendance-schedule";
import {
  validateFixedWeekdaysNoOverlap,
  type AttendanceGroupVersionOverride,
} from "@/server/lib/attendance-schedule";
import { sortAttendancePairs, type AttendanceLockPair } from "@/server/lib/attendance-lock";
import {
  ScheduleChangeStaleError,
  type ScheduleChangePlan,
} from "@/server/lib/attendance-schedule-change";
import { userHasExplicitCapability } from "@/server/lib/user-capabilities";
import { normalizeTimeToHHmm } from "@/lib/absensi-utils";
import { addDaysToIsoDate, getTodayIsoInJakarta } from "@/lib/utils";

export const GROUP_CHANGE_REASON_DEFAULT = "Perubahan jadwal grup";

async function loadAffectedPairs(
  executor: ScheduleExecutor,
  groupId: string,
  effectiveFrom: string,
): Promise<AttendanceLockPair[]> {
  const [next] = await executor
    .select({ effectiveFrom: attendanceGroupVersions.effectiveFrom })
    .from(attendanceGroupVersions)
    .where(and(
      eq(attendanceGroupVersions.groupId, groupId),
      eq(attendanceGroupVersions.state, "published"),
      gt(attendanceGroupVersions.effectiveFrom, effectiveFrom),
    ))
    .orderBy(asc(attendanceGroupVersions.effectiveFrom))
    .limit(1);
  const from = addDaysToIsoDate(effectiveFrom, -1);
  const until = next?.effectiveFrom;
  const members = await executor
    .select({
      userId: attendanceGroupMemberships.userId,
      effectiveFrom: attendanceGroupMemberships.effectiveFrom,
      effectiveTo: attendanceGroupMemberships.effectiveTo,
    })
    .from(attendanceGroupMemberships)
    .where(
      and(
        eq(attendanceGroupMemberships.groupId, groupId),
        until ? lte(attendanceGroupMemberships.effectiveFrom, until) : undefined,
        or(
          isNull(attendanceGroupMemberships.effectiveTo),
          sql`${attendanceGroupMemberships.effectiveTo} > ${from}`,
        ),
      ),
    );
  if (members.length === 0) return [];
  const userIds = Array.from(new Set(members.map((member) => member.userId)));
  const overrides = await executor
    .select({ userId: attendanceScheduleOverrides.userId, workDate: attendanceScheduleOverrides.workDate })
    .from(attendanceScheduleOverrides)
    .where(and(
      inArray(attendanceScheduleOverrides.userId, userIds),
      eq(attendanceScheduleOverrides.kind, "work"),
      gte(attendanceScheduleOverrides.workDate, from),
      until ? lte(attendanceScheduleOverrides.workDate, until) : undefined,
    ));

  // Periksa satu siklus mingguan, batas perubahan, dan tanggal override
  // terjadwal yang bisa berpotongan dengan template berulang.
  const weeklyDates = Array.from({ length: 9 }, (_, offset) => addDaysToIsoDate(from, offset));
  const pairs = members.flatMap((member) => {
    const boundaryDates = [member.effectiveFrom, member.effectiveTo, until];
    const dates = [...weeklyDates, ...boundaryDates.filter((date): date is string => Boolean(date))];
    return dates
      .filter((date) => date >= from && (!until || date <= until))
      .map((workDate) => ({ userId: member.userId, workDate }));
  });
  return sortAttendancePairs([...pairs, ...overrides]);
}

export interface GroupVersionPublishInput {
  versionId: string;
  reason?: string;
  now: Date;
}

/**
 * Membangun plan penerbitan versi grup: mendukung tanggal efektif hari ini,
 * supersede versi published pada tanggal yang sama, dan affected set seluruh
 * anggota aktif pada tanggal efektif (termasuk tetangga overnight).
 */
export async function buildGroupVersionPublishPlan(
  executor: ScheduleExecutor,
  input: GroupVersionPublishInput,
): Promise<
  | { ok: true; plan: ScheduleChangePlan }
  | { ok: false; code: string; error: string }
> {
  const [version] = await executor
    .select()
    .from(attendanceGroupVersions)
    .where(eq(attendanceGroupVersions.id, input.versionId))
    .limit(1);
  if (!version) {
    return { ok: false, code: "NOT_FOUND", error: "Versi grup tidak ditemukan." };
  }
  if (version.state !== "draft" || version.publishedAt !== null) {
    return { ok: false, code: "SCHEDULE_CONFLICT", error: "Hanya draf yang belum pernah diterbitkan yang dapat diterbitkan." };
  }
  if (version.scheduleType !== "fixed") {
    return { ok: false, code: "INVALID_INPUT", error: "Penerbitan C1 hanya berlaku untuk jadwal tetap." };
  }
  if (version.effectiveFrom < getTodayIsoInJakarta(input.now)) {
    return { ok: false, code: "INVALID_INPUT", error: "Tanggal efektif paling cepat hari ini WIB." };
  }
  const [group] = await executor
    .select({ id: attendanceGroups.id, archivedAt: attendanceGroups.archivedAt })
    .from(attendanceGroups)
    .where(eq(attendanceGroups.id, version.groupId))
    .limit(1);
  if (!group || group.archivedAt) {
    return {
      ok: false,
      code: "SCHEDULE_CONFLICT",
      error: "Grup absensi tidak aktif atau sudah diarsipkan.",
    };
  }

  if (version.correctionApproverUserId) {
    const approverOk = await userHasExplicitCapability(
      version.correctionApproverUserId,
      "absensi:correction_approve",
      executor as never,
    );
    if (!approverOk) {
      return {
        ok: false,
        code: "SCHEDULE_CONFLICT",
        error:
          "Approver koreksi harus akun aktif dengan izin absensi:correction_approve.",
      };
    }
  }

  const [fixedRows, locationRows] = await Promise.all([
    executor
      .select({
        isoWeekday: attendanceFixedWeekdays.isoWeekday,
        shiftVersionId: attendanceFixedWeekdays.shiftVersionId,
      })
      .from(attendanceFixedWeekdays)
      .where(eq(attendanceFixedWeekdays.groupVersionId, version.id)),
    executor
      .select()
      .from(attendanceGroupLocations)
      .where(eq(attendanceGroupLocations.groupVersionId, version.id)),
  ]);

  const allowedModes = (version.allowedModes ?? []) as AttendanceMode[];
  if (allowedModes.includes("wfo") && version.requireWfoGps && locationRows.length === 0) {
    return {
      ok: false,
      code: "SCHEDULE_CONFLICT",
      error: "Grup dengan WFO wajib GPS harus memiliki minimal satu lokasi.",
    };
  }

  if (version.scheduleType === "fixed") {
    if (fixedRows.length !== 7) {
      return {
        ok: false,
        code: "SCHEDULE_CONFLICT",
        error: "Jadwal fixed harus memiliki tepat 7 hari ISO sebelum diterbitkan.",
      };
    }
    const shiftIds = Array.from(
      new Set(
        fixedRows
          .map((row) => row.shiftVersionId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const shiftRows =
      shiftIds.length > 0
        ? await executor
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
            .where(inArray(attendanceShiftVersions.id, shiftIds))
        : [];
    if (shiftRows.some((row) => row.archivedAt !== null)) {
      return {
        ok: false,
        code: "SCHEDULE_CONFLICT",
        error: "Tidak dapat menerbitkan grup yang merujuk shift diarsipkan.",
      };
    }
    const shiftById = new Map(shiftRows.map((row) => [row.id, row]));
    const dayShifts = new Map<
      number,
      { startTime: string; endTime: string; endDayOffset: 0 | 1; shiftName: string }
    >();
    for (const row of fixedRows) {
      if (!row.shiftVersionId) continue;
      const shift = shiftById.get(row.shiftVersionId);
      if (!shift) continue;
      dayShifts.set(row.isoWeekday, {
        startTime: normalizeTimeToHHmm(shift.startTime),
        endTime: normalizeTimeToHHmm(shift.endTime),
        endDayOffset: (shift.endDayOffset === 1 ? 1 : 0) as 0 | 1,
        shiftName: shift.shiftName,
      });
    }
    const overlap = validateFixedWeekdaysNoOverlap(dayShifts);
    if (!overlap.ok) {
      return { ok: false, code: "SCHEDULE_CONFLICT", error: overlap.error };
    }
  }

  const pairs = await loadAffectedPairs(
    executor,
    version.groupId,
    version.effectiveFrom,
  );

  const groupVersionOverride: AttendanceGroupVersionOverride = {
    groupId: version.groupId,
    id: version.id,
    effectiveFrom: version.effectiveFrom,
    scheduleType: "fixed",
    allowedModes: version.allowedModes as AttendanceMode[] | null,
    requireWfoGps: version.requireWfoGps,
    respectNationalHoliday: version.respectNationalHoliday,
    respectCollectiveLeave: version.respectCollectiveLeave,
    fixed: [...fixedRows].sort((a, b) => a.isoWeekday - b.isoWeekday).map((row) => ({
      isoWeekday: row.isoWeekday,
      shiftVersionId: row.shiftVersionId,
    })),
    locations: [...locationRows].sort((a, b) => a.locationId - b.locationId).map((row) => ({
      locationId: row.locationId,
      label: row.label,
      lat: row.lat,
      lng: row.lng,
      radiusMeter: row.radiusMeter,
    })),
    supersedeSameDate: true,
  };

  const plan: ScheduleChangePlan = {
    kind: "group_version_publish",
    intent: {
      versionId: version.id,
      groupId: version.groupId,
      effectiveFrom: version.effectiveFrom,
      scheduleType: version.scheduleType,
    },
    reason: input.reason?.trim() || GROUP_CHANGE_REASON_DEFAULT,
    pairs,
    affectedUserIds: Array.from(new Set(pairs.map((pair) => pair.userId))),
    dependencyGroupIds: [version.groupId],
    dataOverride: { groupVersions: [groupVersionOverride] },
    auditEntityType: "attendance_group_version",
    apply: async (tx: DBTransaction, _actorUserId, now) => {
      const [sameDatePublished] = await tx
        .select({ id: attendanceGroupVersions.id })
        .from(attendanceGroupVersions)
        .where(
          and(
            eq(attendanceGroupVersions.groupId, version.groupId),
            eq(attendanceGroupVersions.effectiveFrom, version.effectiveFrom),
            eq(attendanceGroupVersions.state, "published"),
          ),
        )
        .limit(1);
      if (sameDatePublished && sameDatePublished.id !== version.id) {
        // Supersede tanpa menghapus histori: turunkan versi lama dari set published.
        await tx
          .update(attendanceGroupVersions)
          .set({ state: "superseded", updatedAt: now })
          .where(
            and(
              eq(attendanceGroupVersions.id, sameDatePublished.id),
              eq(attendanceGroupVersions.state, "published"),
            ),
          );
      }
      const published = await tx
        .update(attendanceGroupVersions)
        .set({ state: "published", publishedAt: now, updatedAt: now })
        .where(
          and(
            eq(attendanceGroupVersions.id, version.id),
            eq(attendanceGroupVersions.state, "draft"),
            isNull(attendanceGroupVersions.publishedAt),
          ),
        )
        .returning({ id: attendanceGroupVersions.id });
      if (published.length !== 1) {
        throw new ScheduleChangeStaleError(
          "Draf berubah atau terhapus sebelum terbit. Muat ulang preview.",
        );
      }
    },
  };
  return { ok: true, plan };
}
