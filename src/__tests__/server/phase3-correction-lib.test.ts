import { describe, expect, it } from "vitest";

import {
  computeAttendanceCorrectionRequestHash,
  getCorrectionWindowStart,
  isWithinCorrectionWindow,
  validateCorrectionAgainstSchedule,
} from "@/server/lib/attendance-correction";
import { computeShiftInstants } from "@/lib/absensi-utils";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";

function makeSchedule(
  workDate = "2026-12-08",
  overrides: Partial<ResolvedAttendanceSchedule> = {},
): ResolvedAttendanceSchedule {
  const instants = computeShiftInstants(workDate, {
    startTime: "09:00",
    endTime: "18:00",
    endDayOffset: 0,
  });
  return {
    workDate,
    state: "scheduled",
    fromSnapshot: true,
    snapshotId: "snap-1",
    groupMembershipId: "mem-1",
    groupId: "grp-1",
    groupCode: "GRP",
    groupName: "Grup",
    groupVersionId: "grpv-1",
    scheduleType: "fixed",
    shiftVersionId: "sv-1",
    shiftCode: "S1",
    shiftName: "Shift 1",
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

const NOW = new Date("2026-12-09T03:00:00.000Z"); // 10:00 WIB

describe("F3.2 — correction window and request hash", () => {
  it("uses an inclusive 30-calendar-day window from the WIB work date", () => {
    expect(getCorrectionWindowStart("2026-12-09")).toBe("2026-11-10");
    expect(isWithinCorrectionWindow("2026-12-09", "2026-12-09")).toBe(true);
    expect(isWithinCorrectionWindow("2026-11-10", "2026-12-09")).toBe(true);
    expect(isWithinCorrectionWindow("2026-11-09", "2026-12-09")).toBe(false);
    expect(isWithinCorrectionWindow("2026-12-10", "2026-12-09")).toBe(false);
  });

  it("hashes the same payload identically and changes with content", () => {
    const a = computeAttendanceCorrectionRequestHash({
      workDate: "2026-12-08",
      proposedInAt: "2026-12-08T02:00:00.000Z",
      proposedOutAt: null,
      reason: "Lupa clock-in",
    });
    const b = computeAttendanceCorrectionRequestHash({
      workDate: "2026-12-08",
      proposedInAt: "2026-12-08T02:00:00.000Z",
      proposedOutAt: null,
      reason: " Lupa clock-in ",
    });
    const c = computeAttendanceCorrectionRequestHash({
      workDate: "2026-12-08",
      proposedInAt: "2026-12-08T02:30:00.000Z",
      proposedOutAt: null,
      reason: "Lupa clock-in",
    });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe("F3.2 — proposal validation against snapshot schedule", () => {
  it("accepts a work day (including working_override) with in-window instants", () => {
    const schedule = makeSchedule("2026-12-08", {
      holidaySource: "working_override",
    });
    const result = validateCorrectionAgainstSchedule({
      schedule,
      now: NOW,
      proposedInAt: new Date("2026-12-08T02:00:00.000Z"),
      proposedOutAt: new Date("2026-12-08T11:00:00.000Z"),
      effectiveCheckInAt: null,
      effectiveCheckOutAt: null,
    });
    expect(result.ok).toBe(true);
  });

  it("rejects non-work days (holiday/off/legacy)", () => {
    const result = validateCorrectionAgainstSchedule({
      schedule: makeSchedule("2026-12-08", {
        state: "holiday",
        startsAt: null,
        endsAt: null,
        clockInWindowStart: null,
        clockInWindowEnd: null,
        clockOutWindowEnd: null,
      }),
      now: NOW,
      proposedInAt: new Date("2026-12-08T02:00:00.000Z"),
      proposedOutAt: null,
      effectiveCheckInAt: null,
      effectiveCheckOutAt: null,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("NOT_WORK_DAY");
  });

  it("rejects future timestamps", () => {
    const result = validateCorrectionAgainstSchedule({
      schedule: makeSchedule("2026-12-09"),
      now: NOW,
      proposedInAt: new Date("2026-12-09T04:00:00.000Z"),
      proposedOutAt: null,
      effectiveCheckInAt: null,
      effectiveCheckOutAt: null,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("FUTURE_TIMESTAMP");
  });

  it("rejects instants outside the shift clock windows", () => {
    const inResult = validateCorrectionAgainstSchedule({
      schedule: makeSchedule("2026-12-08"),
      now: NOW,
      proposedInAt: new Date("2026-12-07T21:00:00.000Z"), // 04:00 WIB (< 05:00)
      proposedOutAt: null,
      effectiveCheckInAt: null,
      effectiveCheckOutAt: null,
    });
    expect(inResult.ok).toBe(false);
    if (!inResult.ok) expect(inResult.code).toBe("IN_OUTSIDE_WINDOW");

    const outResult = validateCorrectionAgainstSchedule({
      schedule: makeSchedule("2026-12-08"),
      now: NOW,
      proposedInAt: null,
      proposedOutAt: new Date("2026-12-09T02:00:00.000Z"), // beyond +8h
      effectiveCheckInAt: null,
      effectiveCheckOutAt: null,
    });
    expect(outResult.ok).toBe(false);
    if (!outResult.ok) expect(outResult.code).toBe("OUT_OUTSIDE_WINDOW");
  });

  it("requires an effective or proposed check-in before adding check-out", () => {
    const result = validateCorrectionAgainstSchedule({
      schedule: makeSchedule("2026-12-08"),
      now: NOW,
      proposedInAt: null,
      proposedOutAt: new Date("2026-12-08T11:00:00.000Z"),
      effectiveCheckInAt: null,
      effectiveCheckOutAt: null,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("OUT_REQUIRES_IN");
  });

  it("rejects ordering violations with effective sides", () => {
    const beforeIn = validateCorrectionAgainstSchedule({
      schedule: makeSchedule("2026-12-08"),
      now: NOW,
      proposedInAt: new Date("2026-12-08T10:00:00.000Z"),
      proposedOutAt: new Date("2026-12-08T03:00:00.000Z"),
      effectiveCheckInAt: null,
      effectiveCheckOutAt: null,
    });
    expect(beforeIn.ok).toBe(false);
    if (!beforeIn.ok) expect(beforeIn.code).toBe("OUT_BEFORE_IN");

    const afterOut = validateCorrectionAgainstSchedule({
      schedule: makeSchedule("2026-12-08"),
      now: NOW,
      proposedInAt: new Date("2026-12-08T05:00:00.000Z"),
      proposedOutAt: null,
      effectiveCheckInAt: null,
      effectiveCheckOutAt: new Date("2026-12-08T03:00:00.000Z"),
    });
    expect(afterOut.ok).toBe(false);
    if (!afterOut.ok) expect(afterOut.code).toBe("IN_AFTER_EFFECTIVE_OUT");
  });

  it("F3.2-REV-03: two-sided correction validates the proposed final pair", () => {
    const result = validateCorrectionAgainstSchedule({
      schedule: makeSchedule("2026-12-08"),
      now: NOW,
      proposedInAt: new Date("2026-12-08T05:00:00.000Z"),
      proposedOutAt: new Date("2026-12-08T10:00:00.000Z"),
      effectiveCheckInAt: null,
      // Old effective checkout earlier than the proposed in — must not reject.
      effectiveCheckOutAt: new Date("2026-12-08T03:00:00.000Z"),
    });
    expect(result.ok).toBe(true);
  });
});
