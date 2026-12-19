import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCapability: vi.fn(),
  getCurrentUserAccess: vi.fn(),
  listProjects: vi.fn(),
  listLabels: vi.fn(),
  listProjectEventOptions: vi.fn(),
}));
vi.mock("@/server/actions/auth", () => ({
  requireCapability: mocks.requireCapability,
  getCurrentUserAccess: mocks.getCurrentUserAccess,
}));
vi.mock("@/server/actions/projects", () => ({
  listProjects: mocks.listProjects,
  listLabels: mocks.listLabels,
  listProjectEventOptions: mocks.listProjectEventOptions,
}));
vi.mock("@/components/layout/AccessDenied", () => ({ AccessDenied: () => null }));
vi.mock("@/components/layout/PageWrapper", () => ({ PageWrapper: () => null }));
vi.mock("@/components/projects/ProjectManager", () => ({ ProjectManager: () => null }));

import Page from "@/app/(dashboard)/projects/page";
import { AccessDenied } from "@/components/layout/AccessDenied";

describe("CP-08A project entry point", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireCapability.mockResolvedValue({ user: { id: "qa-staff" } });
    mocks.listProjects.mockResolvedValue({ rows: [] });
    mocks.listLabels.mockResolvedValue([]);
    mocks.listProjectEventOptions.mockResolvedValue([{ id: 1 }]);
  });

  it("loads view-only Projects without querying create-only event options", async () => {
    mocks.getCurrentUserAccess.mockResolvedValue({ role: "staff", capabilities: ["projects:view"] });
    const page = await Page();
    expect(mocks.requireCapability).toHaveBeenCalledWith("projects:view");
    expect(mocks.listProjects).toHaveBeenCalledOnce();
    expect(mocks.listLabels).toHaveBeenCalledOnce();
    expect(mocks.listProjectEventOptions).not.toHaveBeenCalled();
    expect(page.props.children.props).toMatchObject({ canCreate: false, canSyncSemnas: false, eventOptions: [] });
  });

  it("preserves create access without enabling admin-only synchronization", async () => {
    mocks.getCurrentUserAccess.mockResolvedValue({ role: "staff", capabilities: ["projects:view", "projects:create"] });
    const page = await Page();
    expect(mocks.listProjectEventOptions).toHaveBeenCalledOnce();
    expect(page.props.children.props).toMatchObject({ canCreate: true, canSyncSemnas: false, eventOptions: [{ id: 1 }] });
  });

  it("preserves superadmin options", async () => {
    mocks.getCurrentUserAccess.mockResolvedValue({ role: "admin", isSuperAdmin: true, capabilities: [] });
    const page = await Page();
    expect(page.props.children.props).toMatchObject({ canCreate: true, canSyncSemnas: true });
  });

  it("returns AccessDenied before querying projects for forbidden users", async () => {
    mocks.requireCapability.mockRejectedValue(new Error("Forbidden"));
    expect((await Page()).type).toBe(AccessDenied);
    expect(mocks.listProjects).not.toHaveBeenCalled();
    expect(mocks.listProjectEventOptions).not.toHaveBeenCalled();
  });

  it("does not mask unrelated errors", async () => {
    mocks.requireCapability.mockRejectedValue(new Error("database unavailable"));
    await expect(Page()).rejects.toThrow("database unavailable");
  });
});
