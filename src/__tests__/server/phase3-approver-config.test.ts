import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/lib/dashboard-revalidate", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({
  revalidateDashboardTag: vi.fn(),
}));

const {
  dbMock,
  requireExplicitCapabilityMock,
  listActiveUsersWithExplicitCapabilityMock,
  writeAuditLogMock,
} = vi.hoisted(() => ({
  dbMock: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    transaction: vi.fn(),
  },
  requireExplicitCapabilityMock: vi.fn(),
  listActiveUsersWithExplicitCapabilityMock: vi.fn(),
  writeAuditLogMock: vi.fn(),
}));

vi.mock("@/server/db", () => ({ db: dbMock }));
vi.mock("@/server/actions/auth", () => ({
  requireExplicitCapability: requireExplicitCapabilityMock,
}));
vi.mock("@/server/lib/user-capabilities", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/server/lib/user-capabilities")
  >();
  return {
    ...actual,
    listActiveUsersWithExplicitCapability:
      listActiveUsersWithExplicitCapabilityMock,
  };
});
vi.mock("@/server/lib/audit", () => ({ writeAuditLog: writeAuditLogMock }));

import {
  listAttendanceCorrectionApprovers,
  publishAttendanceGroupVersion,
  saveAttendanceGroupVersionDraft,
} from "@/server/actions/attendance-management";
import {
  attendanceGroupVersions,
  attendanceGroups,
  roleCapabilities,
  userCapabilityOverrides,
  userRoles,
  users,
} from "@/server/db/schema";
import { phase3Users } from "@/__tests__/fixtures/attendance-phase3.fixtures";

type ApproverScenario =
  | { kind: "capable" }
  | { kind: "admin-no-grant" }
  | { kind: "inactive" }
  | { kind: "missing" };

function makeTx(params: {
  scenario: ApproverScenario;
  versionApproverId?: string | null;
}) {
  let insertCount = 0;

  const select = () => ({
    from: (table: unknown) => ({
      where: () => {
        if (table === attendanceGroups) {
          return {
            for: () => Promise.resolve([{ id: "grp-1", archivedAt: null }]),
          };
        }
        if (table === attendanceGroupVersions) {
          return {
            for: () =>
              Promise.resolve([
                {
                  id: "grpv-1",
                  groupId: "grp-1",
                  state: "draft",
                  effectiveFrom: "2026-12-11",
                  scheduleType: "roster",
                  allowedModes: ["wfo"],
                  requireWfoGps: false,
                  correctionApproverUserId:
                    params.versionApproverId ?? "u-appr",
                },
              ]),
            limit: () => Promise.resolve([]),
          };
        }
        if (table === users) {
          if (params.scenario.kind === "missing") {
            return { limit: () => Promise.resolve([]) };
          }
          const isInactive = params.scenario.kind === "inactive";
          const adminNoGrant = params.scenario.kind === "admin-no-grant";
          return {
            limit: () =>
              Promise.resolve([
                {
                  id: "u-appr",
                  role: adminNoGrant ? "admin" : "staff",
                  roleId: adminNoGrant ? null : 5,
                  isSuperAdmin: false,
                  isActive: !isInactive,
                },
              ]),
          };
        }
        if (table === userRoles) return Promise.resolve([]);
        if (table === roleCapabilities) {
          if (params.scenario.kind === "capable") {
            return Promise.resolve([
              { capability: "absensi:correction_approve" },
            ]);
          }
          return Promise.resolve([]);
        }
        if (table === userCapabilityOverrides) return Promise.resolve([]);
        return Object.assign(Promise.resolve([]), {
          limit: () => Promise.resolve([]),
          orderBy: () => Promise.resolve([]),
          for: () => Promise.resolve([]),
        });
      },
    }),
  });

  const tx = {
    select,
    insert: () => ({
      values: () => {
        insertCount += 1;
        return Promise.resolve([]);
      },
    }),
    update: () => ({
      set: () => ({ where: () => Promise.resolve([]) }),
    }),
    delete: () => ({ where: () => Promise.resolve([]) }),
  };

  return { tx, getInsertCount: () => insertCount };
}

