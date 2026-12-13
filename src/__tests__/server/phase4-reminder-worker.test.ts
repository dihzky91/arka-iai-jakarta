import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));

import {
  ATTENDANCE_REMINDER_ENTITY_TYPE,
  buildAttendanceReminderContent,
  buildAttendanceReminderEventKey,
  getAttendanceReminderProjectionRange,
  resolveReminderJobUpdate,
  type ReminderJobEvaluation,
} from "@/server/lib/attendance-reminders";
import { getNotificationTargetUrl } from "@/lib/notifications";
import {
  getMonthIndexForWorkDate,
  normalizeWorkDate,
  pickVisibleFocusTarget,
} from "@/lib/absensi-focus";
import { computeReminderStagePlans } from "@/server/lib/attendance-reminder-plan";
import {
  PHASE4_SHIFTS,
  buildPhase4Schedule,
} from "@/__tests__/fixtures/attendance-phase4.fixtures";

const schedule = buildPhase4Schedule({ shift: PHASE4_SHIFTS.regularDay });
const inBefore = computeReminderStagePlans(schedule)[0]!;

function evaluation(
  overrides: Partial<ReminderJobEvaluation> = {},
): ReminderJobEvaluation {
  return {
    jobId: "job-1",
    state: "pending",
    decision: "eligible",
    snapshotId: "snap-1",
    dueAt: inBefore.dueAt,
    expiresAt: inBefore.expiresAt,
    ...overrides,
  };
}

describe("F4.2 — reminder notification contract", () => {
  it("uses the ARCHITECTURE event key and attendance entity type", () => {
    expect(buildAttendanceReminderEventKey("2026-12-15", "in_before")).toBe(
      "attendance-reminder:2026-12-15:in_before",
    );
    expect(ATTENDANCE_REMINDER_ENTITY_TYPE).toBe("attendance_reminder");
  });

  it("builds distinct Indonesian copy per stage", () => {
    expect(buildAttendanceReminderContent("in_before").title).toBe(
      "Pengingat Masuk",
    );
    expect(buildAttendanceReminderContent("in_followup").title).toBe(
      "Clock-In Belum Tercatat",
    );
    expect(buildAttendanceReminderContent("out_after").title).toBe(
      "Pengingat Pulang",
    );
    expect(buildAttendanceReminderContent("out_followup").title).toBe(
      "Clock-Out Belum Tercatat",
    );
  });

  it("M-08: CTA targets the exact work date on /absensi", () => {
    const target = getNotificationTargetUrl({
      type: "absensi_reminder",
      entitasType: "attendance_reminder",
      entitasId: "2026-12-15",
    } as never);
    expect(target).toBe("/absensi?date=2026-12-15");
  });
});

describe("F4.2-REV-02 — projection range includes yesterday", () => {
  it("starts from the previous WIB day so overnight out stages survive recovery", () => {
    // 2026-12-16 00:30 WIB (masih dini hari setelah tengah malam).
    const now = new Date("2026-12-15T17:30:00.000Z");
    expect(getAttendanceReminderProjectionRange(now)).toEqual({
      from: "2026-12-15",
      to: "2026-12-22",
    });
  });
});

describe("F4.2-REV-03 — work date focus helper", () => {
  it("validates real calendar dates", () => {
    expect(normalizeWorkDate("2026-12-15")).toBe("2026-12-15");
    expect(normalizeWorkDate("2026-02-30")).toBeNull();
    expect(normalizeWorkDate("15-12-2026")).toBeNull();
    expect(normalizeWorkDate(null)).toBeNull();
  });

  it("keeps distinct dates in the same month addressable", () => {
    const first = normalizeWorkDate("2026-12-15");
    const second = normalizeWorkDate("2026-12-16");
    expect(first).not.toBe(second);
    expect(getMonthIndexForWorkDate(first!)).toEqual(
      getMonthIndexForWorkDate(second!),
    );
  });

  it("scrolls the visible desktop row, not the hidden mobile card", () => {
    const hiddenMobile = { getClientRects: () => [] } as unknown as Element;
    const visibleDesktop = {
      getClientRects: () => [{ width: 1, height: 1 }],
    } as unknown as Element;
    expect(pickVisibleFocusTarget([hiddenMobile, visibleDesktop])).toBe(
      visibleDesktop,
    );

    const visibleMobile = {
      getClientRects: () => [{ width: 1, height: 1 }],
    } as unknown as Element;
    const hiddenDesktop = { getClientRects: () => [] } as unknown as Element;
    expect(pickVisibleFocusTarget([hiddenDesktop, visibleMobile])).toBe(
      visibleMobile,
    );
  });
});

describe("F4.2 — job ledger transitions", () => {
  it("keeps eligible jobs for the enqueue path (handled by worker)", () => {
    expect(resolveReminderJobUpdate(evaluation())).toEqual({ type: "keep" });
  });

  it("reschedules STAGE_NOT_DUE from the actual schedule instead of terminalizing", () => {
    const update = resolveReminderJobUpdate(
      evaluation({
        decision: "suppressed",
        reason: "STAGE_NOT_DUE",
        dueAt: new Date("2026-12-15T06:00:00.000Z"),
        expiresAt: new Date("2026-12-15T06:10:00.000Z"),
      }),
    );
    expect(update).toEqual({
      type: "reschedule",
      dueAt: new Date("2026-12-15T06:00:00.000Z"),
      expiresAt: new Date("2026-12-15T06:10:00.000Z"),
    });
  });

  it("records expired jobs with the real stage window", () => {
    expect(
      resolveReminderJobUpdate(
        evaluation({ decision: "expired", reason: "STAGE_EXPIRED" }),
      ),
    ).toMatchObject({
      type: "expired",
      reason: "STAGE_EXPIRED",
      snapshotId: "snap-1",
    });
  });

  it("records suppression reasons and keeps evaluation reasons distinct from calendar rebuild", () => {
    const update = resolveReminderJobUpdate(
      evaluation({ decision: "suppressed", reason: "SIDE_ALREADY_RECORDED" }),
    );
    expect(update).toMatchObject({
      type: "suppressed",
      reason: "SIDE_ALREADY_RECORDED",
    });
    expect(update).not.toMatchObject({
      reason: "NONWORK_OR_HOLIDAY_OR_REBUILD",
    });
  });

  it("does not change terminal jobs", () => {
    expect(
      resolveReminderJobUpdate(
        evaluation({ decision: "terminal", reason: "TERMINAL" }),
      ),
    ).toEqual({ type: "keep" });
  });
});
