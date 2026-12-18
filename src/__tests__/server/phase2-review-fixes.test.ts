import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({ revalidateDashboardTag: vi.fn() }));

const {
  dbMock,
  requireSessionMock,
  requirePermissionMock,
  requireExplicitCapabilityMock,
  getAttendanceAccessMock,
  resolveAttendanceScheduleMock,
  ensureAttendanceDaySnapshotMock,
  acquireAttendanceDayLockMock,
  resolveEffectiveAttendanceMock,
  resolveEffectiveAttendanceBatchMock,
  getGroupShiftStartTimesForDateInTxMock,
  writeAuditLogMock,
} = vi.hoisted(() => ({
  dbMock: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    transaction: vi.fn(),
  },
  requireSessionMock: vi.fn(),
  requirePermissionMock: vi.fn(),
  requireExplicitCapabilityMock: vi.fn(),
  getAttendanceAccessMock: vi.fn(),
  resolveAttendanceScheduleMock: vi.fn(),
  ensureAttendanceDaySnapshotMock: vi.fn(),
  acquireAttendanceDayLockMock: vi.fn(),
  resolveEffectiveAttendanceMock: vi.fn(),
  resolveEffectiveAttendanceBatchMock: vi.fn(),
  getGroupShiftStartTimesForDateInTxMock: vi.fn(),
  writeAuditLogMock: vi.fn(),
}));

vi.mock("@/server/db", () => ({ db: dbMock }));
vi.mock("@/server/actions/auth", () => ({
  requireSession: requireSessionMock,
  requirePermission: requirePermissionMock,
  requireCapability: vi.fn(),
  getCurrentUserAccess: vi.fn(),
  getAttendanceAccess: getAttendanceAccessMock,
  requireExplicitCapability: requireExplicitCapabilityMock,
}));
vi.mock("@/server/lib/audit", () => ({ writeAuditLog: writeAuditLogMock }));
vi.mock("@/server/lib/attendance-schedule", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/server/lib/attendance-schedule")
  >();
  return {
    ...actual,
    resolveAttendanceSchedule: resolveAttendanceScheduleMock,
    ensureAttendanceDaySnapshot: ensureAttendanceDaySnapshotMock,
    acquireAttendanceDayLock: acquireAttendanceDayLockMock,
    getGroupShiftStartTimesForDateInTx: getGroupShiftStartTimesForDateInTxMock,
  };
});
vi.mock("@/server/lib/attendance-effective", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/server/lib/attendance-effective")
  >();
  return {
    ...actual,
    resolveEffectiveAttendance: resolveEffectiveAttendanceMock,
    resolveEffectiveAttendanceBatch: resolveEffectiveAttendanceBatchMock,
  };
});

import { computeShiftInstants } from "@/lib/absensi-utils";
import { clockIn, clockOut, getTodayClockStatus } from "@/server/actions/absensi-clock";
import {
  assignAttendanceGroupMembership,
  deleteAttendanceGroupHoliday,
  endAttendanceGroupMembership,
  publishAttendanceGroupVersion,
  saveAttendanceRosterDraft,
  upsertAttendanceGroupHoliday,
} from "@/server/actions/attendance-management";
import { deletePegawai } from "@/server/actions/pegawai";
import {
  getEffectiveAttendanceStats,
  listEffectiveAttendance,
} from "@/server/actions/absensi";
import { seedAttendanceManagement } from "../../../scripts/seed-attendance-management";
import {
  absensiConfig,
  absensiKaryawan,
  absensiLocations,
  attendanceDaySnapshots,
  attendanceFixedWeekdays,
  attendanceGroupHolidays,
  attendanceGroupLocations,
  attendanceGroupMemberships,
  attendanceGroups,
  attendanceGroupVersions,
  attendanceHolidaySourceHistory,
  attendanceRosterDays,
  attendancePenugasanSessions,
  attendanceShifts,
  attendanceShiftVersions,
  cutiBersama,
  pengajuanPenugasan,
  disposisi,
  nationalHolidays,
  pejabatPenandatangan,
  pengajuanCuti,
  suratKeluar,
  users,
} from "@/server/db/schema";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";

function makeLegacySchedule(workDate: string): ResolvedAttendanceSchedule {
  return {
    workDate,
    state: "legacy",
    fromSnapshot: false,
    snapshotId: null,
    groupMembershipId: null,
    groupId: null,
    groupCode: null,
    groupName: null,
    groupVersionId: null,
    scheduleType: null,
    shiftVersionId: null,
    shiftCode: null,
    shiftName: null,
    startTime: null,
    endTime: null,
    endDayOffset: null,
    lateToleranceMinutes: 0,
    startsAt: null,
    endsAt: null,
    clockInWindowStart: null,
    clockInWindowEnd: null,
    clockOutWindowEnd: null,
    freezeAt: null,
    allowedModes: ["wfo", "wfh", "dinas_luar"],
    requireWfoGps: true,
    respectNationalHoliday: true,
    respectCollectiveLeave: true,
    locations: [],
    holidayLabel: null,
    holidaySource: null,
    scheduleSource: "legacy",
    obligation: "unknown",
    leave: "none",
    requiredIntervals: [],
  };
}

function makeScheduledShift(
  workDate: string,
  overrides: Partial<ResolvedAttendanceSchedule> = {},
): ResolvedAttendanceSchedule {
  const startTime = overrides.startTime ?? "09:00";
  const endTime = overrides.endTime ?? "18:00";
  const endDayOffset = (overrides.endDayOffset ?? 0) as 0 | 1;
  const instants = computeShiftInstants(workDate, {
    startTime,
    endTime,
    endDayOffset,
  });

  return {
    ...makeLegacySchedule(workDate),
    state: "scheduled",
    groupMembershipId: "mem-1",
    groupId: "grp-1",
    groupCode: "GRP_1",
    groupName: "Grup 1",
    groupVersionId: "grpv-1",
    scheduleType: "fixed",
    shiftVersionId: "shiftv-1",
    shiftCode: "SHIFT_1",
    shiftName: "Shift 1",
    startTime,
    endTime,
    endDayOffset,
    startsAt: instants.startsAt,
    endsAt: instants.endsAt,
    clockInWindowStart: instants.clockInWindowStart,
    clockInWindowEnd: instants.clockInWindowEnd,
    clockOutWindowEnd: instants.clockOutWindowEnd,
    freezeAt: instants.freezeAt,
    requireWfoGps: false,
    scheduleSource: "fixed",
    obligation: "required",
    leave: "none",
    requiredIntervals: [],
    ...overrides,
  };
}

