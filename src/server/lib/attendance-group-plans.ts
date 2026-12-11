import "server-only";

import { createHash } from "node:crypto";
import { and, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { DBTransaction } from "@/server/db";
import {
  attendanceFixedWeekdays,
  attendanceGroupHolidays,
  attendanceGroupLocations,
  attendanceGroupMemberships,
  attendanceGroups,
  attendanceGroupVersions,
  attendanceRosterDays,
  attendanceShiftVersions,
  attendanceShifts,
  users,
  type AttendanceMode,
  type AttendanceScheduleType,
} from "@/server/db/schema";
import type { ScheduleExecutor } from "@/server/lib/attendance-schedule";
import {
  validateFixedWeekdaysNoOverlap,
  type AttendanceGroupVersionOverride,
  type AttendanceMembershipPreviewRow,
} from "@/server/lib/attendance-schedule";
import type { AttendanceLockPair } from "@/server/lib/attendance-lock";
import type { ScheduleChangePlan } from "@/server/lib/attendance-schedule-change";
import { userHasExplicitCapability } from "@/server/lib/user-capabilities";
import { normalizeTimeToHHmm } from "@/lib/absensi-utils";
import { addDaysToIsoDate } from "@/lib/utils";

export const GROUP_CHANGE_REASON_DEFAULT = "Perubahan jadwal grup";

function deterministicId(prefix: string, parts: readonly string[]): string {
  return `${prefix}_${createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 24)}`;
}

function neighborPairs(
  userIds: readonly string[],
  workDate: string,
): AttendanceLockPair[] {
  const pairs: AttendanceLockPair[] = [];
  for (const userId of userIds) {
    for (const offset of [-1, 0, 1]) {
      pairs.push({ userId, workDate: addDaysToIsoDate(workDate, offset) });
    }
  }
  return pairs;
}

async function loadActiveMemberIds(
  executor: ScheduleExecutor,
  groupId: string,
  workDate: string,
): Promise<string[]> {
  const rows = await executor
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
  return Array.from(new Set(rows.map((row) => row.userId))).sort();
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

  const memberIds = await loadActiveMemberIds(
    executor,
    version.groupId,
    version.effectiveFrom,
  );

  const groupVersionOverride: AttendanceGroupVersionOverride = {
    groupId: version.groupId,
    id: version.id,
    effectiveFrom: version.effectiveFrom,
    scheduleType: version.scheduleType as AttendanceScheduleType,
    allowedModes: version.allowedModes as AttendanceMode[] | null,
    requireWfoGps: version.requireWfoGps,
    respectNationalHoliday: version.respectNationalHoliday,
    respectCollectiveLeave: version.respectCollectiveLeave,
    fixed: fixedRows.map((row) => ({
      isoWeekday: row.isoWeekday,
      shiftVersionId: row.shiftVersionId,
    })),
    locations: locationRows.map((row) => ({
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
    pairs: neighborPairs(memberIds, version.effectiveFrom),
    affectedUserIds: memberIds,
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
          .set({ state: "draft", updatedAt: now })
          .where(
            and(
              eq(attendanceGroupVersions.id, sameDatePublished.id),
              eq(attendanceGroupVersions.state, "published"),
            ),
          );
      }
      await tx
        .update(attendanceGroupVersions)
        .set({ state: "published", publishedAt: now, updatedAt: now })
        .where(
          and(
            eq(attendanceGroupVersions.id, version.id),
            eq(attendanceGroupVersions.state, "draft"),
          ),
        );
    },
  };
  return { ok: true, plan };
}

export interface GroupHolidayChangeInput {
  groupId: string;
  workDate: string;
  kind: "off" | "working_override" | null;
  label?: string;
  reason?: string;
  now: Date;
}

export async function buildGroupHolidayChangePlan(
  executor: ScheduleExecutor,
  input: GroupHolidayChangeInput,
): Promise<
  | { ok: true; plan: ScheduleChangePlan }
  | { ok: false; code: string; error: string }
> {
  const [group] = await executor
    .select({ id: attendanceGroups.id, archivedAt: attendanceGroups.archivedAt })
    .from(attendanceGroups)
    .where(eq(attendanceGroups.id, input.groupId))
    .limit(1);
  if (!group || group.archivedAt) {
    return { ok: false, code: "NOT_FOUND", error: "Grup absensi tidak ditemukan." };
  }
  const memberIds = await loadActiveMemberIds(executor, input.groupId, input.workDate);
  const label = input.label?.trim() || (input.kind === "off" ? "Libur Grup" : "Kerja Pengganti");
  const plan: ScheduleChangePlan = {
    kind: "group_holiday",
    intent: {
      groupId: input.groupId,
      workDate: input.workDate,
      kind: input.kind,
      label: input.kind === null ? null : label,
    },
    reason: input.reason?.trim() || GROUP_CHANGE_REASON_DEFAULT,
    pairs: neighborPairs(memberIds, input.workDate),
    affectedUserIds: memberIds,
    dependencyGroupIds: [input.groupId],
    dataOverride: {
      groupHolidays: [
        {
          groupId: input.groupId,
          workDate: input.workDate,
          kind: input.kind,
          label,
        },
      ],
    },
    auditEntityType: "attendance_group",
    apply: async (tx, _actorUserId, now) => {
      if (input.kind === null) {
        await tx
          .delete(attendanceGroupHolidays)
          .where(
            and(
              eq(attendanceGroupHolidays.groupId, input.groupId),
              eq(attendanceGroupHolidays.workDate, input.workDate),
            ),
          );
        return;
      }
      await tx
        .insert(attendanceGroupHolidays)
        .values({
          groupId: input.groupId,
          workDate: input.workDate,
          kind: input.kind,
          label,
          updatedBy: _actorUserId,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [attendanceGroupHolidays.groupId, attendanceGroupHolidays.workDate],
          set: { kind: input.kind, label, updatedBy: _actorUserId, updatedAt: now },
        });
    },
  };
  return { ok: true, plan };
}

export interface MembershipChangeInput {
  mode: "assign" | "end";
  userId: string;
  groupId?: string;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  membershipId?: string;
  reason?: string;
  now: Date;
}

export async function buildMembershipChangePlan(
  executor: ScheduleExecutor,
  input: MembershipChangeInput,
): Promise<
  | { ok: true; plan: ScheduleChangePlan }
  | { ok: false; code: string; error: string }
> {
  const [user] = await executor
    .select({ id: users.id, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);
  if (!user || !user.isActive) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: "Pegawai tidak ditemukan atau berstatus nonaktif.",
    };
  }

  const existing = await executor
    .select()
    .from(attendanceGroupMemberships)
    .where(eq(attendanceGroupMemberships.userId, input.userId));

  const groupIds = new Set<string>();
  for (const row of existing) groupIds.add(row.groupId);

  const desired: AttendanceMembershipPreviewRow[] = existing.map((row) => ({
    id: row.id,
    groupId: row.groupId,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    groupCode: null,
    groupName: null,
  }));

  let apply: ScheduleChangePlan["apply"];
  let primaryDate: string;
  let intent: Record<string, unknown>;

  if (input.mode === "end") {
    const membershipId = input.membershipId;
    const effectiveTo = input.effectiveTo;
    const target = existing.find((row) => row.id === membershipId);
    if (!target || !effectiveTo) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: "Keanggotaan atau tanggal akhir tidak ditemukan.",
      };
    }
    if (String(effectiveTo) <= String(target.effectiveFrom)) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: "Tanggal akhir keanggotaan harus setelah tanggal mulai.",
      };
    }
    primaryDate = String(effectiveTo);
    const targetMembershipId = membershipId!;
    intent = {
      mode: "end",
      userId: input.userId,
      membershipId: targetMembershipId,
      effectiveTo: String(effectiveTo),
    };
    const desiredIndex = desired.findIndex((row) => row.id === targetMembershipId);
    if (desiredIndex >= 0) desired[desiredIndex]!.effectiveTo = String(effectiveTo);
    apply = async (tx, _actorUserId, now) => {
      await tx
        .update(attendanceGroupMemberships)
        .set({ effectiveTo: String(effectiveTo), updatedAt: now })
        .where(eq(attendanceGroupMemberships.id, targetMembershipId));
    };
  } else {
    const groupId = input.groupId;
    const effectiveFrom = input.effectiveFrom;
    if (!groupId || !effectiveFrom) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: "Grup dan tanggal efektif wajib diisi.",
      };
    }
    const [group] = await executor
      .select({ id: attendanceGroups.id, code: attendanceGroups.code, name: attendanceGroups.name, archivedAt: attendanceGroups.archivedAt })
      .from(attendanceGroups)
      .where(eq(attendanceGroups.id, groupId))
      .limit(1);
    if (!group || group.archivedAt) {
      return {
        ok: false,
        code: "SCHEDULE_CONFLICT",
        error: "Grup absensi tidak ditemukan atau sudah diarsipkan.",
      };
    }
    groupIds.add(groupId);
    primaryDate = String(effectiveFrom);
    const membershipId = deterministicId("mem", [
      input.userId,
      groupId,
      String(effectiveFrom),
    ]);

    // Tutup membership terbuka sebelumnya dan tolak overlap.
    const toClose: string[] = [];
    for (const row of desired) {
      if (row.effectiveTo === null && String(row.effectiveFrom) < String(effectiveFrom)) {
        toClose.push(row.id);
        row.effectiveTo = String(effectiveFrom);
      }
    }
    const remaining = desired.filter((row) => !toClose.includes(row.id));
    const overlaps = remaining.some((row) => {
      const from = String(row.effectiveFrom);
      const to = row.effectiveTo === null ? null : String(row.effectiveTo);
      const aBeforeBEnd = to === null || String(effectiveFrom) < to;
      const bBeforeAEnd =
        input.effectiveTo == null || from < String(input.effectiveTo ?? "");
      return aBeforeBEnd && bBeforeAEnd;
    });
    if (overlaps) {
      return {
        ok: false,
        code: "SCHEDULE_CONFLICT",
        error: "Rentang keanggotaan bertumpuk dengan keanggotaan existing.",
      };
    }
    desired.push({
      id: membershipId,
      groupId,
      effectiveFrom: String(effectiveFrom),
      effectiveTo: input.effectiveTo ?? null,
      groupCode: group.code,
      groupName: group.name,
    });
    intent = {
      mode: "assign",
      userId: input.userId,
      groupId,
      effectiveFrom: String(effectiveFrom),
      effectiveTo: input.effectiveTo ?? null,
    };
    apply = async (tx, _actorUserId, now) => {
      for (const closeId of toClose) {
        await tx
          .update(attendanceGroupMemberships)
          .set({ effectiveTo: String(effectiveFrom), updatedAt: now })
          .where(eq(attendanceGroupMemberships.id, closeId));
      }
      await tx
        .insert(attendanceGroupMemberships)
        .values({
          id: membershipId,
          userId: input.userId,
          groupId,
          effectiveFrom: String(effectiveFrom),
          effectiveTo: input.effectiveTo ?? null,
          createdBy: _actorUserId,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
    };
  }

  const plan: ScheduleChangePlan = {
    kind: "membership",
    intent,
    reason: input.reason?.trim() || GROUP_CHANGE_REASON_DEFAULT,
    pairs: neighborPairs([input.userId], primaryDate),
    affectedUserIds: [input.userId],
    dependencyGroupIds: Array.from(groupIds),
    dataOverride: {
      membershipReplacements: [{ userId: input.userId, memberships: desired }],
    },
    auditEntityType: "attendance_group_membership",
    apply,
  };
  return { ok: true, plan };
}

