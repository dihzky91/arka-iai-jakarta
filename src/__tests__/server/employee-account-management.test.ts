import { beforeEach, describe, expect, it, vi } from "vitest";
import { users } from "@/server/db/schema";

const { requireExplicitCapability, transaction, target, update, set, writeAuditLog } = vi.hoisted(() => ({
  requireExplicitCapability: vi.fn(), transaction: vi.fn(), target: vi.fn(),
  update: vi.fn(), set: vi.fn(), writeAuditLog: vi.fn(),
}));
vi.mock("@/server/db", () => ({ db: { transaction } }));
vi.mock("@/server/actions/auth", () => ({ requireExplicitCapability }));
vi.mock("@/server/lib/audit", () => ({ writeAuditLog }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
import { updateAccountKind } from "@/server/actions/invitations";

describe("EM-03 classification is independent from login and access", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    requireExplicitCapability.mockResolvedValue({ user: { id: "synthetic-admin", isSuperAdmin: true } });
    target.mockResolvedValue([{ accountKind: "unclassified", isSuperAdmin: false, role: "staff" }]);
    update.mockReturnValue({ set });
    set.mockReturnValue({ where: vi.fn().mockResolvedValue([]) });
    transaction.mockImplementation((cb) => cb({
      select: () => ({ from: () => ({ where: () => ({ for: target }) }) }),
      update,
    }));
  });
  it("changes only identity and timestamp and audits the immutable ID", async () => {
    expect(await updateAccountKind({ userId: "synthetic-system", accountKind: "system" })).toEqual({ ok: true });
    expect(requireExplicitCapability).toHaveBeenCalledWith("users:manage");
    expect(update).toHaveBeenCalledWith(users);
    expect(set.mock.calls[0]![0]).toEqual({ accountKind: "system", updatedAt: expect.any(Date) });
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      aksi: "ACCOUNT_KIND_UPDATED", entitasId: "synthetic-system",
      detail: { previous: "unclassified", next: "system" },
    }), expect.anything());
  });
  it("rejects an unauthorized actor without querying a target", async () => {
    requireExplicitCapability.mockRejectedValue(new Error("Forbidden"));
    await expect(updateAccountKind({ userId: "synthetic-target", accountKind: "employee" })).rejects.toThrow("Forbidden");
    expect(transaction).not.toHaveBeenCalled();
  });
  it("protects administrative target classification", async () => {
    requireExplicitCapability.mockResolvedValue({ user: { id: "synthetic-manager", isSuperAdmin: false } });
    target.mockResolvedValue([{ accountKind: "system", isSuperAdmin: true, role: "admin" }]);
    expect(await updateAccountKind({ userId: "synthetic-admin", accountKind: "employee" })).toMatchObject({ ok: false });
    expect(update).not.toHaveBeenCalled();
  });
  it("does not accept an invalid kind or return to unclassified", async () => {
    await expect(updateAccountKind({ userId: "synthetic-target", accountKind: "unclassified" })).rejects.toThrow();
    await expect(updateAccountKind({ userId: "synthetic-target", accountKind: "invalid" })).rejects.toThrow();
    expect(transaction).not.toHaveBeenCalled();
  });
});