describe("Fase 2 Review Fixes — F2-REV-01 s.d. F2-REV-06", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    acquireAttendanceDayLockMock.mockResolvedValue(undefined);
    writeAuditLogMock.mockResolvedValue(undefined);
    getGroupShiftStartTimesForDateInTxMock.mockResolvedValue([]);
    requireSessionMock.mockResolvedValue({ user: { id: "u-1" } });
    getAttendanceAccessMock.mockResolvedValue({
      userId: "u-1",
      isActive: true,
      canManageLegacyAbsensiConfig: false,
    });
    requireExplicitCapabilityMock.mockResolvedValue({ user: { id: "admin-1" } });
    requirePermissionMock.mockResolvedValue({ user: { id: "admin-1" } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("F2-REV-01: clockIn, clockOut, and assignAttendanceGroupMembership strictly use server time and ignore any extra caller-supplied options.now", async () => {
    vi.useFakeTimers();
    // Server time: 2026-12-10 09:15 WIB = 2026-12-10T02:15:00.000Z (terlambat 15 menit dari 09:00)
    vi.setSystemTime(new Date("2026-12-10T02:15:00.000Z"));

    const scheduleToday = makeScheduledShift("2026-12-10");
    resolveAttendanceScheduleMock.mockImplementation(async (_uid: string, d: string) =>
      d === "2026-12-10" ? scheduleToday : { ...scheduleToday, workDate: d, state: "off", startsAt: null, endsAt: null, clockInWindowStart: null, clockInWindowEnd: null, clockOutWindowEnd: null },
    );
    ensureAttendanceDaySnapshotMock.mockResolvedValue({
      snapshotId: "snap-rev01",
      schedule: scheduleToday,
    });

    const storedRows: Array<{
      id: string;
      tanggal: string;
      jamMasuk: Date | null;
      jamPulang: Date | null;
      keterlambatanMenit: number;
      modeKerja: "wfo";
      attendanceSnapshotId: string | null;
    }> = [];

    resolveEffectiveAttendanceMock.mockImplementation(async () => ({
      userId: "u-1",
      workDate: "2026-12-10",
      schedule: scheduleToday,
      checkIn: storedRows[0]?.jamMasuk
        ? { at: storedRows[0].jamMasuk, source: "arka", evidenceId: storedRows[0].id }
        : { at: null, source: null, evidenceId: null },
      checkOut: storedRows[0]?.jamPulang
        ? { at: storedRows[0].jamPulang, source: "arka", evidenceId: storedRows[0].id }
        : { at: null, source: null, evidenceId: null },
      status: storedRows[0] ? "terlambat" : null,
      modeKerja: "wfo",
      lateMinutes: storedRows[0]?.keterlambatanMenit ?? 0,
      jarakMasukMeter: null,
      jarakPulangMeter: null,
      catatan: null,
      conflictReason: null,
      arkaRecordId: storedRows[0]?.id ?? null,
    }));

    dbMock.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: () => ({
          from: (table: unknown) => ({
            where: () => ({
              limit: () => {
                if (table === users) return Promise.resolve([{ id: "u-1", isActive: true }]);
                if (table === absensiKaryawan) return Promise.resolve(storedRows[0] ? [storedRows[0]] : []);
                return Promise.resolve([]);
              },
            }),
          }),
        }),
        insert: () => ({
          values: (val: Record<string, unknown>) => {
            storedRows.push({
              id: String(val.id),
              tanggal: String(val.tanggal),
              jamMasuk: val.jamMasuk as Date,
              jamPulang: null,
              keterlambatanMenit: Number(val.keterlambatanMenit ?? 0),
              modeKerja: "wfo",
              attendanceSnapshotId: String(val.attendanceSnapshotId ?? ""),
            });
            return Promise.resolve([]);
          },
        }),
        update: () => ({
          set: (patch: Record<string, unknown>) => ({
            where: () => {
              if (storedRows[0] && patch.jamPulang) {
                storedRows[0].jamPulang = patch.jamPulang as Date;
              }
              return Promise.resolve([]);
            },
          }),
        }),
      };
      return cb(tx);
    });

    // Pemanggil mencoba menyisipkan options.now palsu (08:00 WIB) -> harus diabaikan!
    const spoofedClockIn = await (
      clockIn as unknown as (i: unknown, extra: unknown) => Promise<{ ok: boolean; data?: { jamMasuk: string; keterlambatanMenit: number } }>
    )({ modeKerja: "wfo" }, { now: new Date("2026-12-10T01:00:00.000Z") });

    expect(spoofedClockIn.ok).toBe(true);
    expect(spoofedClockIn.data?.jamMasuk).toBe("2026-12-10T02:15:00.000Z");
    expect(spoofedClockIn.data?.keterlambatanMenit).toBe(15);

    // Server time maju ke 17:30 WIB (10:30Z); pemanggil coba spoof ke 18:30 WIB (11:30Z)
    vi.setSystemTime(new Date("2026-12-10T10:30:00.000Z"));
    const spoofedClockOut = await (
      clockOut as unknown as (i: unknown, extra: unknown) => Promise<{ ok: boolean; data?: { jamPulang: string } }>
    )({}, { now: new Date("2026-12-10T11:30:00.000Z") });
    expect(spoofedClockOut.ok).toBe(true);
    expect(spoofedClockOut.data?.jamPulang).toBe("2026-12-10T10:30:00.000Z");

    // Mutasi jadwal juga mengabaikan options.now palsu (hari ini 2026-12-10 ditolak meski caller spoof ke 2026-12-08)
    const spoofedAssign = await (
      assignAttendanceGroupMembership as unknown as (i: unknown, extra: unknown) => Promise<{ ok: boolean; error?: string }>
    )(
      { userId: "u-1", groupId: "grp-1", effectiveFrom: "2026-12-10" },
      { now: new Date("2026-12-08T01:00:00.000Z") },
    );
    expect(spoofedAssign.ok).toBe(false);
    expect(spoofedAssign.error).toContain("besok WIB");
  });

  it("F2-REV-02: prevents extending closed membership across boundary A/B, serializes end vs assign via user lock, and prevents seed overlap for already-enrolled users", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T02:00:00.000Z")); // 09:00 WIB

    const memberships = [
      { id: "mem-A", userId: "u-1", groupId: "grp-A", effectiveFrom: "2026-12-01", effectiveTo: "2026-12-15" as string | null },
      { id: "mem-B", userId: "u-1", groupId: "grp-B", effectiveFrom: "2026-12-15", effectiveTo: null as string | null },
    ];
    let userLockCalls = 0;

    let txQueue = Promise.resolve<unknown>(undefined);
    dbMock.transaction.mockImplementation((cb: (tx: unknown) => Promise<unknown>) => {
      const run = txQueue.then(async () => {
        const tx = {
          select: () => ({
            from: (table: unknown) => ({
              where: () => {
                if (table === users) {
                  const lock = () => {
                    userLockCalls += 1;
                    return Promise.resolve([{ id: "u-1", isActive: true }]);
                  };
                  return { for: lock, orderBy: () => ({ for: lock }) };
                }
                if (table === attendanceGroups) {
                  return { limit: () => Promise.resolve([{ id: "grp-C", archivedAt: null }]) };
                }
                if (table === attendanceDaySnapshots) {
                  return { limit: () => Promise.resolve([]) };
                }
                if (table === attendanceGroupMemberships) {
                  return Object.assign(Promise.resolve(memberships.map((m) => ({ ...m }))), {
                    limit: () => Promise.resolve([memberships[0]!]),
                    orderBy: () => Promise.resolve(memberships.map((m) => ({ ...m }))),
                  });
                }
                return { limit: () => Promise.resolve([]) };
              },
            }),
          }),
          insert: () => ({
            values: (val: Record<string, unknown>) => {
              memberships.push({
                id: String(val.id),
                userId: String(val.userId),
                groupId: String(val.groupId),
                effectiveFrom: String(val.effectiveFrom),
                effectiveTo: (val.effectiveTo as string | null) ?? null,
              });
              return Promise.resolve([]);
            },
          }),
          update: () => ({
            set: (patch: Record<string, unknown>) => ({
              where: () => {
                const open = memberships.find((m) => m.effectiveTo === null);
                if (open && patch.effectiveTo) {
                  open.effectiveTo = String(patch.effectiveTo);
                }
                return Promise.resolve([]);
              },
            }),
          }),
        };
        return cb(tx);
      });
      txQueue = run.catch(() => undefined);
      return run;
    });

    // 1. Geser effectiveTo A dari 2026-12-15 ke 2026-12-20 (melewati awal B) -> DITOLAK!
    const extendRes = await endAttendanceGroupMembership({
      membershipId: "mem-A",
      effectiveTo: "2026-12-20",
    });
    expect(extendRes.ok).toBe(false);
    expect(userLockCalls).toBe(1);

    // 2. End mem-B pada 2026-12-20 dan Assign grp-C mulai 2026-12-18 secara paralel -> terserialisasi via lock user, 0 overlap!
    const [rEnd, rAssign] = await Promise.all([
      endAttendanceGroupMembership({
        membershipId: "mem-B",
        effectiveTo: "2026-12-20",
      }),
      assignAttendanceGroupMembership({
        userId: "u-1",
        groupId: "grp-C",
        effectiveFrom: "2026-12-18",
      }),
    ]);
    // Pertama (end mem-B -> 2026-12-20) lulus, kedua (assign mulai 2026-12-18 bertumpuk [15,20)) ditolak!
    expect(rEnd.ok).toBe(true);
    expect(rAssign.ok).toBe(false);
    expect(userLockCalls).toBe(3);

    // 3. Seed ulang dengan pegawai yang sudah punya grup aktif -> skip tanpa membuat overlap!
    const seedStore = {
      locations: [{ id: 1, namaLokasi: "Kantor IAI Wilayah DKI Jakarta", lat: -6.2088, lng: 106.8456, radiusMeter: 150, isActive: true }],
      memberships: [
        { id: "mem-custom-1", userId: "u-existing-grp", groupId: "grp-custom", effectiveFrom: "2026-12-01", effectiveTo: null as string | null },
      ],
    };
    let membershipSelectIdx = 0;
    const fakeSeedExec = {
      select: () => ({
        from: (table: unknown) => {
          if (table === absensiConfig) return { limit: () => Promise.resolve([]) };
          if (table === absensiLocations) return { orderBy: () => Promise.resolve(seedStore.locations) };
          if (table === nationalHolidays || table === cutiBersama) return Promise.resolve([]);
          if (table === users) {
            return {
              where: () => ({
                for: () => Promise.resolve([{ id: "u" }]),
              }),
            };
          }
          if (table === attendanceGroupMemberships) {
            return {
              where: () => {
                // dipanggil per user (terurut: u-existing-grp dulu, lalu u-fresh)
                const isExisting = membershipSelectIdx++ % 2 === 0;
                return Promise.resolve(
                  isExisting
                    ? seedStore.memberships.filter((m) => m.userId === "u-existing-grp")
                    : seedStore.memberships.filter((m) => m.userId === "u-fresh"),
                );
              },
            };
          }
          return Promise.resolve([]);
        },
      }),
      insert: (table: unknown) => ({
        values: (raw: unknown) => ({
          onConflictDoNothing: () => {
            if (table === attendanceGroupMemberships) {
              const items = Array.isArray(raw) ? raw : [raw];
              for (const item of items as Array<Record<string, unknown>>) {
                if (!seedStore.memberships.some((m) => m.id === item.id)) {
                  seedStore.memberships.push({
                    id: String(item.id),
                    userId: String(item.userId),
                    groupId: String(item.groupId),
                    effectiveFrom: String(item.effectiveFrom),
                    effectiveTo: (item.effectiveTo as string | null) ?? null,
                  });
                }
              }
            }
            return Promise.resolve([]);
          },
        }),
      }),
    };

    const seedRes = await seedAttendanceManagement(fakeSeedExec as never, {
      effectiveFrom: "2026-12-15",
      pilotUserIds: ["u-existing-grp", "u-fresh"],
      now: new Date("2026-12-10T02:00:00.000Z"),
    });
    expect(seedRes.skippedOverlapUserIds).toEqual(["u-existing-grp"]);
    expect(seedRes.enrolledPilotCount).toBe(1);
    expect(
      seedStore.memberships.filter((m) => m.userId === "u-existing-grp"),
    ).toHaveLength(1);
    expect(
      seedStore.memberships.filter((m) => m.userId === "u-fresh"),
    ).toHaveLength(1);
  });

  it("F2-REV-03: enforces 20:00 WIB cutoff for tomorrow 00:00 shift (with and without snapshot) on membership assign/end and group holiday upsert/delete", async () => {
    vi.useFakeTimers();
    // Grup mempunyai shift mulai 00:00 WIB besok (2026-12-11) -> window buka 2026-12-10 20:00 WIB (13:00Z)
    getGroupShiftStartTimesForDateInTxMock.mockResolvedValue(["00:00"]);

    let hasSnapshot = false;

    const setupTx = () => {
      dbMock.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          select: () => ({
            from: (table: unknown) => ({
              where: () => {
                if (table === users) {
                  {
                  const lock = () => Promise.resolve([{ id: "u-1", isActive: true }]);
                  return { for: lock, orderBy: () => ({ for: lock }) };
                }
                }
                if (table === attendanceGroups) {
                  return {
                    limit: () => Promise.resolve([{ id: "grp-mid", archivedAt: null }]),
                    for: () => Promise.resolve([{ id: "grp-mid", archivedAt: null }]),
                  };
                }
                if (table === attendanceGroupMemberships) {
                  const row = {
                    id: "mem-1",
                    userId: "u-1",
                    groupId: "grp-mid",
                    effectiveFrom: "2026-12-01",
                    effectiveTo: null,
                  };
                  return Object.assign(Promise.resolve([row]), {
                    limit: () => Promise.resolve([row]),
                    orderBy: () => Promise.resolve([row]),
                  });
                }
                if (table === attendanceDaySnapshots) {
                  // Kode kini membaca snapshot sebagai daftar (tanpa .limit) dan menyertakan userId.
                  const rows = hasSnapshot ? [{ userId: "u-1", workDate: "2026-12-11" }] : [];
                  return Object.assign(Promise.resolve(rows), {
                    limit: () => Promise.resolve(rows),
                  });
                }
                return { limit: () => Promise.resolve([]) };
              },
            }),
          }),
          insert: () => ({
            values: () =>
              Object.assign(Promise.resolve([]), {
                onConflictDoUpdate: () => Promise.resolve([]),
              }),
          }),
          update: () => ({ set: () => ({ where: () => Promise.resolve([]) }) }),
          delete: () => ({ where: () => Promise.resolve([]) }),
        };
        return cb(tx);
      });
    };

    setupTx();

    // 1. Pukul 19:59 WIB (12:59Z) TANPA snapshot -> keempat mutasi DIIZINKAN & memanggil day lock
    vi.setSystemTime(new Date("2026-12-10T12:59:00.000Z"));
    hasSnapshot = false;
    expect(
      (await assignAttendanceGroupMembership({ userId: "u-1", groupId: "grp-mid", effectiveFrom: "2026-12-11" })).ok,
    ).toBe(true);
    expect(
      (await endAttendanceGroupMembership({ membershipId: "mem-1", effectiveTo: "2026-12-11" })).ok,
    ).toBe(true);
    expect(
      (await upsertAttendanceGroupHoliday({ groupId: "grp-mid", workDate: "2026-12-11", kind: "off", label: "Libur" })).ok,
    ).toBe(true);
    expect(
      (await deleteAttendanceGroupHoliday({ groupId: "grp-mid", workDate: "2026-12-11" })).ok,
    ).toBe(true);
    expect(acquireAttendanceDayLockMock).toHaveBeenCalledTimes(4);

    // 2. Pukul 20:00 WIB (13:00Z) TANPA snapshot -> window shift 00:00 besok sudah buka -> SEMUA DITOLAK!
    vi.setSystemTime(new Date("2026-12-10T13:00:00.000Z"));
    hasSnapshot = false;
    expect(
      (await assignAttendanceGroupMembership({ userId: "u-1", groupId: "grp-mid", effectiveFrom: "2026-12-11" })).ok,
    ).toBe(false);
    expect(
      (await endAttendanceGroupMembership({ membershipId: "mem-1", effectiveTo: "2026-12-11" })).ok,
    ).toBe(false);
    expect(
      (await upsertAttendanceGroupHoliday({ groupId: "grp-mid", workDate: "2026-12-11", kind: "off", label: "Libur" })).ok,
    ).toBe(false);
    expect(
      (await deleteAttendanceGroupHoliday({ groupId: "grp-mid", workDate: "2026-12-11" })).ok,
    ).toBe(false);

    // 3. Pukul 19:59 WIB (12:59Z) DENGAN snapshot sudah ada -> SEMUA DITOLAK!
    vi.setSystemTime(new Date("2026-12-10T12:59:00.000Z"));
    hasSnapshot = true;
    expect(
      (await assignAttendanceGroupMembership({ userId: "u-1", groupId: "grp-mid", effectiveFrom: "2026-12-11" })).ok,
    ).toBe(false);
    expect(
      (await endAttendanceGroupMembership({ membershipId: "mem-1", effectiveTo: "2026-12-11" })).ok,
    ).toBe(false);
    expect(
      (await upsertAttendanceGroupHoliday({ groupId: "grp-mid", workDate: "2026-12-11", kind: "off", label: "Libur" })).ok,
    ).toBe(false);
    expect(
      (await deleteAttendanceGroupHoliday({ groupId: "grp-mid", workDate: "2026-12-11" })).ok,
    ).toBe(false);
  });

  it("F2-REV-04: preserves legacy clockIn/clockOut when rollout is off / outside pilot (even with open yesterday row or today manual row), while still allowing verified cutover close", async () => {
    vi.useFakeTimers();
    // Pagi hari 2026-12-10 08:30 WIB = 01:30Z
    vi.setSystemTime(new Date("2026-12-10T01:30:00.000Z"));

    const dbRows: Array<{
      id: string;
      userId: string;
      tanggal: string;
      sumber: "arka" | "manual";
      jamMasuk: Date | null;
      jamPulang: Date | null;
      status: string;
      modeKerja: "wfo" | "wfh" | "dinas_luar";
      keterlambatanMenit: number;
      jarakMasukMeter: number | null;
      jarakPulangMeter: number | null;
      catatan: string | null;
      attendanceSnapshotId: string | null;
    }> = [
      // Baris ARKA kemarin masih terbuka (< 24 jam)
      {
        id: "legacy-yest-open",
        userId: "u-1",
        tanggal: "2026-12-09",
        sumber: "arka",
        jamMasuk: new Date("2026-12-09T02:00:00.000Z"),
        jamPulang: null,
        status: "hadir",
        modeKerja: "wfo",
        keterlambatanMenit: 0,
        jarakMasukMeter: 10,
        jarakPulangMeter: null,
        catatan: null,
        attendanceSnapshotId: null,
      },
      // Baris manual lokal hari ini (tidak boleh menghalangi clockIn legacy!)
      {
        id: "manual-today",
        userId: "u-1",
        tanggal: "2026-12-10",
        sumber: "manual",
        jamMasuk: new Date("2026-12-10T01:00:00.000Z"),
        jamPulang: null,
        status: "hadir",
        modeKerja: "wfo",
        keterlambatanMenit: 0,
        jarakMasukMeter: null,
        jarakPulangMeter: null,
        catatan: "Manual HR",
        attendanceSnapshotId: null,
      },
    ];

    // Helper mock sederhana yang membaca `absensiKaryawan` khusus sumber='arka' per tanggal
    let requestedDateForArka: string = "2026-12-10";
    const makeExec = () => ({
      select: () => ({
        from: (table: unknown) => {
          if (table === absensiConfig) {
            return {
              limit: () =>
                Promise.resolve([
                  {
                    id: 1,
                    namaLokasi: "Kantor Demo",
                    officeLat: -6.2088,
                    officeLng: 106.8456,
                    radiusMeter: 150,
                    wajibGpsWfo: false,
                    weekdayJamMasuk: "09:00",
                    weekdayJamPulang: "18:00",
                    weekendJamMasuk: "09:00",
                    weekendJamPulang: "17:00",
                    toleransiTerlambatMenit: 0,
                  },
                ]),
            };
          }
          if (table === absensiLocations) {
            return { orderBy: () => Promise.resolve([]) };
          }
          return {
            where: () => ({
              limit: () => {
                if (table === users) return Promise.resolve([{ id: "u-1", isActive: true }]);
                if (table === absensiKaryawan) {
                  const found = dbRows.find(
                    (r) => r.sumber === "arka" && r.tanggal === requestedDateForArka,
                  );
                  return Promise.resolve(found ? [found] : []);
                }
                return Promise.resolve([]);
              },
            }),
          };
        },
      }),
      insert: () => ({
        values: (val: Record<string, unknown>) => {
          dbRows.push({
            id: String(val.id),
            userId: "u-1",
            tanggal: String(val.tanggal),
            sumber: "arka",
            jamMasuk: val.jamMasuk as Date,
            jamPulang: null,
            status: String(val.status),
            modeKerja: "wfo",
            keterlambatanMenit: Number(val.keterlambatanMenit ?? 0),
            jarakMasukMeter: null,
            jarakPulangMeter: null,
            catatan: null,
            attendanceSnapshotId: null,
          });
          return Promise.resolve([]);
        },
      }),
      update: () => ({
        set: (patch: Record<string, unknown>) => ({
          where: () => {
            const target = dbRows.find(
              (r) => r.sumber === "arka" && r.tanggal === requestedDateForArka,
            );
            if (target && patch.jamPulang) {
              target.jamPulang = patch.jamPulang as Date;
            }
            return Promise.resolve([]);
          },
        }),
      }),
    });

    dbMock.select.mockImplementation(() => makeExec().select());
    dbMock.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb(makeExec()),
    );

    // 1. Rollout OFF / di luar pilot -> semua hari = legacy
    resolveAttendanceScheduleMock.mockImplementation(async (_uid: string, d: string) =>
      makeLegacySchedule(d),
    );
    requestedDateForArka = "2026-12-10";

    // Clock Out sebelum Clock In ARKA ditolak meski ada baris manual lokal hari ini
    const badLegacyOut = await clockOut({});
    expect(badLegacyOut.ok).toBe(false);

    // Clock In hari ini LULUS pada 2026-12-10 (tidak terblokir baris kemarin maupun manual lokal)
    const legacyIn = await clockIn({ modeKerja: "wfo" });
    expect(legacyIn.ok).toBe(true);
    if (legacyIn.ok) {
      expect(legacyIn.data.workDate).toBe("2026-12-10");
    }

    // 2. Cutover sungguhan: kemarin legacy (terbuka tanpa snapshot), hari ini managed (`scheduled`), belum ada ARKA hari ini
    dbRows.splice(
      dbRows.findIndex((r) => r.tanggal === "2026-12-10" && r.sumber === "arka"),
      1,
    );
    resolveAttendanceScheduleMock.mockImplementation(async (_uid: string, d: string) =>
      d === "2026-12-09" ? makeLegacySchedule(d) : makeScheduledShift(d),
    );

    // `getLegacyArkaRow` dipanggil dulu untuk todayWib (kosong), lalu yesterdayWib (open legacy row)
    let arkaCallSeq = 0;
    const makeCutoverExec = () => ({
      ...makeExec(),
      select: () => ({
        from: (table: unknown) => {
          if (table === absensiConfig || table === absensiLocations) {
            return makeExec().select().from(table);
          }
          return {
            where: () => ({
              limit: () => {
                if (table === users) return Promise.resolve([{ id: "u-1", isActive: true }]);
                if (table === absensiKaryawan) {
                  // Urutan query di cutover: todayWib (kosong) -> yesterdayWib (open legacy) -> targetWorkDate yesterdayWib
                  const isTodayCheck = arkaCallSeq % 3 === 0;
                  arkaCallSeq += 1;
                  const target = isTodayCheck
                    ? undefined
                    : dbRows.find((r) => r.id === "legacy-yest-open");
                  return Promise.resolve(target ? [target] : []);
                }
                return Promise.resolve([]);
              },
            }),
          };
        },
      }),
      update: () => ({
        set: (patch: Record<string, unknown>) => ({
          where: () => {
            const row = dbRows.find((r) => r.id === "legacy-yest-open");
            if (row && patch.jamPulang) row.jamPulang = patch.jamPulang as Date;
            return Promise.resolve([]);
          },
        }),
      }),
    });

    dbMock.select.mockImplementation(() => makeCutoverExec().select());
    dbMock.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb(makeCutoverExec()),
    );

    const statusDuringCutover = await getTodayClockStatus();
    expect(statusDuringCutover?.tanggal).toBe("2026-12-09");
    expect(statusDuringCutover?.managed?.canClockOut).toBe(true);
    expect(statusDuringCutover?.managed?.canClockIn).toBe(false);

    arkaCallSeq = 0;
    const cutoverOut = await clockOut({});
    expect(cutoverOut.ok).toBe(true);
    if (cutoverOut.ok) {
      expect(cutoverOut.data.workDate).toBe("2026-12-09");
    }
    expect(dbRows.find((r) => r.id === "legacy-yest-open")?.jamPulang).toBeTruthy();
  });

  it("F2-REV-05: deletePegawai blocks cleanly when user has attendance_day_snapshots or raw attendance referencing snapshot, and succeeds cleanly when user has no snapshot", async () => {
    const runDeleteScenario = async (cfg: {
      snapshotCount: number;
      linkedRawCount: number;
    }) => {
      const deletedTables: unknown[] = [];

      dbMock.select.mockImplementation(() => ({
        from: (table: unknown) => ({
          where: () => {
            if (table === users) {
              return Promise.resolve([
                { id: "u-del-1", namaLengkap: "Pegawai Uji", email: "uji@demo.local" },
              ]);
            }
            if (table === pejabatPenandatangan) {
              return { limit: () => Promise.resolve([]) };
            }
            if (table === disposisi || table === suratKeluar) {
              return Promise.resolve([{ count: 0 }]);
            }
            if (table === attendanceDaySnapshots) {
              return Promise.resolve([{ count: cfg.snapshotCount }]);
            }
            if (table === absensiKaryawan) {
              return Promise.resolve([{ count: cfg.linkedRawCount }]);
            }
            return Promise.resolve([]);
          },
        }),
      }));

      dbMock.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          select: () => ({
            from: (table: unknown) => ({
              where: () => {
                if (table === users) {
                  return { for: () => Promise.resolve([{ id: "u-del-1" }]) };
                }
                if (table === attendanceDaySnapshots) {
                  return {
                    limit: () =>
                      Promise.resolve(cfg.snapshotCount > 0 ? [{ id: "snap-1" }] : []),
                  };
                }
                if (table === absensiKaryawan) {
                  return {
                    limit: () =>
                      Promise.resolve(cfg.linkedRawCount > 0 ? [{ id: "abs-1" }] : []),
                  };
                }
                return Promise.resolve([]);
              },
            }),
          }),
          delete: (table: unknown) => ({
            where: () => {
              deletedTables.push(table);
              return Promise.resolve([]);
            },
          }),
          update: () => ({ set: () => ({ where: () => Promise.resolve([]) }) }),
        };
        return cb(tx);
      });

      const res = await deletePegawai({ id: "u-del-1" });
      return { res, deletedTables };
    };

    // 1. Pegawai dengan snapshot + raw attendance merujuk snapshot -> DIBLOKIR bersih, tidak menyentuh DELETE users
    const blocked = await runDeleteScenario({ snapshotCount: 2, linkedRawCount: 2 });
    expect(blocked.res.ok).toBe(false);
    if (!blocked.res.ok) {
      expect(blocked.res.error).toContain("snapshot absensi");
      expect(blocked.res.error).toContain("Nonaktifkan Pegawai");
    }
    expect(blocked.deletedTables).toHaveLength(0);

    // 2. Pegawai tanpa snapshot (meski punya membership/roster) -> LULUS dan membersihkan roster + membership sebelum users
    const allowed = await runDeleteScenario({ snapshotCount: 0, linkedRawCount: 0 });
    expect(allowed.res.ok).toBe(true);
    expect(allowed.deletedTables).toContain(attendanceRosterDays);
    expect(allowed.deletedTables).toContain(attendanceGroupMemberships);
    expect(allowed.deletedTables).toContain(users);
  });

  it("F2-REV-06: listEffectiveAttendance pre-filters candidate users and early-exits chunk resolution when includeStats=false, while getEffectiveAttendanceStats computes aggregates separately", async () => {
    getAttendanceAccessMock.mockResolvedValue({
      userId: "sa-1",
      isActive: true,
      isSuperAdmin: true,
      canViewAbsensi: true,
      canManageAttendanceGroups: true,
      canViewAllAttendanceReport: true,
      canManageLegacyAbsensiConfig: true,
    });

    // 45 kandidat user (3 chunk @ 20 user)
    const candidateUsers = Array.from({ length: 45 }, (_, idx) => ({
      id: `u-${String(idx + 1).padStart(2, "0")}`,
      namaLengkap: `Pegawai ${String(idx + 1).padStart(2, "0")}`,
    }));

    dbMock.select.mockImplementation(() => ({
      from: (table: unknown) => ({
        where: () => {
          if (table === attendanceGroupMemberships) {
            return Promise.resolve(candidateUsers.map((u) => ({ userId: u.id })));
          }
          if (
            table === attendanceDaySnapshots ||
            table === absensiKaryawan ||
            table === pengajuanCuti
          ) {
            return Promise.resolve([]);
          }
          return {
            orderBy: () => Promise.resolve(candidateUsers),
          };
        },
      }),
    }));

    resolveEffectiveAttendanceBatchMock.mockImplementation(
      async ({ userIds }: { userIds: string[] }) =>
        userIds.map((uid) => ({
          userId: uid,
          workDate: "2026-12-10",
          schedule: makeScheduledShift("2026-12-10"),
          checkIn: { at: new Date("2026-12-10T02:00:00.000Z"), source: "arka", evidenceId: `a-${uid}` },
          checkOut: { at: new Date("2026-12-10T11:00:00.000Z"), source: "arka", evidenceId: `a-${uid}` },
          status: "hadir",
          modeKerja: "wfo",
          lateMinutes: 0,
          jarakMasukMeter: 10,
          jarakPulangMeter: 10,
          catatan: null,
          conflictReason: null,
          arkaRecordId: `a-${uid}`,
        })),
    );

    // 1. Paginasi hemat (includeStats: false, page 1, pageSize 10) -> hanya 1 chunk (20 user), berhenti lebih awal tanpa resolve 45 user!
    const page1 = await listEffectiveAttendance({
      scope: "all",
      from: "2026-12-10",
      to: "2026-12-10",
      page: 1,
      pageSize: 10,
      includeStats: false,
    });
    expect(page1.rows).toHaveLength(10);
    expect(page1.hasMore).toBe(true);
    expect(page1.stats).toBeNull();
    expect(resolveEffectiveAttendanceBatchMock).toHaveBeenCalledTimes(1);

    // 2. Agregat terpisah via getEffectiveAttendanceStats menghitung seluruh 45 kandidat (3 chunk)
    resolveEffectiveAttendanceBatchMock.mockClear();
    const stats = await getEffectiveAttendanceStats({
      scope: "all",
      from: "2026-12-10",
      to: "2026-12-10",
    });
    expect(stats.total).toBe(45);
    expect(stats.hadir).toBe(45);
    expect(resolveEffectiveAttendanceBatchMock).toHaveBeenCalledTimes(3);
  });

  it("F2-REV-07: selects tomorrow managed 00:00 shift at 20:00 WIB on first cutover night when today has no open legacy row, while still closing an open today legacy row first", async () => {
    vi.useFakeTimers();
    // 2026-12-10 20:00 WIB = 2026-12-10T13:00:00.000Z
    vi.setSystemTime(new Date("2026-12-10T13:00:00.000Z"));

    const tomorrowMidnightShift = makeScheduledShift("2026-12-11", {
      startTime: "00:00",
      endTime: "08:00",
      endDayOffset: 0,
      requireWfoGps: false,
    });

    resolveAttendanceScheduleMock.mockImplementation(async (_uid: string, d: string) =>
      d === "2026-12-11" ? tomorrowMidnightShift : makeLegacySchedule(d),
    );
    ensureAttendanceDaySnapshotMock.mockResolvedValue({
      snapshotId: "snap-cutover-mid",
      schedule: tomorrowMidnightShift,
    });

    const rows: Array<{
      id: string;
      tanggal: string;
      sumber: "arka";
      jamMasuk: Date | null;
      jamPulang: Date | null;
      status: string;
      modeKerja: "wfo";
      keterlambatanMenit: number;
      jarakMasukMeter: number | null;
      jarakPulangMeter: number | null;
      catatan: string | null;
      attendanceSnapshotId: string | null;
    }> = [];

    resolveEffectiveAttendanceMock.mockImplementation(async (_uid: string, d: string) => {
      const found = rows.find((r) => r.tanggal === d) ?? null;
      return {
        userId: "u-1",
        workDate: d,
        schedule: d === "2026-12-11" ? tomorrowMidnightShift : makeLegacySchedule(d),
        checkIn: found?.jamMasuk
          ? { at: found.jamMasuk, source: "arka", evidenceId: found.id }
          : { at: null, source: null, evidenceId: null },
        checkOut: found?.jamPulang
          ? { at: found.jamPulang, source: "arka", evidenceId: found.id }
          : { at: null, source: null, evidenceId: null },
        status: found ? "hadir" : null,
        modeKerja: "wfo",
        lateMinutes: 0,
        jarakMasukMeter: null,
        jarakPulangMeter: null,
        catatan: null,
        conflictReason: null,
        arkaRecordId: found?.id ?? null,
      };
    });

    let activeQueryDate = "2026-12-10";
    const makeExec = () => ({
      select: () => ({
        from: (table: unknown) => {
          if (table === absensiConfig) {
            return {
              limit: () =>
                Promise.resolve([
                  {
                    id: 1,
                    namaLokasi: "Kantor Demo",
                    officeLat: -6.2088,
                    officeLng: 106.8456,
                    radiusMeter: 150,
                    wajibGpsWfo: false,
                    weekdayJamMasuk: "09:00",
                    weekdayJamPulang: "18:00",
                    weekendJamMasuk: "09:00",
                    weekendJamPulang: "17:00",
                    toleransiTerlambatMenit: 0,
                  },
                ]),
            };
          }
          if (table === absensiLocations) return { orderBy: () => Promise.resolve([]) };
          if (table === pengajuanPenugasan || table === attendancePenugasanSessions) {
            const empty = Promise.resolve([] as never[]);
            const builder = {
              where: () => builder,
              orderBy: () => empty,
              limit: () => empty,
              then: (resolve: (value: never[]) => unknown) => empty.then(resolve),
            };
            return builder;
          }
          return {
            where: () => ({
              limit: () => {
                if (table === users) return Promise.resolve([{ id: "u-1", isActive: true }]);
                if (table === absensiKaryawan) {
                  const found = rows.find((r) => r.tanggal === activeQueryDate);
                  return Promise.resolve(found ? [found] : []);
                }
                return Promise.resolve([]);
              },
            }),
          };
        },
      }),
      insert: () => ({
        values: (val: Record<string, unknown>) => {
          rows.push({
            id: String(val.id),
            tanggal: String(val.tanggal),
            sumber: "arka",
            jamMasuk: val.jamMasuk as Date,
            jamPulang: null,
            status: String(val.status),
            modeKerja: "wfo",
            keterlambatanMenit: 0,
            jarakMasukMeter: null,
            jarakPulangMeter: null,
            catatan: null,
            attendanceSnapshotId: (val.attendanceSnapshotId as string | null) ?? null,
          });
          return Promise.resolve([]);
        },
      }),
      update: () => ({
        set: (patch: Record<string, unknown>) => ({
          where: () => {
            const target = rows.find((r) => r.tanggal === activeQueryDate);
            if (target && patch.jamPulang) target.jamPulang = patch.jamPulang as Date;
            return Promise.resolve([]);
          },
        }),
      }),
    });

    dbMock.select.mockImplementation(() => makeExec().select());
    dbMock.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb(makeExec()),
    );

    // 1. Jika masih ada row legacy terbuka pada 2026-12-10 -> prioritaskan clock-out legacy dulu
    rows.push({
      id: "legacy-open-today",
      tanggal: "2026-12-10",
      sumber: "arka",
      jamMasuk: new Date("2026-12-10T02:00:00.000Z"),
      jamPulang: null,
      status: "hadir",
      modeKerja: "wfo",
      keterlambatanMenit: 0,
      jarakMasukMeter: null,
      jarakPulangMeter: null,
      catatan: null,
      attendanceSnapshotId: null,
    });
    activeQueryDate = "2026-12-10";
    const statusBeforeClose = await getTodayClockStatus();
    expect(statusBeforeClose?.tanggal).toBe("2026-12-10");
    expect(statusBeforeClose?.managed?.canClockOut).toBe(true);
    expect(statusBeforeClose?.managed?.canClockIn).toBe(false);

    const closedToday = await clockOut({});
    expect(closedToday.ok).toBe(true);
    expect(rows[0]?.jamPulang).toBeTruthy();

    // 2. Setelah legacy hari ini ditutup -> pada pukul 20:00 WIB langsung memilih shift managed 2026-12-11 (00:00 WIB)!
    const statusAfterClose = await getTodayClockStatus();
    expect(statusAfterClose?.tanggal).toBe("2026-12-11");
    expect(statusAfterClose?.managed?.isManaged).toBe(true);
    expect(statusAfterClose?.managed?.canClockIn).toBe(true);

    // Pada `clockIn` untuk 2026-12-11: query pertama cek legacy 2026-12-10 (sudah ditutup),
    // query kedua cek existingArka untuk 2026-12-11 (kosong -> insert baris baru dengan snapshotId!)
    let arkaSelectSeq = 0;
    const makeClockInTomorrowExec = () => ({
      ...makeExec(),
      select: () => ({
        from: (table: unknown) => {
          if (table === absensiConfig || table === absensiLocations) {
            return makeExec().select().from(table);
          }
          return {
            where: () => ({
              limit: () => {
                if (table === users) return Promise.resolve([{ id: "u-1", isActive: true }]);
                if (table === absensiKaryawan) {
                  const seq = arkaSelectSeq++;
                  const targetDate = seq === 0 ? "2026-12-10" : "2026-12-11";
                  const found = rows.find((r) => r.tanggal === targetDate);
                  return Promise.resolve(found ? [found] : []);
                }
                return Promise.resolve([]);
              },
            }),
          };
        },
      }),
    });
    dbMock.transaction.mockImplementationOnce(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb(makeClockInTomorrowExec()),
    );

    const ciTomorrow = await clockIn({ modeKerja: "wfo" });
    expect(ciTomorrow.ok).toBe(true);
    if (ciTomorrow.ok) {
      expect(ciTomorrow.data.workDate).toBe("2026-12-11");
    }
    const managedRow = rows.find((r) => r.tanggal === "2026-12-11");
    expect(managedRow?.attendanceSnapshotId).toBe("snap-cutover-mid");
  });

  it("F2-REV-08: re-validates cutoff using fresh server time AFTER acquiring locks so mutations waiting across 20:00 WIB cutoff are rejected with zero writes", async () => {
    vi.useFakeTimers();
    getGroupShiftStartTimesForDateInTxMock.mockResolvedValue(["00:00"]);

    let writeCount = 0;

    // Simulasikan menunggu lock selama 2 detik melewati cutoff 20:00:00 WIB (13:00:00Z)
    acquireAttendanceDayLockMock.mockImplementation(async () => {
      vi.advanceTimersByTime(2000);
    });

    dbMock.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: () => ({
          from: (table: unknown) => ({
            innerJoin: () => ({
              where: () => Promise.resolve([]),
            }),
            where: () => {
              if (table === users) {
                {
                  const lock = () => Promise.resolve([{ id: "u-1", isActive: true }]);
                  return { for: lock, orderBy: () => ({ for: lock }) };
                }
              }
              if (table === attendanceGroups) {
                return {
                  limit: () => Promise.resolve([{ id: "grp-mid", archivedAt: null }]),
                  for: () => Promise.resolve([{ id: "grp-mid", archivedAt: null }]),
                };
              }
              if (table === attendanceGroupVersions) {
                return {
                  for: () =>
                    Promise.resolve([
                      {
                        id: "grpv-draft-1",
                        groupId: "grp-mid",
                        effectiveFrom: "2026-12-11",
                        state: "draft",
                        scheduleType: "roster",
                        allowedModes: ["wfo"],
                        requireWfoGps: false,
                      },
                    ]),
                  limit: () => Promise.resolve([]),
                };
              }
              if (table === attendanceGroupLocations || table === attendanceFixedWeekdays) {
                return Promise.resolve([]);
              }
              if (table === attendanceGroupMemberships) {
                const row = {
                  id: "mem-1",
                  userId: "u-1",
                  groupId: "grp-mid",
                  effectiveFrom: "2026-12-01",
                  effectiveTo: null,
                };
                return Object.assign(Promise.resolve([row]), {
                  limit: () => Promise.resolve([row]),
                  orderBy: () => Promise.resolve([row]),
                });
              }
              if (table === attendanceDaySnapshots) {
                return { limit: () => Promise.resolve([]) };
              }
              return { limit: () => Promise.resolve([]) };
            },
          }),
        }),
        insert: () => ({
          values: () => {
            writeCount += 1;
            return Object.assign(Promise.resolve([]), {
              onConflictDoUpdate: () => Promise.resolve([]),
            });
          },
        }),
        update: () => ({
          set: () => ({
            where: () => {
              writeCount += 1;
              return Promise.resolve([]);
            },
          }),
        }),
        delete: () => ({
          where: () => {
            writeCount += 1;
            return Promise.resolve([]);
          },
        }),
      };
      return cb(tx);
    });

    // Setiap mutasi mulai pada 19:59:59 WIB (12:59:59Z) -> lolos pre-check -> tunggu lock 2 detik -> 20:00:01 WIB -> DITOLAK!
    vi.setSystemTime(new Date("2026-12-10T12:59:59.000Z"));
    expect(
      (await assignAttendanceGroupMembership({ userId: "u-1", groupId: "grp-mid", effectiveFrom: "2026-12-11" })).ok,
    ).toBe(false);

    vi.setSystemTime(new Date("2026-12-10T12:59:59.000Z"));
    expect(
      (await endAttendanceGroupMembership({ membershipId: "mem-1", effectiveTo: "2026-12-11" })).ok,
    ).toBe(false);

    vi.setSystemTime(new Date("2026-12-10T12:59:59.000Z"));
    expect(
      (await upsertAttendanceGroupHoliday({ groupId: "grp-mid", workDate: "2026-12-11", kind: "off", label: "Libur" })).ok,
    ).toBe(false);

    vi.setSystemTime(new Date("2026-12-10T12:59:59.000Z"));
    expect(
      (await publishAttendanceGroupVersion({ versionId: "grpv-draft-1" })).ok,
    ).toBe(false);

    expect(writeCount).toBe(0);
  });

  it("F2-REV-09: enforces identical global ordering (workDate DESC, nama ASC, id ASC) across >20 users & 2 dates with and without includeStats, without scanning older dates on page 1", async () => {
    getAttendanceAccessMock.mockResolvedValue({
      userId: "sa-1",
      isActive: true,
      isSuperAdmin: true,
      canViewAbsensi: true,
      canManageAttendanceGroups: true,
      canViewAllAttendanceReport: true,
      canManageLegacyAbsensiConfig: true,
    });

    // 25 kandidat user (lebih dari 1 chunk 20) dengan 2 tanggal: 2026-12-09 dan 2026-12-10
    const candidateUsers = Array.from({ length: 25 }, (_, idx) => ({
      id: `u-${String(idx + 1).padStart(2, "0")}`,
      namaLengkap: `Pegawai ${String(idx + 1).padStart(2, "0")}`,
    }));

    dbMock.select.mockImplementation(() => ({
      from: (table: unknown) => ({
        where: () => {
          if (table === attendanceGroupMemberships) {
            return Promise.resolve(candidateUsers.map((u) => ({ userId: u.id })));
          }
          if (
            table === attendanceDaySnapshots ||
            table === absensiKaryawan ||
            table === pengajuanCuti
          ) {
            return Promise.resolve([]);
          }
          return {
            orderBy: () => Promise.resolve(candidateUsers),
          };
        },
      }),
    }));

    const batchCalls: Array<{ from: string; to: string; userCount: number }> = [];
    resolveEffectiveAttendanceBatchMock.mockImplementation(
      async ({
        userIds,
        from,
        to,
      }: {
        userIds: string[];
        from: string;
        to: string;
      }) => {
        batchCalls.push({ from, to, userCount: userIds.length });
        const dates = from === to ? [from] : [to, from]; // simulasi urut terbaru per batch
        const out = [];
        for (const wd of dates) {
          for (const uid of userIds) {
            out.push({
              userId: uid,
              workDate: wd,
              schedule: makeScheduledShift(wd),
              checkIn: { at: new Date(`${wd}T02:00:00.000Z`), source: "arka", evidenceId: `a-${uid}-${wd}` },
              checkOut: { at: new Date(`${wd}T11:00:00.000Z`), source: "arka", evidenceId: `a-${uid}-${wd}` },
              status: "hadir",
              modeKerja: "wfo",
              lateMinutes: 0,
              jarakMasukMeter: 10,
              jarakPulangMeter: 10,
              catatan: null,
              conflictReason: null,
              arkaRecordId: `a-${uid}-${wd}`,
            });
          }
        }
        return out;
      },
    );

    // 1. Halaman 1 dengan includeStats=true vs includeStats=false -> urutan & isi HARUS 100% IDENTIK
    const p1WithStats = await listEffectiveAttendance({
      scope: "all",
      from: "2026-12-09",
      to: "2026-12-10",
      page: 1,
      pageSize: 25,
      includeStats: true,
    });

    batchCalls.length = 0;
    const p1NoStats = await listEffectiveAttendance({
      scope: "all",
      from: "2026-12-09",
      to: "2026-12-10",
      page: 1,
      pageSize: 25,
      includeStats: false,
    });

    expect(p1WithStats.rows).toHaveLength(25);
    expect(p1NoStats.rows).toHaveLength(25);
    // Semua 25 baris halaman 1 berasal dari tanggal terbaru (2026-12-10), urut u-01..u-25!
    expect(p1WithStats.rows.every((r) => r.workDate === "2026-12-10")).toBe(true);
    expect(p1NoStats.rows).toEqual(p1WithStats.rows);
    expect(p1NoStats.rows.map((r) => r.userId)).toEqual(candidateUsers.map((u) => u.id));
    // Jalur hemat halaman 1 berhenti setelah tanggal 2026-12-10 + 1 baris pembuktian hasMore (tidak scan penuh)
    expect(batchCalls[0]?.from).toBe("2026-12-10");
    expect(batchCalls[1]?.from).toBe("2026-12-10");

    // 2. Halaman 2 dengan includeStats=true vs includeStats=false -> juga 100% IDENTIK (semua 2026-12-09, u-01..u-25)
    const p2WithStats = await listEffectiveAttendance({
      scope: "all",
      from: "2026-12-09",
      to: "2026-12-10",
      page: 2,
      pageSize: 25,
      includeStats: true,
    });
    const p2NoStats = await listEffectiveAttendance({
      scope: "all",
      from: "2026-12-09",
      to: "2026-12-10",
      page: 2,
      pageSize: 25,
      includeStats: false,
    });
    expect(p2WithStats.rows.every((r) => r.workDate === "2026-12-09")).toBe(true);
    expect(p2NoStats.rows).toEqual(p2WithStats.rows);
    expect(p2NoStats.hasMore).toBe(false);
  });

  it("F2-REV-10: saveAttendanceRosterDraft validates all entries before any write (mixed valid + frozen batch writes 0 drafts and 0 audit; valid retry writes all drafts with 1 audit)", async () => {
    vi.useFakeTimers();
    // 2026-12-10 20:05 WIB = 13:05Z -> shift 00:00 pada 2026-12-11 sudah melewati cutoff 20:00 WIB,
    // sedangkan shift 09:00 pada 2026-12-12 masih valid.
    vi.setSystemTime(new Date("2026-12-10T13:05:00.000Z"));
    getGroupShiftStartTimesForDateInTxMock.mockResolvedValue([]);

    const savedDrafts: Array<{
      id: string;
      userId: string;
      workDate: string;
      shiftVersionId: string | null;
    }> = [];

    dbMock.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: () => ({
          from: (table: unknown) => ({
            innerJoin: () => ({
              where: () => {
                if (table === attendanceShiftVersions) {
                  return Promise.resolve([
                    { id: "sv-day", startTime: "09:00:00", archivedAt: null },
                    { id: "sv-mid", startTime: "00:00:00", archivedAt: null },
                  ]);
                }
                return Promise.resolve([]);
              },
            }),
            where: () => {
              if (table === attendanceGroups) {
                return { for: () => Promise.resolve([{ id: "grp-rost", archivedAt: null }]) };
              }
              if (table === attendanceRosterDays) {
                return { limit: () => Promise.resolve([]) };
              }
              return { limit: () => Promise.resolve([]) };
            },
          }),
        }),
        insert: (table: unknown) => ({
          values: (val: Record<string, unknown>) => {
            if (table === attendanceRosterDays) {
              savedDrafts.push({
                id: String(val.id),
                userId: String(val.userId),
                workDate: String(val.workDate),
                shiftVersionId: (val.shiftVersionId as string | null) ?? null,
              });
            }
            return Promise.resolve([]);
          },
        }),
        update: () => ({ set: () => ({ where: () => Promise.resolve([]) }) }),
      };
      return cb(tx);
    });

    // 1. Batch campuran: entri pertama valid (2026-12-12 09:00), entri kedua melewati cutoff (2026-12-11 00:00)
    const failedBatch = await saveAttendanceRosterDraft({
      groupId: "grp-rost",
      entries: [
        { userId: "u-1", workDate: "2026-12-12", shiftVersionId: "sv-day" },
        { userId: "u-1", workDate: "2026-12-11", shiftVersionId: "sv-mid" },
      ],
    });
    expect(failedBatch.ok).toBe(false);
    expect(savedDrafts).toHaveLength(0);
    expect(writeAuditLogMock).not.toHaveBeenCalled();

    // 2. Retry dengan batch valid (keduanya di tanggal mendatang belum beku) -> seluruh entri tersimpan + 1 audit
    dbMock.transaction.mockImplementationOnce(async (cb: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: () => ({
          from: (table: unknown) => ({
            innerJoin: () => ({
              where: () =>
                Promise.resolve([
                  { id: "sv-day", startTime: "09:00:00", archivedAt: null },
                ]),
            }),
            where: () => {
              if (table === attendanceGroups) {
                return { for: () => Promise.resolve([{ id: "grp-rost", archivedAt: null }]) };
              }
              return { limit: () => Promise.resolve([]) };
            },
          }),
        }),
        insert: (table: unknown) => ({
          values: (val: Record<string, unknown>) => {
            if (table === attendanceRosterDays) {
              savedDrafts.push({
                id: String(val.id),
                userId: String(val.userId),
                workDate: String(val.workDate),
                shiftVersionId: (val.shiftVersionId as string | null) ?? null,
              });
            }
            return Promise.resolve([]);
          },
        }),
        update: () => ({ set: () => ({ where: () => Promise.resolve([]) }) }),
      };
      return cb(tx);
    });

    const okBatch = await saveAttendanceRosterDraft({
      groupId: "grp-rost",
      entries: [
        { userId: "u-1", workDate: "2026-12-12", shiftVersionId: "sv-day" },
        { userId: "u-1", workDate: "2026-12-13", shiftVersionId: "sv-day" },
      ],
    });
    expect(okBatch).toEqual({ ok: true, savedCount: 2 });
    expect(savedDrafts).toHaveLength(2);
    expect(writeAuditLogMock).toHaveBeenCalledTimes(1);
    expect(writeAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        aksi: "ATTENDANCE_ROSTER_DRAFT_SAVED",
        entitasId: "grp-rost",
        detail: { entryCount: 2 },
      }),
      expect.anything(),
    );
  });
});
