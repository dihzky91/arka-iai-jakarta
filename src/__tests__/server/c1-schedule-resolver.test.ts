import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/db", () => ({ db: {}, schema: {} }));

import {
  resolveAttendanceSchedule,
  resolveAttendanceScheduleBatch,
} from "@/server/lib/attendance-schedule";
import { commitScheduleOverrideInTx } from "@/server/lib/attendance-schedule-override";
import {
  absensiKaryawan,
  attendanceDaySnapshots,
  attendanceFixedWeekdays,
  attendanceGroupHolidays,
  attendanceGroupLocations,
  attendanceGroupMemberships,
  attendanceGroupVersions,
  attendanceHolidaySourceHistory,
  attendanceNotificationRollouts,
  attendanceNotificationRolloutUsers,
  attendanceRosterDays,
  attendanceScheduleOverrides,
  attendanceShiftVersions,
  cutiBersama,
  nationalHolidays,
  pengajuanCuti,
} from "@/server/db/schema";

const USER = "u-1";
const GROUP = "g-1";
const VERSION = "gv-1";
const WD = "sv-wd";
const NIGHT = "sv-night";
const MONDAY = "2030-01-07";
const SUNDAY = "2030-01-13";

type Row = Record<string, unknown>;

function makeExecutor(map: Map<unknown, Row[]>) {
  const chain = (rows: Row[]) => {
    const node: Record<string, unknown> = {
      where: () => node,
      innerJoin: () => node,
      leftJoin: () => node,
      orderBy: () => node,
      limit: () => Promise.resolve(rows),
      then: (resolve: (v: Row[]) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject),
    };
    return node;
  };
  return {
    select: () => ({
      from: (table: unknown) => chain(map.get(table) ?? []),
    }),
  };
}

function baseMap(extra?: {
  memberships?: Row[];
  versions?: Row[];
  fixed?: Row[];
  overrides?: Row[];
  cuti?: Row[];
  localLeave?: Row[];
  groupHolidays?: Row[];
  national?: Row[];
  cutiBersamaRows?: Row[];
  snapshots?: Row[];
  shifts?: Row[];
}): Map<unknown, Row[]> {
  const shifts = extra?.shifts ?? [
    {
      id: WD,
      code: "WD",
      name: "Weekday",
      startTime: "09:00:00",
      endTime: "16:00:00",
      endDayOffset: 0,
      lateToleranceMinutes: 0,
    },
    {
      id: NIGHT,
      code: "NIGHT",
      name: "Malam",
      startTime: "22:00:00",
      endTime: "06:00:00",
      endDayOffset: 1,
      lateToleranceMinutes: 0,
    },
  ];
  const fixed: Row[] =
    extra?.fixed ??
    [
      ...[1, 2, 3, 4, 5].map((isoWeekday) => ({
        groupVersionId: VERSION,
        isoWeekday,
        shiftVersionId: WD,
      })),
      { groupVersionId: VERSION, isoWeekday: 6, shiftVersionId: null },
      { groupVersionId: VERSION, isoWeekday: 7, shiftVersionId: null },
    ];

  return new Map<unknown, Row[]>([
    [attendanceNotificationRollouts, [{ mode: "on" }]],
    [attendanceNotificationRolloutUsers, []],
    [attendanceGroupMemberships, extra?.memberships ?? [
      {
        id: "m-1",
        userId: USER,
        groupId: GROUP,
        effectiveFrom: "2030-01-01",
        effectiveTo: null,
        groupCode: "GRP",
        groupName: "Grup",
      },
    ]],
    [attendanceGroupVersions, extra?.versions ?? [
      {
        id: VERSION,
        groupId: GROUP,
        effectiveFrom: "2030-01-01",
        scheduleType: "fixed",
        allowedModes: ["wfo", "wfh", "dinas_luar"],
        requireWfoGps: true,
        respectNationalHoliday: true,
        respectCollectiveLeave: true,
      },
    ]],
    [attendanceFixedWeekdays, fixed],
    [attendanceGroupLocations, []],
    [attendanceRosterDays, []],
    [attendanceGroupHolidays, extra?.groupHolidays ?? []],
    [attendanceScheduleOverrides, extra?.overrides ?? []],
    [attendanceShiftVersions, shifts],
    [pengajuanCuti, extra?.cuti ?? []],
    [absensiKaryawan, extra?.localLeave ?? []],
    [nationalHolidays, extra?.national ?? []],
    [cutiBersama, extra?.cutiBersamaRows ?? []],
    [attendanceHolidaySourceHistory, []],
    [attendanceDaySnapshots, extra?.snapshots ?? []],
  ]);
}

