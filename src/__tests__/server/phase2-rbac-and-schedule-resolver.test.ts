import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("react", () => ({
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

const { dbMock, getSessionMock } = vi.hoisted(() => ({
  dbMock: {
    select: vi.fn(),
  },
  getSessionMock: vi.fn(),
}));

vi.mock("@/server/db", () => ({ db: dbMock }));
vi.mock("@/server/auth", () => ({
  auth: {
    api: {
      getSession: getSessionMock,
    },
  },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

import {
  getAttendanceAccess,
  requireExplicitCapability,
} from "@/server/actions/auth";
import { resolveAttendanceSchedule } from "@/server/lib/attendance-schedule";
import { CAPABILITIES, CAPABILITY_GROUPS, CAPABILITY_LABELS, DEFAULT_ROLE_CAPABILITIES } from "@/lib/rbac/capabilities";
import {
  absensiLocations,
  attendanceDaySnapshots,
  attendanceFixedWeekdays,
  attendanceGroupHolidays,
  attendanceGroupLocations,
  attendanceGroupMemberships,
  attendanceGroups,
  attendanceGroupVersions,
  attendanceHolidaySourceHistory,
  attendanceNotificationRollouts,
  attendanceNotificationRolloutUsers,
  attendanceRosterDays,
  attendanceShifts,
  attendanceShiftVersions,
  cutiBersama,
  nationalHolidays,
  roleCapabilities,
  userCapabilityOverrides,
  userRoles,
  users,
} from "@/server/db/schema";

function makeChain(rows: unknown[]) {
  const result = Promise.resolve(rows);
  const chain: Record<string, unknown> = {
    where: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    orderBy: () => chain,
    limit: () => result,
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (r: unknown) => unknown) =>
      result.then(onFulfilled, onRejected),
  };
  return chain;
}

describe("Fase 2 — Real RBAC D-05 (No admin bypass) & Real Schedule/Holiday Resolver (A-02, A-03, A-07)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("A-07: absensi:report_all is registered in CAPABILITIES, CAPABILITY_GROUPS, and CAPABILITY_LABELS but excluded from default role capabilities", () => {
    expect(CAPABILITIES).toContain("absensi:report_all");
    expect(CAPABILITY_LABELS["absensi:report_all"]).toBeTruthy();
    const kepegawaianGroup = CAPABILITY_GROUPS.find((g) => g.label === "Kepegawaian");
    expect(kepegawaianGroup?.capabilities).toContain("absensi:report_all");
    expect(DEFAULT_ROLE_CAPABILITIES.staff).not.toContain("absensi:report_all");
    expect(DEFAULT_ROLE_CAPABILITIES.pejabat).not.toContain("absensi:report_all");
    expect(DEFAULT_ROLE_CAPABILITIES.viewer).not.toContain("absensi:report_all");
  });

  it("A-07: requireExplicitCapability and getAttendanceAccess reject regular role=admin without explicit grant, allow Super Admin, allow explicit grant, honor revoke, and reject inactive users", async () => {
    const setupAuthMock = (cfg: {
      userId: string;
      role: "admin" | "staff" | "pejabat" | "viewer";
      roleId?: number | null;
      isSuperAdmin?: boolean;
      isActive?: boolean;
      roleCaps?: string[];
      overrides?: Array<{ capability: string; effect: "grant" | "revoke" }>;
    }) => {
      getSessionMock.mockResolvedValue({
        user: { id: cfg.userId, email: `${cfg.userId}@demo.local`, name: "Test" },
      });
      dbMock.select.mockImplementation(() => ({
        from: (table: unknown) => {
          if (table === users) {
            return makeChain([
              {
                role: cfg.role,
                roleId: cfg.roleId ?? null,
                isSuperAdmin: cfg.isSuperAdmin ?? false,
                isActive: cfg.isActive ?? true,
              },
            ]);
          }
          if (table === userRoles) return makeChain([]);
          if (table === roleCapabilities) {
            return makeChain((cfg.roleCaps ?? []).map((capability) => ({ capability })));
          }
          if (table === userCapabilityOverrides) {
            return makeChain(cfg.overrides ?? []);
          }
          return makeChain([]);
        },
      }));
    };

    // 1. Admin biasa TANPA grant eksplisit -> TIDAK ada bypass untuk absensi:report_all / absensi:manage
    setupAuthMock({
      userId: "u-admin-plain",
      role: "admin",
      isSuperAdmin: false,
      isActive: true,
      roleCaps: [],
      overrides: [],
    });
    const plainAdminAccess = await getAttendanceAccess();
    expect(plainAdminAccess?.canManageAttendanceGroups).toBe(false);
    expect(plainAdminAccess?.canViewAllAttendanceReport).toBe(false);
    expect(plainAdminAccess?.canManageLegacyAbsensiConfig).toBe(false);
    await expect(requireExplicitCapability("absensi:report_all")).rejects.toThrow("Forbidden");
    await expect(requireExplicitCapability("absensi:manage")).rejects.toThrow("Forbidden");

    // 2. Admin biasa dengan absensi:sync saja tidak bisa mengelola konfigurasi.
    setupAuthMock({
      userId: "u-admin-sync-only",
      role: "admin",
      roleId: 2,
      isSuperAdmin: false,
      isActive: true,
      roleCaps: ["absensi:view", "absensi:sync"],
    });
    const syncAdminAccess = await getAttendanceAccess();
    expect(syncAdminAccess?.canManageLegacyAbsensiConfig).toBe(false);
    expect(syncAdminAccess?.canManageAttendanceGroups).toBe(false);
    expect(syncAdminAccess?.canViewAllAttendanceReport).toBe(false);
    await expect(requireExplicitCapability("absensi:manage")).rejects.toThrow("Forbidden");

    // 3. Admin biasa dengan grant eksplisit absensi:report_all -> diizinkan
    setupAuthMock({
      userId: "u-admin-granted",
      role: "admin",
      isSuperAdmin: false,
      isActive: true,
      overrides: [{ capability: "absensi:report_all", effect: "grant" }],
    });
    const grantedAccess = await getAttendanceAccess();
    expect(grantedAccess?.canViewAllAttendanceReport).toBe(true);
    expect(grantedAccess?.canManageAttendanceGroups).toBe(false);
    await expect(requireExplicitCapability("absensi:report_all")).resolves.toMatchObject({
      user: { id: "u-admin-granted" },
    });

    // 4. Role memiliki absensi:report_all tetapi user override = revoke -> ditolak
    setupAuthMock({
      userId: "u-revoked",
      role: "pejabat",
      roleId: 5,
      isSuperAdmin: false,
      isActive: true,
      roleCaps: ["absensi:view", "absensi:report_all"],
      overrides: [{ capability: "absensi:report_all", effect: "revoke" }],
    });
    const revokedAccess = await getAttendanceAccess();
    expect(revokedAccess?.canViewAllAttendanceReport).toBe(false);
    await expect(requireExplicitCapability("absensi:report_all")).rejects.toThrow("Forbidden");

    // 5. Super Admin aktif -> akses penuh tanpa override
    setupAuthMock({
      userId: "u-super-admin",
      role: "admin",
      isSuperAdmin: true,
      isActive: true,
    });
    const saAccess = await getAttendanceAccess();
    expect(saAccess?.isSuperAdmin).toBe(true);
    expect(saAccess?.canManageAttendanceGroups).toBe(true);
    expect(saAccess?.canViewAllAttendanceReport).toBe(true);
    await expect(requireExplicitCapability("absensi:manage")).resolves.toMatchObject({
      user: { id: "u-super-admin" },
    });

    // 6. Akun nonaktif (bahkan isSuperAdmin=true) -> selalu ditolak
    setupAuthMock({
      userId: "u-inactive-sa",
      role: "admin",
      isSuperAdmin: true,
      isActive: false,
    });
    const inactiveAccess = await getAttendanceAccess();
    expect(inactiveAccess?.isActive).toBe(false);
    expect(inactiveAccess?.canManageAttendanceGroups).toBe(false);
    expect(inactiveAccess?.canViewAllAttendanceReport).toBe(false);
    await expect(requireExplicitCapability("absensi:report_all")).rejects.toThrow("Forbidden");
  });

  it("A-02 & A-03: resolveAttendanceSchedule honors feature flag rollout, resolves fixed/off, roster published/draft/missing, holiday off vs working_override, and prioritizes existing immutable snapshots", async () => {
    const buildExecutor = (fixture: {
      rolloutMode?: "off" | "pilot" | "on";
      pilotAllowed?: boolean;
      snapshot?: Record<string, unknown> | null;
      membership?: Record<string, unknown> | null;
      groupVersion?: Record<string, unknown> | null;
      fixedWeekday?: Record<string, unknown> | null;
      rosterDay?: Record<string, unknown> | null;
      shiftVersion?: Record<string, unknown> | null;
      groupHoliday?: Record<string, unknown> | null;
      nationalHoliday?: Record<string, unknown> | null;
      cutiBersamaRow?: Record<string, unknown> | null;
    }) => ({
      select: () => ({
        from: (table: unknown) => {
          if (table === attendanceNotificationRollouts) {
            return makeChain([{ mode: fixture.rolloutMode ?? "on" }]);
          }
          if (table === attendanceNotificationRolloutUsers) {
            return makeChain(fixture.pilotAllowed ? [{ userId: "u-1" }] : []);
          }
          if (table === attendanceDaySnapshots) {
            return makeChain(fixture.snapshot ? [fixture.snapshot] : []);
          }
          if (table === attendanceGroupMemberships) {
            return makeChain(fixture.membership ? [fixture.membership] : []);
          }
          if (table === attendanceGroupVersions) {
            return makeChain(fixture.groupVersion ? [fixture.groupVersion] : []);
          }
          if (table === attendanceGroupLocations || table === absensiLocations) {
            return makeChain([
              {
                locationId: 9001,
                labelSnapshot: "Kantor Utama Demo",
                latSnapshot: -6.2088,
                lngSnapshot: 106.8456,
                radiusMeterSnapshot: 150,
              },
            ]);
          }
          if (table === attendanceFixedWeekdays) {
            return makeChain(fixture.fixedWeekday ? [fixture.fixedWeekday] : []);
          }
          if (table === attendanceRosterDays) {
            return makeChain(fixture.rosterDay ? [fixture.rosterDay] : []);
          }
          if (table === attendanceShiftVersions || table === attendanceShifts) {
            return makeChain(fixture.shiftVersion ? [fixture.shiftVersion] : []);
          }
          if (table === attendanceGroupHolidays) {
            return makeChain(fixture.groupHoliday ? [fixture.groupHoliday] : []);
          }
          if (table === nationalHolidays) {
            return makeChain(fixture.nationalHoliday ? [fixture.nationalHoliday] : []);
          }
          if (table === cutiBersama) {
            return makeChain(fixture.cutiBersamaRow ? [fixture.cutiBersamaRow] : []);
          }
          if (table === attendanceHolidaySourceHistory) {
            return makeChain([]);
          }
          return makeChain([]);
        },
      }),
    });

    const baseMembership = {
      id: "mem-1",
      userId: "u-1",
      groupId: "grp-1",
      effectiveFrom: "2026-12-01",
      effectiveTo: null,
      groupCode: "GRP_HQ",
      groupName: "Staf Kantor",
    };
    const fixedVersion = {
      id: "grpv-fixed",
      groupId: "grp-1",
      version: 1,
      state: "published",
      effectiveFrom: "2026-12-01",
      scheduleType: "fixed",
      allowedModes: ["wfo", "wfh"],
      requireWfoGps: true,
      respectNationalHoliday: true,
      respectCollectiveLeave: true,
    };
    const rosterVersion = {
      ...fixedVersion,
      id: "grpv-roster",
      scheduleType: "roster",
    };
    const shiftReg = {
      id: "shiftv-reg",
      code: "SHIFT_REG",
      name: "Reguler",
      startTime: "09:00:00",
      endTime: "18:00:00",
      endDayOffset: 0,
      lateToleranceMinutes: 10,
    };

    // 0. Rollout attendance_management = off atau pilot tanpa allowlist -> fallback ke legacy
    const flagOffRes = await resolveAttendanceSchedule("u-1", "2026-12-10", {
      executor: buildExecutor({
        rolloutMode: "off",
        membership: baseMembership,
        groupVersion: fixedVersion,
      }) as never,
      now: new Date("2026-12-10T01:00:00.000Z"),
    });
    expect(flagOffRes.state).toBe("legacy");

    const pilotExcludedRes = await resolveAttendanceSchedule("u-1", "2026-12-10", {
      executor: buildExecutor({
        rolloutMode: "pilot",
        pilotAllowed: false,
        membership: baseMembership,
        groupVersion: fixedVersion,
      }) as never,
      now: new Date("2026-12-10T01:00:00.000Z"),
    });
    expect(pilotExcludedRes.state).toBe("legacy");

    // 1. Pegawai tanpa membership aktif -> legacy
    const legacyRes = await resolveAttendanceSchedule("u-legacy", "2026-12-10", {
      executor: buildExecutor({ membership: null }) as never,
      now: new Date("2026-12-10T01:00:00.000Z"),
    });
    expect(legacyRes.state).toBe("legacy");

    // 2. Fixed weekday dengan shift -> scheduled
    const fixedWork = await resolveAttendanceSchedule("u-1", "2026-12-10", {
      executor: buildExecutor({
        membership: baseMembership,
        groupVersion: fixedVersion,
        fixedWeekday: { groupVersionId: "grpv-fixed", isoWeekday: 4, shiftVersionId: "shiftv-reg" },
        shiftVersion: shiftReg,
      }) as never,
      now: new Date("2026-12-10T01:00:00.000Z"),
    });
    expect(fixedWork.state).toBe("scheduled");
    expect(fixedWork.startTime).toBe("09:00");
    expect(fixedWork.endTime).toBe("18:00");

    // 3. Fixed weekday dengan shiftVersionId=null (Sabtu/Minggu) -> off
    const fixedOff = await resolveAttendanceSchedule("u-1", "2026-12-12", {
      executor: buildExecutor({
        membership: baseMembership,
        groupVersion: fixedVersion,
        fixedWeekday: { groupVersionId: "grpv-fixed", isoWeekday: 6, shiftVersionId: null },
      }) as never,
      now: new Date("2026-12-12T01:00:00.000Z"),
    });
    expect(fixedOff.state).toBe("off");

    // 4. Roster kosong / draft -> unresolved_roster (bukan off!)
    const rosterDraft = await resolveAttendanceSchedule("u-1", "2026-12-16", {
      executor: buildExecutor({
        membership: baseMembership,
        groupVersion: rosterVersion,
        rosterDay: null, // query hanya memilih state='published'
      }) as never,
      now: new Date("2026-12-16T01:00:00.000Z"),
    });
    expect(rosterDraft.state).toBe("unresolved_roster");

    // 5. Libur nasional pada hari kerja -> holiday
    const holidayRes = await resolveAttendanceSchedule("u-1", "2026-12-25", {
      executor: buildExecutor({
        membership: baseMembership,
        groupVersion: fixedVersion,
        fixedWeekday: { groupVersionId: "grpv-fixed", isoWeekday: 5, shiftVersionId: "shiftv-reg" },
        shiftVersion: shiftReg,
        nationalHoliday: { date: "2026-12-25", name: "Hari Raya Natal" },
      }) as never,
      now: new Date("2026-12-24T01:00:00.000Z"),
    });
    expect(holidayRes.state).toBe("holiday");
    expect(holidayRes.holidayLabel).toBe("Hari Raya Natal");

    // 6. working_override pada hari kerja yang libur nasional -> tetap scheduled!
    const workingOverrideOnWork = await resolveAttendanceSchedule("u-1", "2026-12-25", {
      executor: buildExecutor({
        membership: baseMembership,
        groupVersion: fixedVersion,
        fixedWeekday: { groupVersionId: "grpv-fixed", isoWeekday: 5, shiftVersionId: "shiftv-reg" },
        shiftVersion: shiftReg,
        nationalHoliday: { date: "2026-12-25", name: "Hari Raya Natal" },
        groupHoliday: { groupId: "grp-1", workDate: "2026-12-25", kind: "working_override", label: "Piket Natal" },
      }) as never,
      now: new Date("2026-12-24T01:00:00.000Z"),
    });
    expect(workingOverrideOnWork.state).toBe("scheduled");

    // 7. working_override pada hari base=off -> tetap off (tidak membuat shift tanpa jadwal dasar)
    const workingOverrideOnOff = await resolveAttendanceSchedule("u-1", "2026-12-26", {
      executor: buildExecutor({
        membership: baseMembership,
        groupVersion: fixedVersion,
        fixedWeekday: { groupVersionId: "grpv-fixed", isoWeekday: 6, shiftVersionId: null },
        nationalHoliday: { date: "2026-12-26", name: "Libur" },
        groupHoliday: { groupId: "grp-1", workDate: "2026-12-26", kind: "working_override", label: "Override" },
      }) as never,
      now: new Date("2026-12-24T01:00:00.000Z"),
    });
    expect(workingOverrideOnOff.state).toBe("off");

    // 8. Snapshot immutable yang sudah ada menang atas konfigurasi live
    const fromSnap = await resolveAttendanceSchedule("u-1", "2026-12-10", {
      executor: buildExecutor({
        snapshot: {
          id: "snap-1",
          userId: "u-1",
          workDate: "2026-12-10",
          state: "scheduled",
          groupMembershipId: "mem-1",
          groupVersionId: "grpv-old",
          shiftVersionId: "shiftv-old",
          startsAt: new Date("2026-12-10T01:00:00.000Z"),
          endsAt: new Date("2026-12-10T09:00:00.000Z"),
          snapshot: {
            groupId: "grp-1",
            groupCode: "GRP_HQ",
            groupName: "Staf Kantor",
            scheduleType: "fixed",
            shiftCode: "SHIFT_OLD",
            shiftName: "Shift Lama",
            startTime: "08:00",
            endTime: "16:00",
            endDayOffset: 0,
            lateToleranceMinutes: 5,
            freezeAt: "2026-12-10T01:00:00.000Z",
            allowedModes: ["wfo"],
            requireWfoGps: true,
            respectNationalHoliday: true,
            respectCollectiveLeave: true,
            locations: [
              { locationId: 9001, label: "Lokasi Snapshot", lat: -6.2088, lng: 106.8456, radiusMeter: 150 },
            ],
            holidayLabel: null,
            holidaySource: null,
          },
          frozenAt: new Date("2026-12-10T01:00:00.000Z"),
        },
        groupVersion: fixedVersion,
        shiftVersion: shiftReg,
      }) as never,
      now: new Date("2026-12-10T03:00:00.000Z"),
    });
    expect(fromSnap.fromSnapshot).toBe(true);
    expect(fromSnap.snapshotId).toBe("snap-1");
    expect(fromSnap.startTime).toBe("08:00");
    expect(fromSnap.endTime).toBe("16:00");
    expect(fromSnap.allowedModes).toEqual(["wfo"]);
  });
});
