import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { gpsEvents } from "@/server/lib/attendance-gps";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/lib/dashboard-revalidate", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({ revalidateDashboardTag: vi.fn() }));

const {
  dbMock,
  requireSessionMock,
  requirePermissionMock,
  getAttendanceAccessMock,
  requireExplicitCapabilityMock,
  resolveAttendanceScheduleMock,
  ensureAttendanceDaySnapshotMock,
  acquireAttendanceDayLockMock,
  resolveEffectiveAttendanceMock,
  resolveEffectiveAttendanceBatchMock,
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
  getAttendanceAccessMock: vi.fn(),
  requireExplicitCapabilityMock: vi.fn(),
  resolveAttendanceScheduleMock: vi.fn(),
  ensureAttendanceDaySnapshotMock: vi.fn(),
  acquireAttendanceDayLockMock: vi.fn(),
  resolveEffectiveAttendanceMock: vi.fn(),
  resolveEffectiveAttendanceBatchMock: vi.fn(),
  writeAuditLogMock: vi.fn(),
}));

vi.mock("@/server/db", () => ({ db: dbMock }));
vi.mock("@/server/actions/auth", () => ({
  requireSession: requireSessionMock,
  requirePermission: requirePermissionMock,
  getCurrentUserAccess: vi.fn(),
  getAttendanceAccess: getAttendanceAccessMock,
  requireExplicitCapability: requireExplicitCapabilityMock,
}));
vi.mock("@/server/lib/audit", () => ({
  writeAuditLog: writeAuditLogMock,
}));
vi.mock("@/server/lib/attendance-schedule", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/server/lib/attendance-schedule")
  >();
  return {
    ...actual,
    resolveAttendanceSchedule: resolveAttendanceScheduleMock,
    resolveAttendanceScheduleBatch: async ({ userIds, dates, now, executor }: Parameters<typeof actual.resolveAttendanceScheduleBatch>[0]) =>
      new Map(await Promise.all(userIds.flatMap((uid) => dates.map(async (date) =>
        [`${uid}:${date}`, await resolveAttendanceScheduleMock(uid, date, { now, executor })] as const
      )))),
    ensureAttendanceDaySnapshot: ensureAttendanceDaySnapshotMock,
    acquireAttendanceDayLock: acquireAttendanceDayLockMock,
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

import {
  computeShiftInstants,
  evaluateGeofencePoints,
  haversineDistanceMeters,
} from "@/lib/absensi-utils";
import { resolveEffectiveAttendanceForDay } from "@/server/lib/attendance-effective";
import { clockIn, clockOut } from "@/server/actions/absensi-clock";
import {
  listAbsensiKaryawan,
  listEffectiveAttendance,
} from "@/server/actions/absensi";
import { createAttendanceShift } from "@/server/actions/attendance-management";
import {
  absensiKaryawan,
  attendancePenugasanSessions,
  pengajuanPenugasan,
  attendanceDaySnapshots,
  attendanceGroupMemberships,
  pengajuanCuti,
  users,
} from "@/server/db/schema";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";
import {
  SYNTHETIC_GPS_POINTS,
  SYNTHETIC_LOCATIONS,
  SYNTHETIC_RAW_ATTENDANCE_ROWS,
} from "@/__tests__/fixtures/attendance-phase2.fixtures";

const GPS = { latitude: -6.2088, longitude: 106.8456, accuracy: 10 };
const params = (condition: SQL) => new PgDialect().sqlToQuery(condition).params;
function emptyQuery() {
  const empty = Promise.resolve([] as never[]);
  const builder = {
    where: () => builder, orderBy: () => builder, limit: () => empty,
    then: (resolve: (value: never[]) => unknown) => empty.then(resolve),
  };
  return builder;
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
    workDate,
    state: "scheduled",
    fromSnapshot: false,
    snapshotId: null,
    groupMembershipId: "mem-1",
    groupId: "grp-1",
    groupCode: "GRP_FIXED_HQ",
    groupName: "Staf Kantor Pusat",
    groupVersionId: "grpv-1",
    scheduleType: "fixed",
    shiftVersionId: "shiftv-1",
    shiftCode: "SHIFT_REG",
    shiftName: "Shift Reguler",
    startTime,
    endTime,
    endDayOffset,
    lateToleranceMinutes: 0,
    startsAt: instants.startsAt,
    endsAt: instants.endsAt,
    clockInWindowStart: instants.clockInWindowStart,
    clockInWindowEnd: instants.clockInWindowEnd,
    clockOutWindowEnd: instants.clockOutWindowEnd,
    freezeAt: instants.freezeAt,
    allowedModes: ["wfo", "wfh", "dinas_luar"],
    requireWfoGps: true,
    respectNationalHoliday: true,
    respectCollectiveLeave: true,
    locations: [
      {
        locationId: SYNTHETIC_LOCATIONS.mainOffice.id,
        label: SYNTHETIC_LOCATIONS.mainOffice.namaLokasi,
        lat: SYNTHETIC_LOCATIONS.mainOffice.lat,
        lng: SYNTHETIC_LOCATIONS.mainOffice.lng,
        radiusMeter: SYNTHETIC_LOCATIONS.mainOffice.radiusMeter,
      },
    ],
    holidayLabel: null,
    holidaySource: null,
    scheduleSource: "fixed",
    obligation: "required",
    leave: "none",
    requiredIntervals: [],
    ...overrides,
  };
}

describe("Fase 2 — A-04 (Geofence/Mode), A-05 (Clock Atomik & Overnight), A-06 & R-04 (Effective vs DingTalk), A-07 (RBAC D-05)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    acquireAttendanceDayLockMock.mockResolvedValue(undefined);
    writeAuditLogMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("A-04: evaluates exact-radius boundary (distance === radiusMeter), outside radius, nearest active site, and excludes archived/other-group sites", () => {
    const main = SYNTHETIC_LOCATIONS.mainOffice;
    const branch = SYNTHETIC_LOCATIONS.branchSite;

    // Cari koordinat yang jarak haversine-nya TEPAT sama dengan radiusMeter (150m)
    const exactBoundaryLat = main.lat + 0.001349;
    const dist = haversineDistanceMeters(
      exactBoundaryLat,
      main.lng,
      main.lat,
      main.lng,
    );
    expect(dist).toBe(main.radiusMeter); // tepat 150 m

    const groupPoints = [
      {
        locationId: main.id,
        namaLokasi: main.namaLokasi,
        lat: main.lat,
        lng: main.lng,
        radiusMeter: main.radiusMeter,
      },
      {
        locationId: branch.id,
        namaLokasi: branch.namaLokasi,
        lat: branch.lat,
        lng: branch.lng,
        radiusMeter: branch.radiusMeter,
      },
    ];

    // Tepat di batas 150m -> DITERIMA (withinRadius = true)
    const exactEval = evaluateGeofencePoints(
      exactBoundaryLat,
      main.lng,
      groupPoints,
    );
    expect(exactEval.matched?.namaLokasi).toBe(main.namaLokasi);
    expect(exactEval.matched?.distance).toBe(150);

    // Di luar radius -> ditolak (matched = null, nearest menunjuk kantor utama)
    const outsideEval = evaluateGeofencePoints(
      SYNTHETIC_GPS_POINTS.outsideBoundaryMain.lat,
      SYNTHETIC_GPS_POINTS.outsideBoundaryMain.lng,
      groupPoints,
    );
    expect(outsideEval.matched).toBeNull();
    expect(outsideEval.nearest?.namaLokasi).toBe(main.namaLokasi);

    // Di titik cabang -> matched ke cabang (bukan kantor utama)
    const branchEval = evaluateGeofencePoints(
      SYNTHETIC_GPS_POINTS.exactBranchSite.lat,
      SYNTHETIC_GPS_POINTS.exactBranchSite.lng,
      groupPoints,
    );
    expect(branchEval.matched?.namaLokasi).toBe(branch.namaLokasi);
    expect(branchEval.matched?.distance).toBe(0);

    // Lokasi grup lain / diarsipkan tidak masuk `groupPoints` -> tidak match
    const otherGroupEval = evaluateGeofencePoints(
      SYNTHETIC_LOCATIONS.otherGroupSite.lat,
      SYNTHETIC_LOCATIONS.otherGroupSite.lng,
      groupPoints,
    );
    expect(otherGroupEval.matched).toBeNull();
  });

  it("A-06 & R-04: resolves per-side precedence (ARKA > manual), split sides, conflict detection, approved cuti, and strictly excludes DingTalk while raw read preserves DingTalk linked & unlinked", async () => {
    const workDate = "2026-12-10";
    const schedule = makeScheduledShift(workDate);

    // 1. ARKA mengalahkan manual pada sisi yang sama; DingTalk (linked & unlinked) diabaikan total
    const mixed = resolveEffectiveAttendanceForDay({
      userId: "user-fixed-1",
      workDate,
      schedule,
      rawRows: [
        {
          id: "row-dtk-linked",
          userId: "user-fixed-1",
          tanggal: workDate,
          jamMasuk: new Date("2026-12-10T01:00:00.000Z"),
          jamPulang: new Date("2026-12-10T10:00:00.000Z"),
          status: "hadir",
          modeKerja: "wfo",
          keterlambatanMenit: 0,
          jarakMasukMeter: null,
          jarakPulangMeter: null,
          sumber: "dingtalk",
          catatan: null,
        },
        {
          id: "row-manual",
          userId: "user-fixed-1",
          tanggal: workDate,
          jamMasuk: new Date("2026-12-10T01:55:00.000Z"), // 08:55 WIB
          jamPulang: new Date("2026-12-10T11:05:00.000Z"), // 18:05 WIB
          status: "hadir",
          modeKerja: "wfo",
          keterlambatanMenit: 0,
          jarakMasukMeter: null,
          jarakPulangMeter: null,
          sumber: "manual",
          catatan: "Manual HR",
        },
        {
          id: "row-arka",
          userId: "user-fixed-1",
          tanggal: workDate,
          jamMasuk: new Date("2026-12-10T02:15:00.000Z"), // 09:15 WIB (terlambat 15 mnt)
          jamPulang: null, // pulang belum dari ARKA -> ambil dari manual!
          status: "terlambat",
          modeKerja: "wfo",
          keterlambatanMenit: 15,
          jarakMasukMeter: 40,
          jarakPulangMeter: null,
          sumber: "arka",
          catatan: null,
        },
      ],
    });

    expect(mixed.checkIn).toEqual({
      at: new Date("2026-12-10T02:15:00.000Z"),
      source: "arka",
      evidenceId: "row-arka",
    });
    expect(mixed.checkOut).toEqual({
      at: new Date("2026-12-10T11:05:00.000Z"),
      source: "manual",
      evidenceId: "row-manual",
    });
    expect(mixed.status).toBe("terlambat");
    expect(mixed.lateMinutes).toBe(15);
    expect(mixed.conflictReason).toBeNull();

    // 2. Hanya baris DingTalk -> tidak menghasilkan checkIn/checkOut dan tidak mensintesis alpha
    const dtkOnly = resolveEffectiveAttendanceForDay({
      userId: "user-fixed-1",
      workDate,
      schedule,
      rawRows: [
        {
          id: "row-dtk-only",
          userId: "user-fixed-1",
          tanggal: workDate,
          jamMasuk: new Date("2026-12-10T02:00:00.000Z"),
          jamPulang: new Date("2026-12-10T11:00:00.000Z"),
          status: "hadir",
          modeKerja: "wfo",
          keterlambatanMenit: 0,
          jarakMasukMeter: null,
          jarakPulangMeter: null,
          sumber: "dingtalk",
          catatan: null,
        },
      ],
    });
    expect(dtkOnly.checkIn.at).toBeNull();
    expect(dtkOnly.checkOut.at).toBeNull();
    expect(dtkOnly.status).toBeNull();

    // 3. Kedua sisi kosong + cuti disetujui -> status cuti
    const cutiDay = resolveEffectiveAttendanceForDay({
      userId: "user-fixed-1",
      workDate,
      schedule,
      rawRows: [],
      hasApprovedCuti: true,
    });
    expect(cutiDay.status).toBe("cuti");

    // 4. Konflik pulang sebelum masuk
    const conflictDay = resolveEffectiveAttendanceForDay({
      userId: "user-fixed-1",
      workDate,
      schedule,
      rawRows: [
        {
          id: "row-conflict",
          userId: "user-fixed-1",
          tanggal: workDate,
          jamMasuk: new Date("2026-12-10T03:00:00.000Z"),
          jamPulang: new Date("2026-12-10T02:30:00.000Z"),
          status: "hadir",
          modeKerja: "wfo",
          keterlambatanMenit: 0,
          jarakMasukMeter: null,
          jarakPulangMeter: null,
          sumber: "manual",
          catatan: null,
        },
      ],
    });
    expect(conflictDay.conflictReason).toBe("CHECKOUT_BEFORE_CHECKIN");

    // 5. R-04: Endpoint/action raw existing `listAbsensiKaryawan` tetap mengembalikan DingTalk linked & unlinked
    getAttendanceAccessMock.mockResolvedValue({
      isEmployee: true,
      userId: "reporter-1",
      isActive: true,
      canViewAllAttendanceReport: true,
    });
    const rawFixtureOutput = SYNTHETIC_RAW_ATTENDANCE_ROWS.filter(
      (r) => r.sumber === "dingtalk",
    );
    let callIdx = 0;
    dbMock.select.mockImplementation(() => ({
      from: () => {
        callIdx += 1;
        if (callIdx === 1) {
          return { where: () => Promise.resolve([{ total: rawFixtureOutput.length }]) };
        }
        return {
          leftJoin: () => ({
            where: () => ({
              orderBy: () => ({
                limit: () => ({
                  offset: () => Promise.resolve(rawFixtureOutput),
                }),
              }),
            }),
          }),
        };
      },
    }));

    const rawResult = await listAbsensiKaryawan({ tanggalMulai: "2026-12-01" });
    expect(rawResult.total).toBe(2);
    expect(rawResult.rows.some((r) => r.userId === null)).toBe(true);
    expect(rawResult.rows.some((r) => r.userId !== null)).toBe(true);
  });

  it("A-05: serializes parallel managed clockIn, prioritizes overnight clockOut on original workDate, and rolls back when audit write fails", async () => {
    requireSessionMock.mockResolvedValue({ user: { id: "user-night-1" } });

    const workDate = "2026-12-10";
    const overnightSchedule = makeScheduledShift(workDate, {
      startTime: "22:00",
      endTime: "06:00",
      endDayOffset: 1,
      requireWfoGps: false,
    });
    const nextDayOff: ResolvedAttendanceSchedule = {
      ...overnightSchedule,
      workDate: "2026-12-11",
      state: "off",
      startsAt: null,
      endsAt: null,
      clockInWindowStart: null,
      clockInWindowEnd: null,
      clockOutWindowEnd: null,
    };

    const arkaRows: Array<{
      id: string;
      userId: string;
      tanggal: string;
      jamMasuk: Date | null;
      jamPulang: Date | null;
      sumber: string;
      attendanceSnapshotId: string | null;
    }> = [];

    resolveAttendanceScheduleMock.mockImplementation(
      async (_uid: string, d: string) =>
        d === workDate ? overnightSchedule : nextDayOff,
    );
    ensureAttendanceDaySnapshotMock.mockResolvedValue({
      snapshotId: "snap-night-1",
      schedule: overnightSchedule,
    });

    let txQueue = Promise.resolve<unknown>(undefined);
    dbMock.transaction.mockImplementation(
      (cb: (tx: unknown) => Promise<unknown>) => {
        const current = txQueue.then(async () => {
          const draftRows = structuredClone(arkaRows);
          resolveEffectiveAttendanceMock.mockImplementation(
            async (_uid: string, d: string) => {
              const found = draftRows.find((r) => r.tanggal === d) ?? null;
              return {
                userId: "user-night-1",
                workDate: d,
                schedule: d === workDate ? overnightSchedule : nextDayOff,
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
            },
          );

          const tx = {
            select: () => ({
              from: (table: unknown) => {
                if (table === attendancePenugasanSessions || table === pengajuanPenugasan || table === gpsEvents) return emptyQuery();
                return {
                where: (condition: SQL) => ({
                  limit: () => {
                    if (table === users) {
                      return Promise.resolve([{ id: "user-night-1", isActive: true, accountKind: "employee" }]);
                    }
                    if (table === absensiKaryawan) {
                      const found = draftRows.find((r) => params(condition).includes(r.tanggal));
                      return Promise.resolve(found ? [found] : []);
                    }
                    return Promise.resolve([]);
                  },
                }),
              }; },
            }),
            insert: (table: unknown) => ({
              values: (val: Record<string, unknown>) => {
                if (table === absensiKaryawan) {
                  draftRows.push({
                    id: String(val.id),
                    userId: String(val.userId),
                    tanggal: String(val.tanggal),
                    jamMasuk: (val.jamMasuk as Date | null) ?? null,
                    jamPulang: (val.jamPulang as Date | null) ?? null,
                    sumber: String(val.sumber),
                    attendanceSnapshotId:
                      (val.attendanceSnapshotId as string | null) ?? null,
                  });
                }
                return Promise.resolve([]);
              },
            }),
            update: (table: unknown) => ({
              set: (patch: Record<string, unknown>) => ({
                where: () => {
                  if (table === absensiKaryawan && draftRows[0]) {
                    if (patch.jamPulang) {
                      draftRows[0].jamPulang = patch.jamPulang as Date;
                    }
                  }
                  return Promise.resolve([]);
                },
              }),
            }),
          };

          const res = await cb(tx);
          arkaRows.splice(0, arkaRows.length, ...draftRows);
          return res;
        });
        txQueue = current.catch(() => undefined);
        return current;
      },
    );

    // 1. Kegagalan audit menggulung transaksi clockIn (0 row tersimpan)
    vi.useFakeTimers();
    const clockInTime = new Date("2026-12-10T15:05:00.000Z"); // 22:05 WIB
    vi.setSystemTime(clockInTime);
    writeAuditLogMock.mockRejectedValueOnce(new Error("Audit DB error"));
    await expect(clockIn({ modeKerja: "wfo", ...GPS })).rejects.toThrow("Gagal mencatat Clock In.");
    expect(arkaRows).toHaveLength(0);

    // 2. Dua clock-in paralel -> hanya 1 berhasil, 1 ditolak
    const [ci1, ci2] = await Promise.all([
      clockIn({ modeKerja: "wfo", ...GPS }),
      clockIn({ modeKerja: "wfo", ...GPS }),
    ]);
    expect([ci1.ok, ci2.ok].sort()).toEqual([false, true]);
    expect(arkaRows).toHaveLength(1);
    expect(arkaRows[0]?.tanggal).toBe("2026-12-10");
    expect(arkaRows[0]?.attendanceSnapshotId).toBe("snap-night-1");

    // 3. Clock-out shift malam keesokan paginya (2026-12-11 06:15 WIB = 2026-12-10T23:15:00Z)
    //    tercatat pada workDate awal (2026-12-10)!
    const clockOutTime = new Date("2026-12-10T23:15:00.000Z");
    vi.setSystemTime(clockOutTime);
    const co = await clockOut(GPS);
    expect(co.ok).toBe(true);
    if (co.ok) {
      expect(co.data.workDate).toBe("2026-12-10");
    }
    expect(arkaRows[0]?.jamPulang?.toISOString()).toBe("2026-12-10T23:15:00.000Z");
  });

  it("A-07: enforces D-05 RBAC strictly (mine rejects foreign userId, all requires Super Admin or explicit absensi:report_all, rejects admin without grant / legacy sync-only / inactive)", async () => {
    // 1. Inactive user ditolak pada mine & all
    getAttendanceAccessMock.mockResolvedValueOnce({
      isEmployee: true,
      userId: "user-inactive",
      isActive: false,
      isSuperAdmin: false,
      canViewAbsensi: false,
      canManageAttendanceGroups: false,
      canViewAllAttendanceReport: false,
      canManageLegacyAbsensiConfig: false,
    });
    await expect(
      listEffectiveAttendance({
        scope: "mine",
        from: "2026-12-01",
        to: "2026-12-10",
      }),
    ).rejects.toThrow("Forbidden");

    // 2. Scope `mine` menolak `userId` milik orang lain
    getAttendanceAccessMock.mockResolvedValueOnce({
      isEmployee: true,
      userId: "user-staff-1",
      isActive: true,
      isSuperAdmin: false,
      canViewAbsensi: true,
      canManageAttendanceGroups: false,
      canViewAllAttendanceReport: false,
      canManageLegacyAbsensiConfig: false,
    });
    await expect(
      listEffectiveAttendance({
        scope: "mine",
        userId: "user-staff-2",
        from: "2026-12-01",
        to: "2026-12-10",
      }),
    ).rejects.toThrow("Forbidden");

    // 3. Admin biasa / legacy sync-only TANPA grant eksplisit `absensi:report_all` ditolak pada `scope: "all"`
    getAttendanceAccessMock.mockResolvedValueOnce({
      isEmployee: true,
      userId: "admin-legacy-sync",
      isActive: true,
      isSuperAdmin: false,
      canViewAbsensi: true,
      canManageAttendanceGroups: false,
      canViewAllAttendanceReport: false,
      canManageLegacyAbsensiConfig: true,
    });
    await expect(
      listEffectiveAttendance({
        scope: "all",
        from: "2026-12-01",
        to: "2026-12-10",
      }),
    ).rejects.toThrow("Forbidden");

    // 4. Super Admin / user dengan grant eksplisit `absensi:report_all` diizinkan pada `scope: "all"`
    getAttendanceAccessMock.mockResolvedValueOnce({
      isEmployee: true,
      userId: "super-admin-1",
      isActive: true,
      isSuperAdmin: true,
      canViewAbsensi: true,
      canManageAttendanceGroups: true,
      canViewAllAttendanceReport: true,
      canManageLegacyAbsensiConfig: true,
    });
    dbMock.select.mockImplementation(() => ({
      from: (table: unknown) => ({
        where: () => {
          if (table === attendanceGroupMemberships) {
            return Promise.resolve([{ userId: "user-fixed-1" }]);
          }
          if (
            table === attendanceDaySnapshots ||
            table === absensiKaryawan ||
            table === pengajuanCuti
          ) {
            return Promise.resolve([]);
          }
          return {
            orderBy: () =>
              Promise.resolve([{ id: "user-fixed-1", namaLengkap: "Pegawai Satu" }]),
          };
        },
      }),
    }));
    resolveEffectiveAttendanceBatchMock.mockResolvedValueOnce([]);
    const allRes = await listEffectiveAttendance({
      scope: "all",
      from: "2026-12-01",
      to: "2026-12-10",
    });
    expect(allRes.scope).toBe("all");
    expect(allRes.rows).toEqual([]);

    // 5. Mutasi master group/shift (`absensi:manage`) menolak admin legacy sync-only via requireExplicitCapability
    requireExplicitCapabilityMock.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(
      createAttendanceShift({
        code: "SHIFT_TEST",
        name: "Test",
        startTime: "09:00",
        endTime: "18:00",
        endDayOffset: 0,
        lateToleranceMinutes: 0,
      }),
    ).rejects.toThrow("Forbidden");
  });
});
