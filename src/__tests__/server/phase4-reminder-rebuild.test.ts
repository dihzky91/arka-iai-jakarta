import { describe, expect, it } from "vitest";

import {
  CALENDAR_REBUILD_SUPPRESSION_REASON,
  computeReminderStagePlans,
  planReminderJobsFromSchedules,
  planReminderRebuildActions,
  type ExistingReminderJob,
  type PlannedReminderJob,
  type ReminderRebuildAction,
} from "@/server/lib/attendance-reminder-plan";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";
import {
  PHASE4_SHIFTS,
  buildPhase4Schedule,
} from "@/__tests__/fixtures/attendance-phase4.fixtures";

function plannedJobs(
  userId: string,
  schedule: ResolvedAttendanceSchedule,
): PlannedReminderJob[] {
  return computeReminderStagePlans(schedule).map((plan) => ({
    userId,
    workDate: schedule.workDate,
    stage: plan.stage,
    dueAt: plan.dueAt,
    expiresAt: plan.expiresAt,
  }));
}

describe("F4.1 — reminder projection planning", () => {
  it("plans four jobs for a scheduled day and none for non-work states", () => {
    const regular = buildPhase4Schedule({ shift: PHASE4_SHIFTS.regularDay });
    const map = new Map<string, ResolvedAttendanceSchedule>([
      [`u-p4:${regular.workDate}`, regular],
      [
        "u-p4:2026-12-16",
        buildPhase4Schedule({ workDate: "2026-12-16", state: "off" }),
      ],
      [
        "u-p4:2026-12-17",
        buildPhase4Schedule({ workDate: "2026-12-17", state: "holiday" }),
      ],
    ]);

    const planned = planReminderJobsFromSchedules(map);
    expect(planned).toHaveLength(4);
    expect(planned.map((p) => p.stage).sort()).toEqual([
      "in_before",
      "in_followup",
      "out_after",
      "out_followup",
    ]);
    expect(planned.every((p) => p.userId === "u-p4")).toBe(true);
    expect(planned.every((p) => p.workDate === "2026-12-15")).toBe(true);
  });

  it("keeps overnight out stages on the following work date", () => {
    const overnight = buildPhase4Schedule({ shift: PHASE4_SHIFTS.overnight });
    const planned = planReminderJobsFromSchedules(
      new Map([[`u-p4:${overnight.workDate}`, overnight]]),
    );
    const outAfter = planned.find((p) => p.stage === "out_after")!;
    expect(outAfter.workDate).toBe("2026-12-15");
    expect(outAfter.dueAt.toISOString()).toBe("2026-12-15T23:05:00.000Z");
  });
});

