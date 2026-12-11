import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));

const { ensureSnapshotMock, resolveScheduleMock, resolveEffectiveMock, flagMock } =
  vi.hoisted(() => ({
    ensureSnapshotMock: vi.fn(),
    resolveScheduleMock: vi.fn(),
    resolveEffectiveMock: vi.fn(),
    flagMock: vi.fn(),
  }));

vi.mock("@/server/lib/attendance-schedule", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/server/lib/attendance-schedule")
  >();
  return {
    ...actual,
    ensureAttendanceDaySnapshot: ensureSnapshotMock,
    resolveAttendanceSchedule: resolveScheduleMock,
  };
});
vi.mock("@/server/lib/attendance-effective", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/server/lib/attendance-effective")
  >();
  return { ...actual, resolveEffectiveAttendance: resolveEffectiveMock };
});
vi.mock("@/server/lib/attendance-notification-rollout", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/server/lib/attendance-notification-rollout")
  >();
  return { ...actual, isFeatureEnabledForUser: flagMock };
});

import { evaluateAttendanceReminderJob } from "@/server/lib/attendance-reminders";
import { computeReminderStagePlans } from "@/server/lib/attendance-reminder-plan";
import {
  absensiKaryawan,
  attendanceReminderJobs,
  pengajuanCuti,
  users,
} from "@/server/db/schema";
import {
  PHASE4_SHIFTS,
  buildPhase4EffectiveDay,
  buildPhase4Schedule,
} from "@/__tests__/fixtures/attendance-phase4.fixtures";

const schedule = buildPhase4Schedule({ shift: PHASE4_SHIFTS.regularDay });
const stagePlan = computeReminderStagePlans(schedule)[0]!; // in_before

function makeJob(overrides: Record<string, unknown> = {}) {
  return {
    id: "job-1",
    userId: "u-p4",
    workDate: schedule.workDate,
    stage: "in_before",
    state: "pending",
    snapshotId: null,
    dueAt: stagePlan.dueAt,
    expiresAt: stagePlan.expiresAt,
    ...overrides,
  };
}

function makeTx(params: { job: ReturnType<typeof makeJob>; userActive: boolean }) {
  return {
    execute: vi.fn().mockResolvedValue(undefined),
    select: () => ({
      from: (table: unknown) => ({
        where: () => {
          if (table === attendanceReminderJobs) {
            return { for: async () => [params.job] };
          }
          if (table === users) {
            return { limit: async () => [{ isActive: params.userActive }] };
          }
          if (table === pengajuanCuti) {
            return { limit: async () => [] };
          }
          if (table === absensiKaryawan) {
            return Promise.resolve([]);
          }
          return { limit: async () => [] };
        },
      }),
    }),
  };
}

describe("F4.1-REV-01 — no snapshot before eligibility preflight", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    flagMock.mockResolvedValue(true);
    resolveScheduleMock.mockResolvedValue(schedule);
    ensureSnapshotMock.mockResolvedValue({
      snapshotId: "snap-1",
      schedule,
    });
    resolveEffectiveMock.mockResolvedValue(
      buildPhase4EffectiveDay({ schedule }),
    );
  });

  it("does not create a snapshot when the reminder feature is off", async () => {
    flagMock.mockResolvedValue(false);
    const tx = makeTx({ job: makeJob(), userActive: true });

    const result = await evaluateAttendanceReminderJob({
      jobId: "job-1",
      now: stagePlan.dueAt,
      executor: tx as never,
    });

    expect(result).toMatchObject({
      decision: "suppressed",
      reason: "FEATURE_DISABLED",
    });
    expect(ensureSnapshotMock).not.toHaveBeenCalled();
    expect(resolveEffectiveMock).not.toHaveBeenCalled();
  });

  it("does not create a snapshot when the user is inactive", async () => {
    const tx = makeTx({ job: makeJob(), userActive: false });

    const result = await evaluateAttendanceReminderJob({
      jobId: "job-1",
      now: stagePlan.dueAt,
      executor: tx as never,
    });

    expect(result).toMatchObject({
      decision: "suppressed",
      reason: "USER_INACTIVE",
    });
    expect(ensureSnapshotMock).not.toHaveBeenCalled();
  });

  it("does not create a snapshot before the job is due", async () => {
    const tx = makeTx({ job: makeJob(), userActive: true });

    const result = await evaluateAttendanceReminderJob({
      jobId: "job-1",
      now: new Date(stagePlan.dueAt.getTime() - 1),
      executor: tx as never,
    });

    expect(result).toMatchObject({
      decision: "suppressed",
      reason: "STAGE_NOT_DUE",
    });
    expect(ensureSnapshotMock).not.toHaveBeenCalled();
  });

  it("does not create a snapshot after expiry", async () => {
    const tx = makeTx({ job: makeJob(), userActive: true });

    const result = await evaluateAttendanceReminderJob({
      jobId: "job-1",
      now: new Date(stagePlan.expiresAt.getTime()),
      executor: tx as never,
    });

    expect(result).toMatchObject({
      decision: "expired",
      reason: "STAGE_EXPIRED",
    });
    expect(ensureSnapshotMock).not.toHaveBeenCalled();
  });

  it("creates the snapshot once on the eligible due path", async () => {
    const tx = makeTx({ job: makeJob(), userActive: true });

    const result = await evaluateAttendanceReminderJob({
      jobId: "job-1",
      now: stagePlan.dueAt,
      executor: tx as never,
    });

    expect(result).toMatchObject({ decision: "eligible", snapshotId: "snap-1" });
    expect(ensureSnapshotMock).toHaveBeenCalledTimes(1);
  });

  it("F4.3 dry-run evaluates eligibility without creating a snapshot", async () => {
    const tx = makeTx({ job: makeJob(), userActive: true });

    const result = await evaluateAttendanceReminderJob({
      jobId: "job-1",
      now: stagePlan.dueAt,
      executor: tx as never,
      dryRun: true,
    });

    expect(result).toMatchObject({ decision: "eligible", snapshotId: null });
    expect(ensureSnapshotMock).not.toHaveBeenCalled();
  });
});

