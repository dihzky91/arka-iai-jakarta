import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/lib/dashboard-revalidate", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({
  revalidateDashboardTag: vi.fn(),
}));

const {
  dbMock,
  requireExplicitCapabilityMock,
  requireSessionMock,
  userHasExplicitCapabilityMock,
  writeAuditLogMock,
  emitNotificationMock,
  ensureAttendanceDaySnapshotMock,
  acquireAttendanceDayLockMock,
  resolveAttendanceScheduleMock,
  resolveEffectiveAttendanceMock,
} = vi.hoisted(() => ({
  dbMock: { transaction: vi.fn(), select: vi.fn() },
  requireExplicitCapabilityMock: vi.fn(),
  requireSessionMock: vi.fn(),
  userHasExplicitCapabilityMock: vi.fn(),
  writeAuditLogMock: vi.fn(),
  emitNotificationMock: vi.fn(),
  ensureAttendanceDaySnapshotMock: vi.fn(),
  acquireAttendanceDayLockMock: vi.fn(),
  resolveAttendanceScheduleMock: vi.fn(),
  resolveEffectiveAttendanceMock: vi.fn(),
}));

vi.mock("@/server/db", () => ({ db: dbMock }));
vi.mock("@/server/lib/employee-identity", () => ({ employeeExists: vi.fn().mockResolvedValue(true) }));
vi.mock("@/server/actions/auth", () => ({
  requireExplicitCapability: requireExplicitCapabilityMock,
  requireSession: requireSessionMock,
}));
vi.mock("@/server/lib/user-capabilities", () => ({
  userHasExplicitCapability: userHasExplicitCapabilityMock,
}));
vi.mock("@/server/lib/audit", () => ({ writeAuditLog: writeAuditLogMock }));
vi.mock("@/server/lib/attendance-notification-rollout", () => ({
  isFeatureEnabledForUser: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/server/lib/notifications", () => ({
  emitNotification: emitNotificationMock,
  revalidateNotificationPaths: vi.fn(),
}));
vi.mock("@/server/lib/attendance-schedule", () => ({
  acquireAttendanceDayLock: acquireAttendanceDayLockMock,
  ensureAttendanceDaySnapshot: ensureAttendanceDaySnapshotMock,
  resolveAttendanceSchedule: resolveAttendanceScheduleMock,
}));
vi.mock("@/server/lib/attendance-effective", () => ({
  resolveEffectiveAttendance: resolveEffectiveAttendanceMock,
}));

import {
  cancelAttendanceCorrection,
  decideAttendanceCorrection,
  getAttendanceCorrectionDetail,
  listAttendanceCorrections,
  reassignAttendanceCorrection,
  submitAttendanceCorrection,
} from "@/server/actions/attendance-correction";
import {
  attendanceCorrectionEffective,
  attendanceCorrectionEvents,
  attendanceCorrectionRequests,
  attendanceGroupVersions,
} from "@/server/db/schema";
import { computeAttendanceCorrectionRequestHash } from "@/server/lib/attendance-correction";
import { computeShiftInstants } from "@/lib/absensi-utils";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";

const WORK_DATE = "2026-12-08";