function resolve(
  date: string,
  map: Map<unknown, Row[]>,
  purpose?: "attendance" | "live",
) {
  return resolveAttendanceSchedule(USER, date, {
    executor: makeExecutor(map) as never,
    now: new Date("2030-01-07T00:00:00.000Z"),
    purpose,
  });
}

describe("C1 unified schedule resolver — scheduleSource / obligation / leave / requiredIntervals", () => {
  it("resolves fixed weekday shift with required obligation and required intervals", async () => {
    const res = await resolve(MONDAY, baseMap());
    expect(res.state).toBe("scheduled");
    expect(res.scheduleSource).toBe("fixed");
    expect(res.obligation).toBe("required");
    expect(res.leave).toBe("none");
    expect(res.startTime).toBe("09:00");
    expect(res.endTime).toBe("16:00");
    expect(res.requiredIntervals.map((i) => [i.start.toISOString(), i.end.toISOString()])).toEqual([
      ["2030-01-07T02:00:00.000Z", "2030-01-07T09:00:00.000Z"],
    ]);
  });

  it("resolves fixed off day with none obligation and no intervals", async () => {
    const res = await resolve(SUNDAY, baseMap());
    expect(res.state).toBe("off");
    expect(res.scheduleSource).toBe("fixed");
    expect(res.obligation).toBe("none");
    expect(res.requiredIntervals).toEqual([]);
  });

  it("marks group off holiday and shared national holiday with their sources", async () => {
    const groupHoliday = await resolve(
      MONDAY,
      baseMap({
        groupHolidays: [{ groupId: GROUP, workDate: MONDAY, kind: "off", label: "Libur Grup" }],
      }),
    );
    expect(groupHoliday.state).toBe("holiday");
    expect(groupHoliday.scheduleSource).toBe("group_holiday");
    expect(groupHoliday.obligation).toBe("none");

    const national = await resolve(
      MONDAY,
      baseMap({ national: [{ date: MONDAY, name: "Libur Nasional" }] }),
    );
    expect(national.state).toBe("holiday");
    expect(national.scheduleSource).toBe("shared_holiday");
  });

  it("applies individual work override on an off day and off override on a work day", async () => {
    const work = await resolve(
      SUNDAY,
      baseMap({
        overrides: [{ userId: USER, workDate: SUNDAY, kind: "work", shiftVersionId: NIGHT }],
      }),
    );
    expect(work.state).toBe("scheduled");
    expect(work.scheduleSource).toBe("override");
    expect(work.startTime).toBe("22:00");
    expect(work.endTime).toBe("06:00");
    expect(work.endDayOffset).toBe(1);
    expect(work.endsAt?.toISOString()).toBe("2030-01-13T23:00:00.000Z");

    const off = await resolve(
      MONDAY,
      baseMap({
        overrides: [{ userId: USER, workDate: MONDAY, kind: "off", shiftVersionId: null }],
      }),
    );
    expect(off.state).toBe("off");
    expect(off.scheduleSource).toBe("override");
    expect(off.obligation).toBe("none");
  });

  it("treats approved full-day cuti and local full-day izin as full leave", async () => {
    const approved = await resolve(
      MONDAY,
      baseMap({
        cuti: [
          {
            userId: USER,
            tanggalMulai: "2030-01-01",
            tanggalSelesai: "2030-01-31",
          },
        ],
      }),
    );
    expect(approved.leave).toBe("full");
    expect(approved.obligation).toBe("none");
    expect(approved.requiredIntervals).toEqual([]);
    expect(approved.state).toBe("scheduled");

    const local = await resolve(
      MONDAY,
      baseMap({
        localLeave: [{ userId: USER, tanggal: MONDAY, status: "izin", jamMasuk: null, jamPulang: null }],
      }),
    );
    expect(local.leave).toBe("full");
    expect(local.obligation).toBe("none");
  });

  it("reduces required intervals for partial leave (multiple windows)", async () => {
    const res = await resolve(
      MONDAY,
      baseMap({
        localLeave: [
          {
            userId: USER,
            tanggal: MONDAY,
            status: "izin",
            jamMasuk: new Date("2030-01-07T01:00:00.000Z"), // 08:00 WIB
            jamPulang: new Date("2030-01-07T05:00:00.000Z"), // 12:00 WIB
          },
        ],
      }),
    );
    expect(res.leave).toBe("partial");
    expect(res.obligation).toBe("required");
    expect(res.requiredIntervals.map((i) => [i.start.toISOString(), i.end.toISOString()])).toEqual([
      ["2030-01-07T05:00:00.000Z", "2030-01-07T09:00:00.000Z"],
    ]);
  });

  it("uses snapshot for purpose attendance but live schedule for purpose live", async () => {
    const snapshots = [
      {
        id: "snap-1",
        userId: USER,
        workDate: MONDAY,
        state: "scheduled",
        groupMembershipId: "m-1",
        groupVersionId: VERSION,
        shiftVersionId: WD,
        startsAt: new Date("2030-01-07T01:00:00.000Z"),
        endsAt: new Date("2030-01-07T08:00:00.000Z"),
        checkoutExpectedAt: null,
        checkoutFinalizedAt: null,
        snapshot: {
          version: 1,
          workDate: MONDAY,
          state: "scheduled",
          groupId: GROUP,
          groupCode: "GRP",
          groupName: "Grup",
          scheduleType: "fixed",
          shiftCode: "WD",
          shiftName: "Weekday",
          startTime: "08:00",
          endTime: "15:00",
          endDayOffset: 0,
          lateToleranceMinutes: 0,
          allowedModes: ["wfo"],
          requireWfoGps: true,
          respectNationalHoliday: true,
          respectCollectiveLeave: true,
          locations: [],
          holidayLabel: null,
          holidaySource: null,
          freezeAt: "2030-01-06T21:00:00.000Z",
        },
      },
    ];

    const snapshot = await resolve(MONDAY, baseMap({ snapshots }), "attendance");
    expect(snapshot.fromSnapshot).toBe(true);
    expect(snapshot.scheduleSource).toBe("snapshot");
    expect(snapshot.startTime).toBe("08:00");
    expect(snapshot.requiredIntervals.map((i) => i.start.toISOString())).toEqual([
      "2030-01-07T01:00:00.000Z",
    ]);

    const live = await resolve(MONDAY, baseMap({ snapshots }), "live");
    expect(live.fromSnapshot).toBe(false);
    expect(live.scheduleSource).toBe("fixed");
    expect(live.startTime).toBe("09:00");
  });

  it("marks a managed cohort without a published group version as unresolved", async () => {
    const res = await resolve(MONDAY, baseMap({ versions: [] }));
    expect(res.state).toBe("unresolved_roster");
    expect(res.scheduleSource).toBe("unresolved");
    expect(res.obligation).toBe("unknown");
  });

  it("keeps single and batch resolver outputs identical", async () => {
    const dates = [MONDAY, "2030-01-08", "2030-01-09", SUNDAY];
    const map = baseMap({
      overrides: [
        { userId: USER, workDate: "2030-01-08", kind: "off", shiftVersionId: null },
      ],
    });
    const batch = await resolveAttendanceScheduleBatch({
      userIds: [USER],
      dates,
      now: new Date("2030-01-07T00:00:00.000Z"),
      executor: makeExecutor(map) as never,
    });
    for (const date of dates) {
      const single = await resolve(date, map);
      const batched = batch.get(`${USER}:${date}`)!;
      expect(batched.state).toBe(single.state);
      expect(batched.scheduleSource).toBe(single.scheduleSource);
      expect(batched.obligation).toBe(single.obligation);
      expect(batched.leave).toBe(single.leave);
      expect(batched.startsAt?.toISOString() ?? null).toBe(
        single.startsAt?.toISOString() ?? null,
      );
      expect(batched.endsAt?.toISOString() ?? null).toBe(
        single.endsAt?.toISOString() ?? null,
      );
    }
  });
});