describe("F4.2-REV-01 — actual time after the day lock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    flagMock.mockResolvedValue(true);
    resolveScheduleMock.mockResolvedValue(schedule);
    ensureSnapshotMock.mockResolvedValue({ snapshotId: "snap-1", schedule });
    resolveEffectiveMock.mockResolvedValue(
      buildPhase4EffectiveDay({ schedule }),
    );
  });

  it("uses wall-clock time after waiting for the lock and stops before emit at expiry", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(stagePlan.dueAt.getTime()));
      const tx = makeTx({ job: makeJob(), userActive: true });
      // Simulasikan kandidat menunggu lock hingga melewati expiry.
      tx.execute = vi.fn(async () => {
        vi.setSystemTime(new Date(stagePlan.expiresAt.getTime()));
      });

      const result = await evaluateAttendanceReminderJob({
        jobId: "job-1",
        executor: tx as never,
      });

      expect(result).toMatchObject({
        decision: "expired",
        reason: "STAGE_EXPIRED",
      });
      expect(ensureSnapshotMock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("F4.1-REV-05 — stage window recomputed from the actual schedule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    flagMock.mockResolvedValue(true);
    resolveScheduleMock.mockResolvedValue(schedule);
    ensureSnapshotMock.mockResolvedValue({ snapshotId: "snap-1", schedule });
    resolveEffectiveMock.mockResolvedValue(
      buildPhase4EffectiveDay({ schedule }),
    );
  });

  const laterSchedule = buildPhase4Schedule({
    shift: {
      code: "SHIFT_P4_LATE",
      startTime: "13:00",
      endTime: "22:00",
      endDayOffset: 0,
      workDate: schedule.workDate,
    },
  });
  const laterInBefore = computeReminderStagePlans(laterSchedule)[0]!; // 12:55/13:00

  it("reports NOT_DUE when the actual shift moved later than the stale projection", async () => {
    const tx = makeTx({ job: makeJob(), userActive: true });
    resolveScheduleMock.mockResolvedValue(laterSchedule);

    // Job proyeksi lama (09:00) sudah due pada 08:55, tetapi jadwal aktual mulai 13:00.
    const result = await evaluateAttendanceReminderJob({
      jobId: "job-1",
      now: stagePlan.dueAt,
      executor: tx as never,
    });

    expect(result).toMatchObject({
      decision: "suppressed",
      reason: "STAGE_NOT_DUE",
    });
    expect(result?.dueAt).toEqual(laterInBefore.dueAt);
    expect(ensureSnapshotMock).not.toHaveBeenCalled();
  });

  it("reports EXPIRED when the actual window closed despite a stale long expiry", async () => {
    const staleJob = makeJob({
      dueAt: stagePlan.dueAt,
      expiresAt: new Date(stagePlan.expiresAt.getTime() + 3 * 60 * 60 * 1000),
    });
    const tx = makeTx({ job: staleJob, userActive: true });

    // Jadwal aktual in_before berakhir 09:00; job lama mengaku expiry 12:00.
    const result = await evaluateAttendanceReminderJob({
      jobId: "job-1",
      now: new Date(stagePlan.expiresAt.getTime() + 60 * 60 * 1000),
      executor: tx as never,
    });

    expect(result).toMatchObject({
      decision: "expired",
      reason: "STAGE_EXPIRED",
    });
    expect(ensureSnapshotMock).not.toHaveBeenCalled();
  });

  it("declares eligible using the recomputed due time and snapshots the resolved schedule", async () => {
    const staleJob = makeJob({
      dueAt: new Date(stagePlan.dueAt.getTime() + 35 * 60 * 1000),
      expiresAt: new Date(stagePlan.expiresAt.getTime() + 60 * 60 * 1000),
    });
    const tx = makeTx({ job: staleJob, userActive: true });

    const result = await evaluateAttendanceReminderJob({
      jobId: "job-1",
      now: stagePlan.dueAt, // 08:55; job lama belum due (09:30)
      executor: tx as never,
    });

    expect(result).toMatchObject({
      decision: "eligible",
      dueAt: stagePlan.dueAt,
    });
    expect(ensureSnapshotMock).toHaveBeenCalledTimes(1);
    expect(ensureSnapshotMock.mock.calls[0]![4]).toMatchObject({
      resolved: schedule,
    });
  });
});
