import { describe, expect, it } from "vitest";

import { computeReminderStagePlans } from "@/server/lib/attendance-reminder-plan";
import { parseIsoDateTimeInJakarta } from "@/lib/utils";
import {
  PHASE4_SHIFTS,
  buildPhase4Schedule,
} from "@/__tests__/fixtures/attendance-phase4.fixtures";
import type { AttendanceReminderStage } from "@/server/lib/attendance-eligibility";

function byStage(
  plans: ReturnType<typeof computeReminderStagePlans>,
): Record<AttendanceReminderStage, { dueAt: Date; expiresAt: Date }> {
  return Object.fromEntries(
    plans.map((p) => [p.stage, { dueAt: p.dueAt, expiresAt: p.expiresAt }]),
  ) as Record<AttendanceReminderStage, { dueAt: Date; expiresAt: Date }>;
}

function wib(date: string, time: string): Date {
  return parseIsoDateTimeInJakarta(date, time);
}

describe("F4.1 M-01 — reminder stage timing (D-07)", () => {
  it("schedule 09:00–18:00 yields 08:45/09:30/18:05/18:30 WIB", () => {
    const schedule = buildPhase4Schedule({ shift: PHASE4_SHIFTS.regularDay });
    const stages = byStage(computeReminderStagePlans(schedule));

    expect(stages.in_before.dueAt).toEqual(wib("2026-12-15", "08:45"));
    expect(stages.in_before.expiresAt).toEqual(wib("2026-12-15", "09:00"));
    expect(stages.in_followup.dueAt).toEqual(wib("2026-12-15", "09:30"));
    expect(stages.in_followup.expiresAt).toEqual(wib("2026-12-15", "09:40"));
    expect(stages.out_after.dueAt).toEqual(wib("2026-12-15", "18:05"));
    expect(stages.out_after.expiresAt).toEqual(wib("2026-12-15", "18:15"));
    expect(stages.out_followup.dueAt).toEqual(wib("2026-12-15", "18:30"));
    expect(stages.out_followup.expiresAt).toEqual(wib("2026-12-15", "18:40"));
  });

  it("overnight 22:00–06:00 (+1) schedules out stages on the next day", () => {
    const schedule = buildPhase4Schedule({ shift: PHASE4_SHIFTS.overnight });
    const stages = byStage(computeReminderStagePlans(schedule));

    expect(stages.in_before.dueAt).toEqual(wib("2026-12-15", "21:45"));
    expect(stages.in_before.expiresAt).toEqual(wib("2026-12-15", "22:00"));
    expect(stages.in_followup.dueAt).toEqual(wib("2026-12-15", "22:30"));
    expect(stages.in_followup.expiresAt).toEqual(wib("2026-12-15", "22:40"));
    expect(stages.out_after.dueAt).toEqual(wib("2026-12-16", "06:05"));
    expect(stages.out_after.expiresAt).toEqual(wib("2026-12-16", "06:15"));
    expect(stages.out_followup.dueAt).toEqual(wib("2026-12-16", "06:30"));
    expect(stages.out_followup.expiresAt).toEqual(wib("2026-12-16", "06:40"));
  });

  it("midnight 00:00–08:00 opens the in_before stage on the previous day", () => {
    const schedule = buildPhase4Schedule({ shift: PHASE4_SHIFTS.midnight });
    const stages = byStage(computeReminderStagePlans(schedule));

    expect(stages.in_before.dueAt).toEqual(wib("2026-12-14", "23:45"));
    expect(stages.in_before.expiresAt).toEqual(wib("2026-12-15", "00:00"));
    expect(stages.out_after.dueAt).toEqual(wib("2026-12-15", "08:05"));
    expect(stages.out_followup.dueAt).toEqual(wib("2026-12-15", "08:30"));
  });

  it("only schedules the in_before expiry exactly at shift start", () => {
    const stages = byStage(
      computeReminderStagePlans(buildPhase4Schedule({ shift: PHASE4_SHIFTS.regularDay })),
    );
    // Tiga tahap lain expire 10 menit setelah due.
    expect(stages.in_followup.expiresAt.getTime()).toBe(
      stages.in_followup.dueAt.getTime() + 10 * 60 * 1000,
    );
    expect(stages.out_after.expiresAt.getTime()).toBe(
      stages.out_after.dueAt.getTime() + 10 * 60 * 1000,
    );
    expect(stages.out_followup.expiresAt.getTime()).toBe(
      stages.out_followup.dueAt.getTime() + 10 * 60 * 1000,
    );
  });

  it("produces no stages for non-work states (off/holiday/unresolved)", () => {
    for (const state of ["off", "holiday", "unresolved_roster", "legacy"] as const) {
      expect(computeReminderStagePlans(buildPhase4Schedule({ state }))).toEqual([]);
    }
  });

  it("uses the first and last remaining work intervals after partial leave", () => {
    const workDate = "2026-12-15";
    const schedule = buildPhase4Schedule({ shift: PHASE4_SHIFTS.regularDay });
    const stages = byStage(computeReminderStagePlans({
      ...schedule,
      currentLeave: "partial",
      currentRequiredIntervals: [
        { start: wib(workDate, "10:00"), end: wib(workDate, "12:00") },
        { start: wib(workDate, "13:00"), end: wib(workDate, "17:00") },
      ],
    }));
    expect(stages.in_before.dueAt).toEqual(wib(workDate, "09:45"));
    expect(stages.in_followup.dueAt).toEqual(wib(workDate, "10:30"));
    expect(stages.out_after.dueAt).toEqual(wib(workDate, "17:05"));
    expect(stages.out_followup.dueAt).toEqual(wib(workDate, "17:30"));
  });

  it("clips late-night reminders at the regular clock cutoff", () => {
    const workDate = "2026-12-15";
    const schedule = buildPhase4Schedule({
      shift: { ...PHASE4_SHIFTS.regularDay, startTime: "23:05", endTime: "23:50" },
    });
    const plans = computeReminderStagePlans(schedule);
    expect(plans.map(({ stage }) => stage)).not.toContain("out_followup");
    expect(byStage(plans).out_after.expiresAt).toEqual(wib("2026-12-16", "00:00"));
  });
});
