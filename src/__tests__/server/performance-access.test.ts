import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rows: [] as unknown[],
  write: vi.fn(),
  session: vi.fn(async () => ({ user: { id: "synthetic-superadmin", isSuperAdmin: true } })),
  isProtected: vi.fn(async () => true),
  permission: vi.fn(async () => ({ user: { id: "synthetic-admin", isSuperAdmin: true } })),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));
vi.mock("@/server/db", () => {
  const chain = () => {
    const query: Record<string, unknown> = {
      then: (resolve: (rows: unknown[]) => unknown) => resolve(mocks.rows),
    };
    for (const method of ["from", "innerJoin", "leftJoin", "where", "orderBy", "limit", "for"]) {
      query[method] = () => query;
    }
    return query;
  };
  return { db: { select: chain, insert: mocks.write, update: mocks.write, delete: mocks.write, transaction: mocks.write, execute: mocks.write } };
});
vi.mock("@/server/actions/auth", () => ({
  requireSession: mocks.session,
  requirePermission: mocks.permission,
  requireCapability: mocks.permission,
  requireAnyCapability: mocks.permission,
  getCurrentUserAccess: async () => ({ isSuperAdmin: true }),
}));
vi.mock("@/server/lib/performance/account-protection", () => ({
  isPerformanceAccount: mocks.isProtected,
  PROTECTED_ACCOUNT_MESSAGE: "terkunci",
}));

import * as actions from "@/server/actions/performance";
import { requirePerformanceAccess } from "@/server/lib/performance/access";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rows = [];
});

describe("akses Performance 2.0", () => {
  const entries = Object.entries(actions).filter(([, value]) => typeof value === "function");

  it.each(entries)("%s menolak super admin tanpa penugasan", async (_name, action) => {
    await expect((action as (arg: unknown) => Promise<unknown>)({})).rejects.toThrow("Forbidden");
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("memakai peran dari tabel akses", async () => {
    mocks.rows = [{ userId: "synthetic-superadmin", peran: "reviewer" }];
    await expect(requirePerformanceAccess()).resolves.toEqual({ userId: "synthetic-superadmin", peran: "reviewer" });
  });
});

describe("kunci akun pemegang akses", () => {
  beforeEach(() => {
    mocks.rows = [{ id: "synthetic-target", email: "lama@example.invalid", namaLengkap: "Sintetis", role: "staff", isSuperAdmin: false }];
  });

  it.each(["updateUserEmail", "toggleUserStatus", "adminResetPassword", "deleteUser"])(
    "%s ditolak walau oleh super admin",
    async (name) => {
      const invitations = await import("@/server/actions/invitations");
      const input: Record<string, unknown> = {
        updateUserEmail: { userId: "synthetic-target", email: "baru@example.invalid" },
        toggleUserStatus: { userId: "synthetic-target", isActive: false },
        adminResetPassword: "synthetic-target",
        deleteUser: { userId: "synthetic-target" },
      };
      const action = invitations[name as keyof typeof invitations] as (arg: unknown) => Promise<unknown>;
      await expect(action(input[name])).resolves.toEqual({ ok: false, error: "terkunci" });
      expect(mocks.write).not.toHaveBeenCalled();
    },
  );
});