export interface RosterPublishInput {
  groupId: string;
  fromDate: string;
  toDate: string;
  userIds?: readonly string[];
  reason?: string;
  now: Date;
}

export async function buildRosterPublishPlan(
  executor: ScheduleExecutor,
  input: RosterPublishInput,
): Promise<
  | { ok: true; plan: ScheduleChangePlan }
  | { ok: false; code: string; error: string }
> {
  const [group] = await executor
    .select({ id: attendanceGroups.id, archivedAt: attendanceGroups.archivedAt })
    .from(attendanceGroups)
    .where(eq(attendanceGroups.id, input.groupId))
    .limit(1);
  if (!group || group.archivedAt) {
    return { ok: false, code: "NOT_FOUND", error: "Grup tidak ditemukan atau diarsipkan." };
  }
  const conditions = [
    eq(attendanceRosterDays.groupId, input.groupId),
    eq(attendanceRosterDays.state, "draft"),
    gte(attendanceRosterDays.workDate, input.fromDate),
    lte(attendanceRosterDays.workDate, input.toDate),
  ];
  if (input.userIds && input.userIds.length > 0) {
    conditions.push(inArray(attendanceRosterDays.userId, input.userIds));
  }
  const drafts = await executor
    .select()
    .from(attendanceRosterDays)
    .where(and(...conditions));
  if (drafts.length === 0) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      error: "Tidak ada draft roster pada rentang tanggal yang dipilih.",
    };
  }
  const memberIds = await loadActiveMemberIds(executor, input.groupId, input.fromDate);
  const memberSet = new Set(memberIds);
  const invalid = drafts.find((row) => !memberSet.has(row.userId));
  if (invalid) {
    return {
      ok: false,
      code: "SCHEDULE_CONFLICT",
      error: `Pegawai ${invalid.userId} bukan anggota aktif grup pada ${invalid.workDate}.`,
    };
  }

  const pairs: AttendanceLockPair[] = [];
  for (const draft of drafts) {
    for (const offset of [-1, 0, 1]) {
      pairs.push({
        userId: draft.userId,
        workDate: addDaysToIsoDate(draft.workDate, offset),
      });
    }
  }
  const affectedUserIds = Array.from(new Set(drafts.map((row) => row.userId)));
  const plan: ScheduleChangePlan = {
    kind: "roster_publish",
    intent: {
      groupId: input.groupId,
      fromDate: input.fromDate,
      toDate: input.toDate,
      userIds: input.userIds ? [...input.userIds].sort() : null,
      count: drafts.length,
    },
    reason: input.reason?.trim() || GROUP_CHANGE_REASON_DEFAULT,
    pairs,
    affectedUserIds,
    dependencyGroupIds: [input.groupId],
    dataOverride: {
      rosterDays: drafts.map((row) => ({
        groupId: row.groupId,
        userId: row.userId,
        workDate: row.workDate,
        shiftVersionId: row.shiftVersionId,
      })),
    },
    auditEntityType: "attendance_group",
    apply: async (tx, actorUserId, now) => {
      for (const draft of drafts) {
        await tx
          .delete(attendanceRosterDays)
          .where(
            and(
              eq(attendanceRosterDays.groupId, draft.groupId),
              eq(attendanceRosterDays.userId, draft.userId),
              eq(attendanceRosterDays.workDate, draft.workDate),
              eq(attendanceRosterDays.state, "published"),
            ),
          );
        await tx
          .update(attendanceRosterDays)
          .set({
            state: "published",
            publishedAt: now,
            updatedBy: actorUserId,
            updatedAt: now,
          })
          .where(eq(attendanceRosterDays.id, draft.id));
      }
    },
  };
  return { ok: true, plan };
}