function makeSchedule(
  overrides: Partial<ResolvedAttendanceSchedule> = {},
): ResolvedAttendanceSchedule {
  const instants = computeShiftInstants(WORK_DATE, {
    startTime: "09:00",
    endTime: "18:00",
    endDayOffset: 0,
  });
  return {
    workDate: WORK_DATE,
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

function emptyEffective(overrides: Record<string, unknown> = {}) {
  return {
    userId: "u-req",
    workDate: WORK_DATE,
    schedule: makeSchedule(),
    checkIn: { at: null, source: null, evidenceId: null },
    checkOut: { at: null, source: null, evidenceId: null },
    status: null,
    modeKerja: "wfo",
    lateMinutes: 0,
    jarakMasukMeter: null,
    jarakPulangMeter: null,
    catatan: null,
    conflictReason: null,
    arkaRecordId: null,
    ...overrides,
  };
}

function chain(rows: unknown[]) {
  return Object.assign(Promise.resolve(rows), {
    limit: () => Promise.resolve(rows),
    for: () => Promise.resolve(rows),
    orderBy: () => ({
      limit: () => ({ offset: () => Promise.resolve(rows) }),
    }),
  });
}

function makeFakeTx(queues: Map<unknown, unknown[][]>) {
  const counters = new Map<unknown, number>();
  const inserts: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const updates: Array<{ table: unknown; values: Record<string, unknown> }> = [];

  const tx = {
    execute: vi.fn().mockResolvedValue(undefined),
    select: () => ({
      from: (table: unknown) => ({
        where: () => {
          const list = queues.get(table) ?? [];
          const index = counters.get(table) ?? 0;
          counters.set(table, index + 1);
          return chain(list[index] ?? []);
        },
      }),
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        inserts.push({ table, values });
        return { onConflictDoUpdate: async () => undefined };
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          updates.push({ table, values });
        },
      }),
    }),
  };

  return { tx, inserts, updates };
}

function installTx(queues: Map<unknown, unknown[][]>) {
  const fake = makeFakeTx(queues);
  dbMock.transaction.mockImplementation(
    async (cb: (tx: unknown) => Promise<unknown>) => cb(fake.tx),
  );
  return fake;
}

const validSubmitInput = {
  workDate: WORK_DATE,
  proposedInAt: "2026-12-08T02:00:00.000Z",
  proposedOutAt: "2026-12-08T11:00:00.000Z",
  reason: "Lupa clock-in dan clock-out.",
  clientRequestId: "cr-1",
};

