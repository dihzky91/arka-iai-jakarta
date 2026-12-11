import { describe, expect, it } from "vitest";

import {
  deriveLocalLeaveContext,
  evaluateReminderEligibility,
  type AttendanceReminderStage,
  type ReminderEligibilityInput,
} from "@/server/lib/attendance-eligibility";
import { computeReminderStagePlans } from "@/server/lib/attendance-reminder-plan";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";
import {
  PHASE4_LEAVE_ROWS,
  PHASE4_SHIFTS,
  buildPhase4EffectiveDay,
  buildPhase4Schedule,
} from "@/__tests__/fixtures/attendance-phase4.fixtures";

function baseInput(
  stage: AttendanceReminderStage = "in_before",
  schedule: ResolvedAttendanceSchedule = buildPhase4Schedule(),
): ReminderEligibilityInput {
  const plan = computeReminderStagePlans(schedule).find((p) => p.stage === stage)!;
  const fallback = computeReminderStagePlans(buildPhase4Schedule()).find(
    (p) => p.stage === stage,
  )!;
  const timing = plan ?? fallback;
  return {
    stage,
    featureEnabled: true,
    userActive: true,
    schedule,
    effective: buildPhase4EffectiveDay({ schedule }),
    approvedFullDayLeave: false,
    localLeave: { fullDayStatuses: [], partialWindows: [] },
    dueAt: timing.dueAt,
    expiresAt: timing.expiresAt,
    now: timing.dueAt,
  };
}

