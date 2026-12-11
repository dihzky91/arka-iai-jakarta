import { describe, expect, it, vi } from "vitest";

import { ensureAttendanceDaySnapshot } from "@/server/lib/attendance-schedule";
import { computeShiftInstants } from "@/lib/absensi-utils";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";

function makeSchedule(
  overrides: Partial<ResolvedAttendanceSchedule> = {},
): ResolvedAttendanceSchedule {
  const workDate = "2026-12-08";
  const instants = computeShiftInstants(workDate, {
    startTime: "09:00",
    endTime: "18:00",
    endDayOffset: 0,
  });
  return {
    workDate,
    state: "scheduled",
    fromSnapshot: false,
    snapshotId: null,
    groupMembershipId: "mem-1",
    groupId: "grp-1",
    groupCode: "GRP",
    groupName: "Grup",
    groupVersionId: "grpv-A",
    scheduleType: "fixed",
    shiftVersionId: "sv-A",
    shiftCode: "A",
    shiftName: "Shift A",
    startTime: "09:00",
    endTime: "18:00",
    endDayOffset: 0,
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
    locations: [],
    holidayLabel: null,
    holidaySource: null,
    scheduleSource: "fixed",
    obligation: "required",
    leave: "none",
    requiredIntervals: [],
    ...overrides,
  };
}

function makeTx(inserted: unknown[], conflict = false) {
  return {
    execute: vi.fn().mockResolvedValue(undefined),
    insert: () => ({
      values: (values: { id: string }) => {
        inserted.push(values);
        return {
          onConflictDoNothing: () => ({
            returning: async () => (conflict ? [] : [{ id: values.id }]),
          }),
        };
      },
    }),
    // Tidak boleh terjadi bila `resolved` dipasok: tidak ada resolusi ulang.
    select: () => {
      throw new Error("unexpected re-resolve");
    },
  };
}

describe("F3.2-REV-01 — snapshot consistency with the validated schedule", () => {
  it("persists the exact provided schedule without re-resolving", async () => {
    const inserted: Array<Record<string, unknown>> = [];
    const resolved = makeSchedule();

    const result = await ensureAttendanceDaySnapshot(
      "u-req",
      "2026-12-08",
      makeTx(inserted) as never,
      new Date("2026-12-09T03:00:00.000Z"),
      { resolved },
    );

    expect(result.snapshotId).toBeTruthy();
    expect(inserted).toHaveLength(1);
    expect(inserted[0]!.groupVersionId).toBe("grpv-A");
    expect(inserted[0]!.shiftVersionId).toBe("sv-A");
    expect(
      (inserted[0]!.snapshot as { startTime: string }).startTime,
    ).toBe("09:00");
  });

  it("fails (rolls back) instead of persisting a conflicting snapshot when resolved was supplied", async () => {
    const inserted: Array<Record<string, unknown>> = [];

    await expect(
      ensureAttendanceDaySnapshot(
        "u-req",
        "2026-12-08",
        makeTx(inserted, true) as never,
        new Date("2026-12-09T03:00:00.000Z"),
        { resolved: makeSchedule() },
      ),
    ).rejects.toThrow(/berubah sebelum snapshot tersimpan/);
  });
});