describe("C1 remediation — historical, membership conflict, preview token", () => {
  it("reports explicit membership conflict instead of silently picking latest", async () => {
    const res = await resolve(
      MONDAY,
      baseMap({
        memberships: [
          {
            id: "m-a",
            userId: USER,
            groupId: GROUP,
            effectiveFrom: "2030-01-01",
            effectiveTo: null,
            groupCode: "GRP",
            groupName: "Grup",
          },
          {
            id: "m-b",
            userId: USER,
            groupId: "g-2",
            effectiveFrom: "2029-01-01",
            effectiveTo: null,
            groupCode: "GRP2",
            groupName: "Grup 2",
          },
        ],
      }),
    );
    expect(res.membershipConflict).toBe(true);
    expect(res.state).toBe("unresolved_roster");
    expect(res.scheduleSource).toBe("unresolved");
  });

  it("keeps approved leave represented for legacy cohort", async () => {
    const res = await resolve(
      MONDAY,
      baseMap({
        memberships: [],
        cuti: [
          {
            userId: USER,
            tanggalMulai: "2030-01-01",
            tanggalSelesai: "2030-01-31",
          },
        ],
      }),
    );
    expect(res.state).toBe("legacy");
    expect(res.leave).toBe("full");
    expect(res.obligation).toBe("none");
  });

  it("does not let later leave mutate a completed snapshot assessment", async () => {
    const snapshots = [
      {
        id: "snap-done",
        userId: USER,
        workDate: MONDAY,
        state: "scheduled",
        groupMembershipId: "m-1",
        groupVersionId: VERSION,
        shiftVersionId: WD,
        startsAt: new Date("2030-01-07T02:00:00.000Z"),
        endsAt: new Date("2030-01-07T09:00:00.000Z"),
        checkoutExpectedAt: new Date("2030-01-07T08:00:00.000Z"),
        checkoutFinalizedAt: new Date("2030-01-07T08:30:00.000Z"),
        snapshot: {
          version: 1,
          workDate: MONDAY,
          state: "scheduled",
          groupId: GROUP,
          groupCode: "GRP",
          groupName: "Grup",
          scheduleType: "fixed",
          shiftCode: "WD",
          shiftName: "Weekday",
          startTime: "09:00",
          endTime: "16:00",
          endDayOffset: 0,
          lateToleranceMinutes: 0,
          allowedModes: ["wfo"],
          requireWfoGps: true,
          respectNationalHoliday: true,
          respectCollectiveLeave: true,
          locations: [],
          holidayLabel: null,
          holidaySource: null,
          freezeAt: "2030-01-06T22:00:00.000Z",
        },
      },
    ];
    const res = await resolve(
      MONDAY,
      baseMap({
        snapshots,
        localLeave: [
          {
            id: "fact-done",
            userId: USER,
            tanggal: MONDAY,
            status: "hadir",
            sumber: "arka",
            jamMasuk: new Date("2030-01-07T02:00:00.000Z"),
            jamPulang: new Date("2030-01-07T08:30:00.000Z"),
          },
          {
            userId: USER,
            tanggal: MONDAY,
            status: "izin",
            jamMasuk: null,
            jamPulang: null,
          },
        ],
      }),
    );
    expect(res.sessionState).toBe("completed");
    expect(res.obligation).toBe("required");
    expect(res.leave).toBe("none");
    expect(res.currentLeave).toBe("full");
    expect(res.checkoutExpectedAt?.toISOString()).toBe("2030-01-07T08:00:00.000Z");
    expect(res.checkoutExpectedSource).toBe("finalized");
  });

  it("uses live expected checkout for an open snapshot session", async () => {
    const snapshots = [
      {
        id: "snap-open",
        userId: USER,
        workDate: MONDAY,
        state: "scheduled",
        groupMembershipId: "m-1",
        groupVersionId: VERSION,
        shiftVersionId: WD,
        startsAt: new Date("2030-01-07T02:00:00.000Z"),
        endsAt: new Date("2030-01-07T08:00:00.000Z"),
        checkoutExpectedAt: null,
        checkoutFinalizedAt: null,
        snapshot: {
          version: 1,
          workDate: MONDAY,
          state: "scheduled",
          groupId: GROUP,
          groupCode: "GRP",
          groupName: "Grup",
          scheduleType: "fixed",
          shiftCode: "WD",
          shiftName: "Weekday",
          startTime: "09:00",
          endTime: "15:00",
          endDayOffset: 0,
          lateToleranceMinutes: 0,
          allowedModes: ["wfo"],
          requireWfoGps: true,
          respectNationalHoliday: true,
          respectCollectiveLeave: true,
          locations: [],
          holidayLabel: null,
          holidaySource: null,
          freezeAt: "2030-01-06T22:00:00.000Z",
        },
      },
    ];
    const res = await resolve(
      MONDAY,
      baseMap({
        snapshots,
        localLeave: [
          {
            id: "fact-open",
            userId: USER,
            tanggal: MONDAY,
            status: "hadir",
            sumber: "arka",
            jamMasuk: new Date("2030-01-07T02:00:00.000Z"),
            jamPulang: null,
          },
        ],
      }),
    );
    expect(res.sessionState).toBe("open");
    expect(res.checkoutExpectedAt?.toISOString()).toBe("2030-01-07T09:00:00.000Z");
    expect(res.checkoutExpectedSource).toBe("live");
  });

  it("distinguishes finalized null expected from legacy snapshot fallback", async () => {
    const snapshots = [
      {
        id: "snap-null",
        userId: USER,
        workDate: MONDAY,
        state: "scheduled",
        groupMembershipId: "m-1",
        groupVersionId: VERSION,
        shiftVersionId: WD,
        startsAt: new Date("2030-01-07T02:00:00.000Z"),
        endsAt: new Date("2030-01-07T09:00:00.000Z"),
        checkoutExpectedAt: null,
        checkoutFinalizedAt: new Date("2030-01-07T09:30:00.000Z"),
        snapshot: {
          version: 1,
          workDate: MONDAY,
          state: "scheduled",
          groupId: GROUP,
          groupCode: "GRP",
          groupName: "Grup",
          scheduleType: "fixed",
          shiftCode: "WD",
          shiftName: "Weekday",
          startTime: "09:00",
          endTime: "16:00",
          endDayOffset: 0,
          lateToleranceMinutes: 0,
          allowedModes: ["wfo"],
          requireWfoGps: true,
          respectNationalHoliday: true,
          respectCollectiveLeave: true,
          locations: [],
          holidayLabel: null,
          holidaySource: null,
          freezeAt: "2030-01-06T22:00:00.000Z",
        },
      },
    ];
    const res = await resolve(
      MONDAY,
      baseMap({
        snapshots,
        localLeave: [
          {
            id: "fact-null",
            userId: USER,
            tanggal: MONDAY,
            status: "hadir",
            sumber: "arka",
            jamMasuk: new Date("2030-01-07T02:00:00.000Z"),
            jamPulang: new Date("2030-01-07T09:30:00.000Z"),
          },
        ],
      }),
    );
    expect(res.sessionState).toBe("completed");
    expect(res.checkoutExpectedAt).toBeNull();
    expect(res.checkoutExpectedSource).toBe("none");
  });

  it("rejects malformed or extra-segment preview tokens", async () => {
    const intent = {
      mode: "off" as const,
      userIds: [USER],
      workDate: MONDAY,
      reason: "Uji token",
    };
    for (const token of ["abc", "a.b.c", "!!!.???"]) {
      const result = await commitScheduleOverrideInTx({
        tx: {} as never,
        actorUserId: USER,
        token,
        intent,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("PREVIEW_STALE");
    }
  });
});