describe("F3.2 — attendance correction actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireExplicitCapabilityMock.mockResolvedValue({ user: { id: "u-req" } });
    requireSessionMock.mockResolvedValue({ user: { id: "u-req" } });
    userHasExplicitCapabilityMock.mockResolvedValue(true);
    writeAuditLogMock.mockResolvedValue(undefined);
    emitNotificationMock.mockResolvedValue({
      eventId: "evt",
      inboxId: "inbox",
      accepted: true,
      duplicate: false,
      enqueuedPushCount: 0,
    });
    acquireAttendanceDayLockMock.mockResolvedValue(undefined);
    resolveAttendanceScheduleMock.mockResolvedValue(makeSchedule());
    ensureAttendanceDaySnapshotMock.mockResolvedValue({
      snapshotId: "snap-1",
      schedule: makeSchedule(),
    });
    resolveEffectiveAttendanceMock.mockResolvedValue(emptyEffective());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("rejects submit without absensi:correction_request", async () => {
    requireExplicitCapabilityMock.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(submitAttendanceCorrection(validSubmitInput)).rejects.toThrow();
    expect(dbMock.transaction).not.toHaveBeenCalled();
  });

  it("rejects submit outside the 30-day window without creating a snapshot", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T03:00:00.000Z"));

    const fake = installTx(
      new Map<unknown, unknown[][]>([[attendanceCorrectionRequests, [[]]]]),
    );

    const res = await submitAttendanceCorrection({
      ...validSubmitInput,
      workDate: "2026-11-01",
      proposedInAt: "2026-11-01T02:00:00.000Z",
      proposedOutAt: "2026-11-01T11:00:00.000Z",
    });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("WINDOW_EXCEEDED");
    expect(fake.inserts).toHaveLength(0);
    expect(ensureAttendanceDaySnapshotMock).not.toHaveBeenCalled();
  });

  it("F3.2-REV-01: invalid proposal leaves zero changes (no snapshot)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T03:00:00.000Z"));

    const fake = installTx(
      new Map<unknown, unknown[][]>([
        [attendanceCorrectionRequests, [[], []]],
      ]),
    );

    const res = await submitAttendanceCorrection({
      ...validSubmitInput,
      proposedInAt: "2026-12-07T21:00:00.000Z", // 04:00 WIB, outside window
    });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("IN_OUTSIDE_WINDOW");
    expect(fake.inserts).toHaveLength(0);
    expect(ensureAttendanceDaySnapshotMock).not.toHaveBeenCalled();
  });

  it("queues a request for assignment when the configured approver is ineligible", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T03:00:00.000Z"));
    userHasExplicitCapabilityMock.mockResolvedValue(false);

    const fake = installTx(
      new Map<unknown, unknown[][]>([
        [attendanceCorrectionRequests, [[], []]],
        [
          attendanceGroupVersions,
          [[{ correctionApproverUserId: "u-appr" }]],
        ],
      ]),
    );

    const res = await submitAttendanceCorrection(validSubmitInput);
    expect(res).toMatchObject({ ok: true, state: "diajukan" });
    expect(fake.inserts.find(({ table }) => table === attendanceCorrectionRequests)?.values)
      .toMatchObject({ assignedApproverId: null });
    expect(emitNotificationMock).not.toHaveBeenCalled();
  });

  it("F3.2-REV-01: validates and persists the same resolved schedule with a single read", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T03:00:00.000Z"));

    const scheduleA = makeSchedule();
    const scheduleB = makeSchedule({
      groupVersionId: "grpv-CHANGED",
      shiftVersionId: "sv-CHANGED",
      shiftName: "Shift Berubah",
    });
    resolveAttendanceScheduleMock.mockReset();
    resolveAttendanceScheduleMock
      .mockResolvedValueOnce(scheduleA)
      .mockResolvedValueOnce(scheduleB);

    installTx(
      new Map<unknown, unknown[][]>([
        [attendanceCorrectionRequests, [[], []]],
        [
          attendanceGroupVersions,
          [[{ correctionApproverUserId: "u-appr" }]],
        ],
      ]),
    );

    const res = await submitAttendanceCorrection(validSubmitInput);

    expect(res.ok).toBe(true);
    // Hanya satu pembacaan resolusi; snapshot memakai objek jadwal yang sama.
    expect(resolveAttendanceScheduleMock).toHaveBeenCalledTimes(1);
    const ensureArgs = ensureAttendanceDaySnapshotMock.mock.calls[0]!;
    expect(ensureArgs[4]).toEqual({ resolved: scheduleA });
    expect(
      (ensureArgs[4] as { resolved: ResolvedAttendanceSchedule }).resolved
        .groupVersionId,
    ).toBe("grpv-1");
  });

  it("F3.2-REV-02: returns the existing request on identical replay even after the window", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-03-01T03:00:00.000Z"));

    const requestHash = computeAttendanceCorrectionRequestHash(validSubmitInput);
    const fake = installTx(
      new Map<unknown, unknown[][]>([
        [
          attendanceCorrectionRequests,
          [[{ id: "corr-existing", requestHash, state: "diajukan" }]],
        ],
      ]),
    );

    const res = await submitAttendanceCorrection(validSubmitInput);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.requestId).toBe("corr-existing");
      expect(res.duplicate).toBe(true);
    }
    expect(fake.inserts).toHaveLength(0);
  });

  it("F3.2-REV-02: same clientRequestId for a different work date conflicts cleanly", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T03:00:00.000Z"));

    installTx(
      new Map<unknown, unknown[][]>([
        [
          attendanceCorrectionRequests,
          [
            [
              {
                id: "corr-existing",
                requestHash: "hash-of-other-day",
                state: "diajukan",
              },
            ],
          ],
        ],
      ]),
    );

    const res = await submitAttendanceCorrection({
      ...validSubmitInput,
      workDate: "2026-12-07",
      proposedInAt: "2026-12-07T02:00:00.000Z",
      proposedOutAt: "2026-12-07T11:00:00.000Z",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CLIENT_REQUEST_CONFLICT");
  });

  it("queues a request for assignment when the configured approver is the requester", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T03:00:00.000Z"));

    const fake = installTx(
      new Map<unknown, unknown[][]>([
        [attendanceCorrectionRequests, [[], []]],
        [
          attendanceGroupVersions,
          [[{ correctionApproverUserId: "u-req" }]],
        ],
      ]),
    );

    const res = await submitAttendanceCorrection(validSubmitInput);
    expect(res).toMatchObject({ ok: true, state: "diajukan" });
    expect(fake.inserts.find(({ table }) => table === attendanceCorrectionRequests)?.values)
      .toMatchObject({ assignedApproverId: null });
    expect(emitNotificationMock).not.toHaveBeenCalled();
  });

  it("accepts a valid submit and notifies the assigned approver", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T03:00:00.000Z"));

    const fake = installTx(
      new Map<unknown, unknown[][]>([
        [attendanceCorrectionRequests, [[], []]],
        [
          attendanceGroupVersions,
          [[{ correctionApproverUserId: "u-appr" }]],
        ],
      ]),
    );

    const res = await submitAttendanceCorrection(validSubmitInput);

    expect(res.ok).toBe(true);
    expect(fake.inserts.map((i) => i.table)).toEqual([
      attendanceCorrectionRequests,
      attendanceCorrectionEvents,
    ]);
    expect(emitNotificationMock).toHaveBeenCalledTimes(1);
    expect(emitNotificationMock.mock.calls[0]![0]).toMatchObject({
      userId: "u-appr",
      type: "absensi_correction_requested",
      entitasType: "attendance_correction",
    });
  });

  it("returns the same request for an idempotent clientRequestId/payload", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T03:00:00.000Z"));

    const requestHash = computeAttendanceCorrectionRequestHash(validSubmitInput);
    const fake = installTx(
      new Map<unknown, unknown[][]>([
        [
          attendanceCorrectionRequests,
          [[{ id: "corr-existing", requestHash, state: "diajukan" }]],
        ],
      ]),
    );

    const res = await submitAttendanceCorrection(validSubmitInput);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.requestId).toBe("corr-existing");
      expect(res.duplicate).toBe(true);
    }
    expect(fake.inserts).toHaveLength(0);
  });

  it("rejects a different payload that reuses the same clientRequestId", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T03:00:00.000Z"));

    installTx(
      new Map<unknown, unknown[][]>([
        [
          attendanceCorrectionRequests,
          [[{ id: "corr-existing", requestHash: "different", state: "diajukan" }]],
        ],
      ]),
    );

    const res = await submitAttendanceCorrection(validSubmitInput);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CLIENT_REQUEST_CONFLICT");
  });

  it("rejects a second open request for the same work date", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T03:00:00.000Z"));

    installTx(
      new Map<unknown, unknown[][]>([
        [attendanceCorrectionRequests, [[], [{ id: "corr-pending" }]]],
      ]),
    );

    const res = await submitAttendanceCorrection(validSubmitInput);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("PENDING_EXISTS");
  });

  it("blocks self-approval", async () => {
    requireExplicitCapabilityMock.mockResolvedValue({ user: { id: "u-appr" } });
    installTx(
      new Map<unknown, unknown[][]>([
        [
          attendanceCorrectionRequests,
          [
            [
              {
                id: "corr-1",
                userId: "u-appr",
                assignedApproverId: "u-appr",
                state: "diajukan",
                workDate: WORK_DATE,
                baseValues: {},
              },
            ],
          ],
        ],
      ]),
    );

    const res = await decideAttendanceCorrection({
      requestId: "corr-1",
      decision: "approve",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("SELF_APPROVAL");
  });

  it("returns STALE_BASE when the effective data changed after submit", async () => {
    requireExplicitCapabilityMock.mockResolvedValue({ user: { id: "u-appr" } });
    resolveEffectiveAttendanceMock.mockResolvedValue(
      emptyEffective({
        checkIn: {
          at: new Date("2026-12-08T02:00:00.000Z"),
          source: "arka",
          evidenceId: "a-1",
        },
      }),
    );

    installTx(
      new Map<unknown, unknown[][]>([
        [
          attendanceCorrectionRequests,
          [
            [
              {
                id: "corr-1",
                userId: "u-req",
                assignedApproverId: "u-appr",
                state: "diajukan",
                workDate: WORK_DATE,
                proposedInAt: new Date("2026-12-08T02:00:00.000Z"),
                proposedOutAt: null,
                baseValues: { checkInAt: null, checkOutAt: null },
              },
            ],
          ],
        ],
      ]),
    );

    const res = await decideAttendanceCorrection({
      requestId: "corr-1",
      decision: "approve",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("STALE_BASE");
  });

  it("approve writes the per-side overlay, event, update, and requester notification", async () => {
    requireExplicitCapabilityMock.mockResolvedValue({ user: { id: "u-appr" } });

    const fake = installTx(
      new Map<unknown, unknown[][]>([
        [
          attendanceCorrectionRequests,
          [
            [
              {
                id: "corr-1",
                userId: "u-req",
                assignedApproverId: "u-appr",
                state: "diajukan",
                workDate: WORK_DATE,
                proposedInAt: new Date("2026-12-08T02:00:00.000Z"),
                proposedOutAt: new Date("2026-12-08T11:00:00.000Z"),
                baseValues: { checkInAt: null, checkOutAt: null },
              },
            ],
          ],
        ],
      ]),
    );

    const res = await decideAttendanceCorrection({
      requestId: "corr-1",
      decision: "approve",
    });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.state).toBe("disetujui");

    const eventInserts = fake.inserts.filter(
      (i) => i.table === attendanceCorrectionEvents,
    );
    const overlayInserts = fake.inserts.filter(
      (i) => i.table === attendanceCorrectionEffective,
    );
    expect(eventInserts).toHaveLength(1);
    expect(overlayInserts.map((i) => i.values.side).sort()).toEqual(["in", "out"]);
    expect(fake.updates.some((u) => u.values.state === "disetujui")).toBe(true);
    expect(emitNotificationMock.mock.calls[0]![0]).toMatchObject({
      userId: "u-req",
      type: "absensi_correction_status",
    });
  });

  it("reject does not write an overlay", async () => {
    requireExplicitCapabilityMock.mockResolvedValue({ user: { id: "u-appr" } });

    const fake = installTx(
      new Map<unknown, unknown[][]>([
        [
          attendanceCorrectionRequests,
          [
            [
              {
                id: "corr-1",
                userId: "u-req",
                assignedApproverId: "u-appr",
                state: "diajukan",
                workDate: WORK_DATE,
                proposedInAt: new Date("2026-12-08T02:00:00.000Z"),
                proposedOutAt: null,
                baseValues: { checkInAt: null, checkOutAt: null },
              },
            ],
          ],
        ],
      ]),
    );

    const res = await decideAttendanceCorrection({
      requestId: "corr-1",
      decision: "reject",
      reason: "Bukti tidak sesuai.",
    });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.state).toBe("ditolak");
    expect(
      fake.inserts.some((i) => i.table === attendanceCorrectionEffective),
    ).toBe(false);
    expect(fake.updates.some((u) => u.values.state === "ditolak")).toBe(true);
  });

  it("cancel is restricted to the requester", async () => {
    requireExplicitCapabilityMock.mockResolvedValue({ user: { id: "u-req" } });
    installTx(
      new Map<unknown, unknown[][]>([
        [
          attendanceCorrectionRequests,
          [[{ id: "corr-1", userId: "u-other", state: "diajukan" }]],
        ],
      ]),
    );

    const res = await cancelAttendanceCorrection({ requestId: "corr-1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("FORBIDDEN");
  });

  it("reassign rejects an ineligible target approver", async () => {
    requireExplicitCapabilityMock.mockResolvedValue({ user: { id: "u-mgr" } });
    userHasExplicitCapabilityMock.mockResolvedValue(false);
    installTx(
      new Map<unknown, unknown[][]>([
        [
          attendanceCorrectionRequests,
          [
            [
              {
                id: "corr-1",
                userId: "u-req",
                assignedApproverId: "u-appr",
                state: "diajukan",
                workDate: WORK_DATE,
              },
            ],
          ],
        ],
      ]),
    );

    const res = await reassignAttendanceCorrection({
      requestId: "corr-1",
      approverUserId: "u-new-appr",
      reason: "Pengalihan sesuai jadwal.",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("APPROVER_NOT_ELIGIBLE");
  });

  it("reassign notifies the requester and both approvers", async () => {
    requireExplicitCapabilityMock.mockResolvedValue({ user: { id: "u-mgr" } });
    const fake = installTx(
      new Map<unknown, unknown[][]>([
        [
          attendanceCorrectionRequests,
          [
            [
              {
                id: "corr-1",
                userId: "u-req",
                assignedApproverId: "u-appr",
                state: "diajukan",
                workDate: WORK_DATE,
              },
            ],
          ],
        ],
      ]),
    );

    const res = await reassignAttendanceCorrection({
      requestId: "corr-1",
      approverUserId: "u-new-appr",
      reason: "Pengalihan sesuai jadwal.",
    });

    expect(res.ok).toBe(true);
    expect(fake.inserts.some((i) => i.table === attendanceCorrectionEvents)).toBe(
      true,
    );
    expect(
      fake.updates.some((u) => u.values.assignedApproverId === "u-new-appr"),
    ).toBe(true);
    expect(emitNotificationMock.mock.calls.map(([notification]) => notification.userId))
      .toEqual(["u-req", "u-new-appr", "u-appr"]);
  });

  it("F3.2-REV-04: manage list hides terminal states without querying", async () => {
    requireExplicitCapabilityMock.mockResolvedValue({ user: { id: "u-mgr" } });

    const res = await listAttendanceCorrections({
      scope: "manage",
      state: "ditolak",
    });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.rows).toHaveLength(0);
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("F3.2-REV-04: manager-only detail cannot read terminal requests", async () => {
    requireSessionMock.mockResolvedValue({ user: { id: "u-mgr" } });
    userHasExplicitCapabilityMock.mockResolvedValue(true);

    const requestRow = {
      id: "corr-1",
      userId: "u-req",
      assignedApproverId: "u-appr",
      state: "disetujui",
      workDate: WORK_DATE,
      createdAt: new Date(),
    };
    dbMock.select.mockImplementation(() => ({
      from: (table: unknown) => ({
        where: () =>
          chain(table === attendanceCorrectionRequests ? [requestRow] : []),
      }),
    }));

    const res = await getAttendanceCorrectionDetail({ requestId: "corr-1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("FORBIDDEN");
  });

  it("F3.2-REV-04: manager-only detail still returns open requests", async () => {
    requireSessionMock.mockResolvedValue({ user: { id: "u-mgr" } });
    userHasExplicitCapabilityMock.mockResolvedValue(true);

    const requestRow = {
      id: "corr-1",
      userId: "u-req",
      assignedApproverId: "u-appr",
      state: "diajukan",
      workDate: WORK_DATE,
      createdAt: new Date(),
    };
    dbMock.select.mockImplementation(() => ({
      from: (table: unknown) => ({
        where: () =>
          chain(table === attendanceCorrectionRequests ? [requestRow] : []),
      }),
    }));

    const res = await getAttendanceCorrectionDetail({ requestId: "corr-1" });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.scope).toBe("manage");
  });
});