describe("F4.1 M-02/M-03 — reminder eligibility & D-07 exclusions", () => {
  it("is eligible at due time when worked normally", () => {
    expect(evaluateReminderEligibility(baseInput("in_before")).eligible).toBe(true);
    expect(evaluateReminderEligibility(baseInput("out_after")).eligible).toBe(true);
  });

  it("suppresses when the feature or user is unavailable", () => {
    expect(
      evaluateReminderEligibility({ ...baseInput(), featureEnabled: false }),
    ).toEqual({ eligible: false, reason: "FEATURE_DISABLED" });
    expect(
      evaluateReminderEligibility({ ...baseInput(), userActive: false }),
    ).toEqual({ eligible: false, reason: "USER_INACTIVE" });
  });

  it("excludes holiday, off, and unresolved roster but honors working override", () => {
    expect(
      evaluateReminderEligibility({
        ...baseInput("in_before", buildPhase4Schedule({ state: "holiday" })),
      }),
    ).toEqual({ eligible: false, reason: "HOLIDAY" });
    expect(
      evaluateReminderEligibility({
        ...baseInput("in_before", buildPhase4Schedule({ state: "off" })),
      }),
    ).toEqual({ eligible: false, reason: "INVALID_OR_NONWORK" });
    expect(
      evaluateReminderEligibility({
        ...baseInput("in_before", buildPhase4Schedule({ state: "unresolved_roster" })),
      }),
    ).toEqual({ eligible: false, reason: "INVALID_OR_NONWORK" });

    const override = buildPhase4Schedule({
      state: "scheduled",
      holidayLabel: "Piket Libur",
      holidaySource: "working_override",
    });
    expect(
      evaluateReminderEligibility(baseInput("in_before", override)).eligible,
    ).toBe(true);
  });

  it("excludes approved full-day cuti and local full-day izin/sakit", () => {
    expect(
      evaluateReminderEligibility({ ...baseInput(), approvedFullDayLeave: true }),
    ).toEqual({ eligible: false, reason: "APPROVED_FULL_DAY_LEAVE" });

    const localLeave = deriveLocalLeaveContext(
      PHASE4_LEAVE_ROWS.fullDayIzin,
      "2026-12-15",
    );
    expect(
      evaluateReminderEligibility({ ...baseInput(), localLeave }),
    ).toEqual({ eligible: false, reason: "LOCAL_FULL_DAY_LEAVE" });

    const sakit = deriveLocalLeaveContext(
      PHASE4_LEAVE_ROWS.fullDaySakit,
      "2026-12-15",
    );
    expect(
      evaluateReminderEligibility({ ...baseInput(), localLeave: sakit }),
    ).toEqual({ eligible: false, reason: "LOCAL_FULL_DAY_LEAVE" });
  });

  it("partial-day leave only suppresses the covered schedule side", () => {
    const morning = deriveLocalLeaveContext(
      PHASE4_LEAVE_ROWS.partialMorning,
      "2026-12-15",
    );
    // Izin 08:00–12:00 menutup jadwal masuk 09:00, tetapi tidak menutup pulang 18:00.
    expect(
      evaluateReminderEligibility({ ...baseInput("in_before"), localLeave: morning }),
    ).toEqual({ eligible: false, reason: "PARTIAL_LEAVE_SIDE" });
    expect(
      evaluateReminderEligibility({ ...baseInput("out_after"), localLeave: morning })
        .eligible,
    ).toBe(true);

    const evening = deriveLocalLeaveContext(
      PHASE4_LEAVE_ROWS.partialEvening,
      "2026-12-15",
    );
    // Izin/sakit 12:00–23:00 menutup jadwal pulang 18:00, tetapi tidak menutup masuk 09:00.
    expect(
      evaluateReminderEligibility({ ...baseInput("out_after"), localLeave: evening }),
    ).toEqual({ eligible: false, reason: "PARTIAL_LEAVE_SIDE" });
    expect(
      evaluateReminderEligibility({ ...baseInput("in_before"), localLeave: evening })
        .eligible,
    ).toBe(true);
  });

  it("suppresses the side already satisfied by ARKA, manual, or approved correction", () => {
    const schedule = buildPhase4Schedule();
    const inRecorded = baseInput("in_before", schedule);
    inRecorded.effective = buildPhase4EffectiveDay({
      schedule,
      checkInAt: new Date("2026-12-15T02:30:00.000Z"),
      checkInSource: "correction",
    });
    expect(evaluateReminderEligibility(inRecorded)).toEqual({
      eligible: false,
      reason: "SIDE_ALREADY_RECORDED",
    });
    // Sisi pulang belum terpenuhi -> tahap pulang tetap eligible.
    expect(
      evaluateReminderEligibility({ ...inRecorded, stage: "out_after" }).eligible,
    ).toBe(true);

    const outRecorded = baseInput("out_after", schedule);
    outRecorded.effective = buildPhase4EffectiveDay({
      schedule,
      checkOutAt: new Date("2026-12-15T11:00:00.000Z"),
      checkOutSource: "manual",
    });
    expect(evaluateReminderEligibility(outRecorded)).toEqual({
      eligible: false,
      reason: "SIDE_ALREADY_RECORDED",
    });
  });

  it("does not let historical DingTalk withhold a reminder (resolver excludes it)", () => {
    // Resolver efektif sudah membuang sumber DingTalk, sehingga kedua sisi null.
    const input = baseInput("in_before");
    input.effective = buildPhase4EffectiveDay({ schedule: input.schedule });
    expect(evaluateReminderEligibility(input).eligible).toBe(true);
  });

  it("withholds both sides when the effective day has a conflict", () => {
    const input = baseInput("in_before");
    input.effective = buildPhase4EffectiveDay({
      schedule: input.schedule,
      conflictReason: "AMBIGUOUS_WORK_DATE",
    });
    expect(evaluateReminderEligibility(input)).toEqual({
      eligible: false,
      reason: "SIDE_CONFLICT",
    });
  });

  it("enforces due and expiry boundaries", () => {
    const input = baseInput("in_followup");
    expect(
      evaluateReminderEligibility({
        ...input,
        now: new Date(input.dueAt.getTime() - 1),
      }),
    ).toEqual({ eligible: false, reason: "STAGE_NOT_DUE" });
    expect(
      evaluateReminderEligibility({
        ...input,
        now: new Date(input.dueAt.getTime() + 1),
      }).eligible,
    ).toBe(true);
    expect(
      evaluateReminderEligibility({
        ...input,
        now: new Date(input.expiresAt.getTime()),
      }),
    ).toEqual({ eligible: false, reason: "STAGE_EXPIRED" });
  });

  it("keeps overnight out stages eligible on the next WIB day", () => {
    const schedule = buildPhase4Schedule({ shift: PHASE4_SHIFTS.overnight });
    const input = baseInput("out_after", schedule);
    // due 2026-12-16 06:05 WIB
    expect(input.dueAt.toISOString()).toBe("2026-12-15T23:05:00.000Z");
    expect(evaluateReminderEligibility(input).eligible).toBe(true);
  });
});