describe("F4.1 — rebuild preserves terminal and leased jobs", () => {
  const schedule = buildPhase4Schedule({ shift: PHASE4_SHIFTS.regularDay });
  const planned = plannedJobs("u-p4", schedule);

  function existing(
    stage: PlannedReminderJob["stage"],
    state: string,
    dueAt = planned.find((p) => p.stage === stage)!.dueAt,
    lastReason: string | null = null,
  ): ExistingReminderJob {
    const p = planned.find((item) => item.stage === stage)!;
    return {
      id: `job-${stage}`,
      userId: "u-p4",
      workDate: "2026-12-15",
      stage,
      state,
      dueAt,
      expiresAt: p.expiresAt,
      lastReason,
    };
  }

  it("inserts all planned jobs when none exist", () => {
    const actions = planReminderRebuildActions([], planned);
    expect(actions.filter((a) => a.type === "insert")).toHaveLength(4);
  });

  it("keeps emitted/expired jobs even when the schedule would change", () => {
    const emitted = existing("in_before", "emitted");
    const expired = existing("in_followup", "expired");
    // Due digeser agar update akan terdeteksi bila bukan terminal.
    const changedPlan = planned.map((p) =>
      p.stage === "in_before"
        ? { ...p, dueAt: new Date(p.dueAt.getTime() + 60_000) }
        : p,
    );
    const actions = planReminderRebuildActions([emitted, expired], changedPlan);
    const byId = new Map(actions.map((a) => [("id" in a ? a.id : a.planned.stage), a]));
    expect(byId.get("job-in_before")?.type).toBe("keep");
    expect(byId.get("job-in_followup")?.type).toBe("keep");
    expect(actions.some((a) => a.type === "update")).toBe(false);
  });

  it("keeps a leased job untouched", () => {
    const leased = existing("out_after", "leased");
    const actions = planReminderRebuildActions([leased], planned);
    const kept = actions.filter((a) => a.type === "keep") as Array<{ id: string }>;
    expect(kept.map((a) => a.id)).toContain("job-out_after");
  });

  it("updates a pending job when due/expiry shifts", () => {
    const pending = existing("in_before", "pending");
    const shifted = planned.map((p) =>
      p.stage === "in_before"
        ? {
            ...p,
            dueAt: new Date(p.dueAt.getTime() + 5 * 60_000),
            expiresAt: new Date(p.expiresAt.getTime() + 5 * 60_000),
          }
        : p,
    );
    const actions = planReminderRebuildActions([pending], shifted);
    const update = actions.find((a) => a.type === "update");
    expect(update).toMatchObject({ type: "update", id: "job-in_before" });
  });

  it("suppresses a pending job whose date is no longer scheduled", () => {
    // Tanggal berubah menjadi off -> planned kosong -> job pending harus suppressed.
    const pending = existing("out_after", "pending");
    const actions = planReminderRebuildActions([pending], []);
    expect(actions).toEqual([
      { type: "suppress", id: "job-out_after", reason: "NONWORK_OR_HOLIDAY_OR_REBUILD" },
    ]);
  });

  it("keeps a terminal job whose date is no longer scheduled", () => {
    const emitted = existing("out_after", "suppressed");
    const actions = planReminderRebuildActions([emitted], []);
    expect(actions).toEqual([{ type: "keep", id: "job-out_after" }]);
  });

  it("REV-06: reactivates a calendar-suppressed job when the date returns to work before expiry", () => {
    const suppressed = existing(
      "in_before",
      "suppressed",
      planned[0]!.dueAt,
      CALENDAR_REBUILD_SUPPRESSION_REASON,
    );
    const now = new Date(planned[0]!.dueAt.getTime() - 10 * 60_000);

    const actions = planReminderRebuildActions([suppressed], planned, now);

    expect(actions.find((a) => a.type === "reactivate")).toMatchObject({
      type: "reactivate",
      id: "job-in_before",
    });
  });

  it("REV-06: keeps evaluation-terminal suppressed jobs (different reason)", () => {
    const evaluationSuppressed = existing(
      "in_before",
      "suppressed",
      planned[0]!.dueAt,
      "HOLIDAY",
    );
    const now = new Date(planned[0]!.dueAt.getTime() - 60_000);

    const actions = planReminderRebuildActions(
      [evaluationSuppressed],
      planned,
      now,
    );

    expect(
      actions.find((a) => a.type === "keep" && a.id === "job-in_before"),
    ).toEqual({ type: "keep", id: "job-in_before" });
    expect(actions.some((a) => a.type === "reactivate")).toBe(false);
  });

  it("REV-06: does not reactivate a calendar-suppressed job after expiry", () => {
    const plan = planned.find((p) => p.stage === "out_after")!;
    const suppressed = existing(
      "out_after",
      "suppressed",
      plan.dueAt,
      CALENDAR_REBUILD_SUPPRESSION_REASON,
    );
    const now = new Date(plan.expiresAt.getTime());

    const actions = planReminderRebuildActions([suppressed], planned, now);

    expect(
      actions.find((a) => a.type === "keep" && a.id === "job-out_after"),
    ).toEqual({ type: "keep", id: "job-out_after" });
    expect(actions.some((a) => a.type === "reactivate")).toBe(false);
  });

  it("REV-06: holiday add then remove before due restores one job per stage", () => {
    const beforeDue = new Date(planned[0]!.dueAt.getTime() - 15 * 60_000);
    const store = new Map<string, ExistingReminderJob>();
    const keyOf = (p: PlannedReminderJob) =>
      `${p.userId}:${p.workDate}:${p.stage}`;

    const apply = (actions: ReminderRebuildAction[]) => {
      for (const action of actions) {
        if (action.type === "insert") {
          store.set(keyOf(action.planned), {
            id: `job-${action.planned.stage}`,
            userId: action.planned.userId,
            workDate: action.planned.workDate,
            stage: action.planned.stage,
            state: "pending",
            dueAt: action.planned.dueAt,
            expiresAt: action.planned.expiresAt,
            lastReason: null,
          });
        } else if (action.type === "suppress") {
          const job = [...store.values()].find((j) => j.id === action.id)!;
          job.state = "suppressed";
          job.lastReason = action.reason;
        } else if (action.type === "reactivate") {
          const job = [...store.values()].find((j) => j.id === action.id)!;
          job.state = "pending";
          job.dueAt = action.planned.dueAt;
          job.expiresAt = action.planned.expiresAt;
          job.lastReason = null;
        } else if (action.type === "update") {
          const job = [...store.values()].find((j) => j.id === action.id)!;
          job.dueAt = action.planned.dueAt;
          job.expiresAt = action.planned.expiresAt;
        }
      }
    };

    // 1. Proyeksi hari kerja.
    apply(planReminderRebuildActions([], planned, beforeDue));
    expect([...store.values()].filter((j) => j.state === "pending")).toHaveLength(4);

    // 2. Libur ditambahkan -> seluruh job pending menjadi suppressed kalender.
    apply(planReminderRebuildActions([...store.values()], [], beforeDue));
    expect([...store.values()]).toHaveLength(4);
    expect(
      [...store.values()].every(
        (j) =>
          j.state === "suppressed" &&
          j.lastReason === CALENDAR_REBUILD_SUPPRESSION_REASON,
      ),
    ).toBe(true);

    // 3. Libur dihapus sebelum due -> satu job per tahap kembali pending.
    apply(planReminderRebuildActions([...store.values()], planned, beforeDue));
    expect([...store.values()].filter((j) => j.state === "pending")).toHaveLength(4);
    expect([...store.values()].every((j) => j.lastReason === null)).toBe(true);
  });
});