const saveInput = (approverUserId: string | null) => ({
  groupId: "grp-1",
  effectiveFrom: "2026-12-11",
  scheduleType: "roster",
  allowedModes: ["wfo"],
  requireWfoGps: false,
  respectNationalHoliday: true,
  respectCollectiveLeave: true,
  correctionApproverUserId: approverUserId,
  locationIds: [] as number[],
});

describe("F3.1 — approver config on group version", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireExplicitCapabilityMock.mockResolvedValue({ user: { id: "admin-1" } });
    writeAuditLogMock.mockResolvedValue(undefined);
  });

  it("accepts an active approver with explicit absensi:correction_approve on save", async () => {
    const { tx, getInsertCount } = makeTx({ scenario: { kind: "capable" } });
    dbMock.transaction.mockImplementation(
      async (cb: (t: unknown) => Promise<unknown>) => cb(tx),
    );

    const res = await saveAttendanceGroupVersionDraft(
      saveInput(phase3Users.approverAssigned.id),
    );

    expect(res.ok).toBe(true);
    expect(getInsertCount()).toBeGreaterThan(0);
    expect(writeAuditLogMock).toHaveBeenCalled();
  });

  it("rejects an admin without explicit grant (no automatic RBAC bypass)", async () => {
    const { tx, getInsertCount } = makeTx({
      scenario: { kind: "admin-no-grant" },
    });
    dbMock.transaction.mockImplementation(
      async (cb: (t: unknown) => Promise<unknown>) => cb(tx),
    );

    const res = await saveAttendanceGroupVersionDraft(
      saveInput(phase3Users.approverWithoutCapability.id),
    );

    expect(res.ok).toBe(false);
    expect(getInsertCount()).toBe(0);
  });

  it("rejects an inactive approver", async () => {
    const { tx } = makeTx({ scenario: { kind: "inactive" } });
    dbMock.transaction.mockImplementation(
      async (cb: (t: unknown) => Promise<unknown>) => cb(tx),
    );

    const res = await saveAttendanceGroupVersionDraft(
      saveInput(phase3Users.approverInactive.id),
    );
    expect(res.ok).toBe(false);
  });

  it("rejects a missing approver", async () => {
    const { tx } = makeTx({ scenario: { kind: "missing" } });
    dbMock.transaction.mockImplementation(
      async (cb: (t: unknown) => Promise<unknown>) => cb(tx),
    );

    const res = await saveAttendanceGroupVersionDraft(
      saveInput("u-missing"),
    );
    expect(res.ok).toBe(false);
  });

  it("allows a null approver for legacy compatibility", async () => {
    const { tx } = makeTx({ scenario: { kind: "missing" } });
    dbMock.transaction.mockImplementation(
      async (cb: (t: unknown) => Promise<unknown>) => cb(tx),
    );

    const res = await saveAttendanceGroupVersionDraft(saveInput(null));
    expect(res.ok).toBe(true);
  });

  it("re-validates the approver on publish", async () => {
    const { tx } = makeTx({
      scenario: { kind: "admin-no-grant" },
      versionApproverId: "u-appr-nocap",
    });
    dbMock.transaction.mockImplementation(
      async (cb: (t: unknown) => Promise<unknown>) => cb(tx),
    );

    const res = await publishAttendanceGroupVersion({ versionId: "grpv-1" });
    expect(res.ok).toBe(false);
  });

  it("denies candidate listing when the caller lacks absensi:manage", async () => {
    requireExplicitCapabilityMock.mockRejectedValueOnce(new Error("Forbidden"));

    await expect(listAttendanceCorrectionApprovers()).rejects.toThrow();
    expect(listActiveUsersWithExplicitCapabilityMock).not.toHaveBeenCalled();
  });

  it("lists only active users with explicit correction-approve capability", async () => {
    const candidates = [
      {
        id: phase3Users.approverAssigned.id,
        namaLengkap: phase3Users.approverAssigned.namaLengkap,
        email: "approver@example.test",
        role: "staff",
      },
    ];
    listActiveUsersWithExplicitCapabilityMock.mockResolvedValue(candidates);

    const res = await listAttendanceCorrectionApprovers();

    expect(res).toEqual(candidates);
    expect(requireExplicitCapabilityMock).toHaveBeenCalledWith("absensi:manage");
    expect(listActiveUsersWithExplicitCapabilityMock).toHaveBeenCalledWith(
      "absensi:correction_approve",
    );
  });
});
