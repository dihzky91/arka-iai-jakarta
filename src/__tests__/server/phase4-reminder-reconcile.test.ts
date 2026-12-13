import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { dbMock, scheduleBatchMock, filterMock } = vi.hoisted(() => ({
  dbMock: { transaction: vi.fn() },
  scheduleBatchMock: vi.fn(),
  filterMock: vi.fn(),
}));

vi.mock("@/server/db", () => ({ db: dbMock }));
vi.mock("@/server/lib/attendance-schedule", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/server/lib/attendance-schedule")
  >();
  return { ...actual, resolveAttendanceScheduleBatch: scheduleBatchMock };
});
vi.mock("@/server/lib/attendance-notification-rollout", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/server/lib/attendance-notification-rollout")
  >();
  return { ...actual, filterUsersEnabledForFeature: filterMock };
});

import { processAttendanceReminderDirtyDates } from "@/server/lib/attendance-reminders";
import {
  attendanceGroupMemberships,
  attendanceReminderDirtyDates,
  attendanceReminderJobs,
  attendanceReminderReconciliation,
} from "@/server/db/schema";
import { buildPhase4Schedule } from "@/__tests__/fixtures/attendance-phase4.fixtures";

interface FakeMarker {
  id: string;
  workDate: string;
  userId: string | null;
}

interface FakeState {
  markers: FakeMarker[];
  jobWrites: number;
  deletedMarkerIds: string[];
  ops: string[];
  failJobWrite: boolean;
}

function makeState(markers: FakeMarker[]): FakeState {
  return {
    markers: [...markers],
    jobWrites: 0,
    deletedMarkerIds: [],
    ops: [],
    failJobWrite: false,
  };
}

function makeTx(state: FakeState) {
  return {
    execute: async () => {
      state.ops.push("lock");
    },
    select: () => ({
      from: (table: unknown) => {
        if (table === attendanceReminderDirtyDates) {
          return {
            orderBy: () => ({
              limit: async (n: number) => state.markers.slice(0, n),
            }),
          };
        }
        // existing jobs
        return { where: async () => [] };
      },
    }),
    selectDistinct: () => ({
      from: (table: unknown) => ({
        innerJoin: () => ({
          where: async () =>
            table === attendanceGroupMemberships ? [{ userId: "u-p4" }] : [],
        }),
      }),
    }),
    insert: (table: unknown) => ({
      values: (value: unknown) => {
        if (table === attendanceReminderJobs) {
          if (state.failJobWrite) throw new Error("job write failed");
          state.jobWrites += Array.isArray(value) ? value.length : 1;
          state.ops.push("insert-jobs");
          return { onConflictDoNothing: async () => undefined };
        }
        if (table === attendanceReminderReconciliation) {
          state.ops.push("upsert-recon");
          return { onConflictDoUpdate: async () => undefined };
        }
        return {
          onConflictDoNothing: async () => undefined,
          onConflictDoUpdate: async () => undefined,
        };
      },
    }),
    delete: (table: unknown) => ({
      where: async () => {
        if (table === attendanceReminderDirtyDates) {
          state.deletedMarkerIds = state.markers.map((m) => m.id);
          state.markers = [];
          state.ops.push("delete-markers");
        }
      },
    }),
    update: () => ({ set: () => ({ where: async () => undefined }) }),
  };
}

function installSerializedTransactions(state: FakeState) {
  let chain: Promise<unknown> = Promise.resolve();
  dbMock.transaction.mockImplementation((cb: (tx: unknown) => Promise<unknown>) => {
    // Simulasikan serialisasi transaksi PostgreSQL (advisory lock global).
    const run = chain.then(() => cb(makeTx(state)));
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  });
}

const NOW = new Date("2026-12-10T02:00:00.000Z"); // 09:00 WIB

describe("F4.1-REV-03 — serialized dirty-date consumption", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    filterMock.mockImplementation(
      async (_feature: string, ids: readonly string[]) => new Set(ids),
    );
    scheduleBatchMock.mockImplementation(
      async (params: { userIds: readonly string[]; dates: readonly string[] }) => {
        const map = new Map();
        for (const userId of params.userIds) {
          for (const workDate of params.dates) {
            map.set(`${userId}:${workDate}`, buildPhase4Schedule({ workDate }));
          }
        }
        return map;
      },
    );
  });

  it("takes the advisory lock first and deletes markers only after job writes", async () => {
    const state = makeState([{ id: "m1", workDate: "2026-12-10", userId: null }]);
    installSerializedTransactions(state);

    const result = await processAttendanceReminderDirtyDates({ now: NOW });

    expect(result).toMatchObject({ processed: 1, inserted: 4 });
    expect(state.ops[0]).toBe("lock");
    const lockIndex = state.ops.indexOf("lock");
    const writeIndex = state.ops.indexOf("insert-jobs");
    const deleteIndex = state.ops.indexOf("delete-markers");
    expect(lockIndex).toBeGreaterThanOrEqual(0);
    expect(writeIndex).toBeGreaterThan(lockIndex);
    expect(deleteIndex).toBeGreaterThan(writeIndex);
    expect(state.deletedMarkerIds).toEqual(["m1"]);
  });

  it("retains markers when a rebuild write fails (retry safety)", async () => {
    const state = makeState([{ id: "m1", workDate: "2026-12-10", userId: null }]);
    state.failJobWrite = true;
    installSerializedTransactions(state);

    await expect(
      processAttendanceReminderDirtyDates({ now: NOW }),
    ).rejects.toThrow("job write failed");

    expect(state.deletedMarkerIds).toEqual([]);
    expect(state.markers.map((m) => m.id)).toEqual(["m1"]);
  });

  it("processes each marker once across two overlapping runs", async () => {
    const state = makeState([{ id: "m1", workDate: "2026-12-10", userId: null }]);
    installSerializedTransactions(state);

    const [first, second] = await Promise.all([
      processAttendanceReminderDirtyDates({ now: NOW }),
      processAttendanceReminderDirtyDates({ now: NOW }),
    ]);

    // Transaksi kedua menunggu lock, lalu tidak menemukan marker tersisa.
    expect(first.processed + second.processed).toBe(1);
    expect(state.jobWrites).toBe(4);
    expect(state.deletedMarkerIds).toEqual(["m1"]);
    expect(state.ops.filter((op) => op === "lock")).toHaveLength(2);
  });
});
