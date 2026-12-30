import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CAPABILITIES,
  CAPABILITY_GROUPS,
  CAPABILITY_LABELS,
  DEFAULT_ROLE_CAPABILITIES,
  isCapability,
} from "@/lib/rbac/capabilities";

const mockGetSession = vi.fn();
const mockSelectLimit = vi.fn();
const mockSelectWhereQueue = vi.fn();
const mockSelectWhere = vi.fn(() => {
  const result = mockSelectWhereQueue();
  const promise = Promise.resolve(result);
  return Object.assign(promise, { limit: mockSelectLimit });
});
const mockSelectFrom = vi.fn(() => ({ where: mockSelectWhere }));
const mockSelect = vi.fn(() => ({ from: mockSelectFrom }));

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  };
});

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  updateTag: vi.fn(),
}));

vi.mock("@/server/auth", () => ({
  auth: {
    api: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
    },
  },
}));

vi.mock("@/server/db", () => ({
  db: {
    select: () => mockSelect(),
  },
}));

import {
  canViewCourseLogbook,
  getCourseLogbookAccess,
  requireAnyCapability,
  requireCapability,
  requirePermission,
} from "@/server/actions/auth";

describe("RBAC Capabilities Registry", () => {
  it("includes every active capability in CAPABILITY_GROUPS without duplicates", () => {
    const grouped = CAPABILITY_GROUPS.flatMap((g) => g.capabilities);
    // Modul penilaian lama ditutup; izinnya sengaja tidak ditawarkan (SYSTEM.md 6.1.1).
    const offered = CAPABILITIES.filter((cap) => !cap.startsWith("penilaian_kinerja:"));
    expect(new Set(grouped).size).toBe(grouped.length);
    for (const cap of offered) {
      expect(grouped).toContain(cap);
    }
    expect(grouped.length).toBe(offered.length);
  });

  it("provides a non-empty label for every capability", () => {
    for (const cap of CAPABILITIES) {
      expect(typeof CAPABILITY_LABELS[cap]).toBe("string");
      expect(CAPABILITY_LABELS[cap].length).toBeGreaterThan(0);
    }
  });

  it("has only valid capabilities in DEFAULT_ROLE_CAPABILITIES", () => {
    for (const caps of Object.values(DEFAULT_ROLE_CAPABILITIES)) {
      for (const cap of caps) {
        expect(isCapability(cap)).toBe(true);
      }
    }
  });
});

describe("RBAC Guards (auth.ts)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectWhereQueue.mockReturnValue([]);
  });

  it("throws Unauthorized when there is no active session", async () => {
    mockGetSession.mockResolvedValueOnce(null);
    await expect(requireCapability("surat_masuk:view")).rejects.toThrow(
      "Unauthorized",
    );
  });

  it("rejects an inactive account before evaluating role permissions", async () => {
    mockGetSession.mockResolvedValueOnce({ user: { id: "inactive", isActive: false, role: "admin" } });
    await expect(requireCapability("surat_masuk:view")).rejects.toThrow("Unauthorized");
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("rejects a permission check when extra roles cannot be read", async () => {
    mockGetSession.mockResolvedValueOnce({ user: { id: "staff", isActive: true } });
    mockSelectLimit.mockResolvedValueOnce([{ role: "staff", roleId: null, isSuperAdmin: false }]);
    mockSelectWhereQueue.mockReturnValueOnce([]).mockImplementationOnce(() => {
      throw new Error("Role lookup failed");
    });

    await expect(requireCapability("surat_masuk:view")).rejects.toThrow("Role lookup failed");
  });

  it("rejects a permission check when overrides cannot be read", async () => {
    mockGetSession.mockResolvedValueOnce({ user: { id: "staff", isActive: true } });
    mockSelectLimit.mockResolvedValueOnce([{ role: "staff", roleId: null, isSuperAdmin: false }]);
    mockSelectWhereQueue.mockReturnValueOnce([]).mockReturnValueOnce([]).mockImplementationOnce(() => {
      throw new Error("Override lookup failed");
    });

    await expect(requireCapability("surat_masuk:view")).rejects.toThrow("Override lookup failed");
  });

  it("allows isSuperAdmin for any capability without querying roleCapabilities", async () => {
    mockGetSession.mockResolvedValueOnce({ user: { id: "user-1" } });
    mockSelectLimit.mockResolvedValueOnce([
      { role: "staff", roleId: null, isSuperAdmin: true },
    ]);

    const session = await requireCapability("roles:manage");
    expect(session.user.id).toBe("user-1");
    expect(mockSelectLimit).toHaveBeenCalledTimes(1);
  });

  it("allows user whose roleId has the required capability in role_capabilities", async () => {
    mockGetSession.mockResolvedValueOnce({ user: { id: "user-2" } });
    mockSelectLimit.mockResolvedValueOnce([
      { role: "staff", roleId: 5, isSuperAdmin: false },
    ]);
    mockSelectWhereQueue
      .mockReturnValueOnce([]) // getUserAccess (uses .limit)
      .mockReturnValueOnce([]) // userRoles
      .mockReturnValueOnce([{ capability: "mail_template:manage" }]) // roleCapabilities
      .mockReturnValueOnce([]); // userCapabilityOverrides

    const session = await requireCapability("mail_template:manage");
    expect(session.user.id).toBe("user-2");
  });

  it("throws Forbidden when user roleId lacks the required capability", async () => {
    mockGetSession.mockResolvedValueOnce({ user: { id: "user-3" } });
    mockSelectLimit.mockResolvedValueOnce([
      { role: "viewer", roleId: 9, isSuperAdmin: false },
    ]);
    mockSelectWhereQueue
      .mockReturnValueOnce([]) // getUserAccess
      .mockReturnValueOnce([]) // userRoles
      .mockReturnValueOnce([{ capability: "surat_masuk:view" }]) // roleCapabilities
      .mockReturnValueOnce([]); // userCapabilityOverrides

    await expect(requireCapability("mail_template:manage")).rejects.toThrow(
      "Forbidden",
    );
  });

  it("combines primary role and extra userRoles (multi-role)", async () => {
    mockGetSession.mockResolvedValueOnce({ user: { id: "user-multi" } });
    mockSelectLimit.mockResolvedValueOnce([
      { role: "staff", roleId: 2, isSuperAdmin: false },
    ]);
    mockSelectWhereQueue
      .mockReturnValueOnce([]) // getUserAccess
      .mockReturnValueOnce([{ roleId: 7 }]) // extra userRoles
      .mockReturnValueOnce([
        { capability: "surat_masuk:view" },
        { capability: "keuangan:view" },
      ]) // roleCapabilities for [2, 7]
      .mockReturnValueOnce([]); // userCapabilityOverrides

    const session = await requireCapability("keuangan:view");
    expect(session.user.id).toBe("user-multi");
  });

  it("applies userCapabilityOverrides grant and revoke", async () => {
    mockGetSession.mockResolvedValueOnce({ user: { id: "user-override" } });
    mockSelectLimit.mockResolvedValueOnce([
      { role: "staff", roleId: 2, isSuperAdmin: false },
    ]);
    mockSelectWhereQueue
      .mockReturnValueOnce([]) // getUserAccess
      .mockReturnValueOnce([]) // userRoles
      .mockReturnValueOnce([{ capability: "surat_masuk:view" }]) // roleCapabilities
      .mockReturnValueOnce([
        { capability: "audit_log:view", effect: "grant" },
        { capability: "surat_masuk:view", effect: "revoke" },
      ]);

    const session = await requireCapability("audit_log:view");
    expect(session.user.id).toBe("user-override");

    mockGetSession.mockResolvedValueOnce({ user: { id: "user-override" } });
    mockSelectLimit.mockResolvedValueOnce([
      { role: "staff", roleId: 2, isSuperAdmin: false },
    ]);
    mockSelectWhereQueue
      .mockReturnValueOnce([]) // getUserAccess
      .mockReturnValueOnce([]) // userRoles
      .mockReturnValueOnce([{ capability: "surat_masuk:view" }]) // roleCapabilities
      .mockReturnValueOnce([
        { capability: "audit_log:view", effect: "grant" },
        { capability: "surat_masuk:view", effect: "revoke" },
      ]);

    await expect(requireCapability("surat_masuk:view")).rejects.toThrow(
      "Forbidden",
    );
  });

  it("requireAnyCapability succeeds if at least one capability matches", async () => {
    mockGetSession.mockResolvedValueOnce({ user: { id: "user-4" } });
    mockSelectLimit.mockResolvedValueOnce([
      { role: "staff", roleId: 3, isSuperAdmin: false },
    ]);
    mockSelectWhereQueue
      .mockReturnValueOnce([]) // getUserAccess
      .mockReturnValueOnce([]) // userRoles
      .mockReturnValueOnce([{ capability: "penilaian_kinerja:create" }]) // roleCapabilities
      .mockReturnValueOnce([]); // userCapabilityOverrides

    const session = await requireAnyCapability([
      "penilaian_kinerja:view_all",
      "penilaian_kinerja:create",
    ]);
    expect(session.user.id).toBe("user-4");
  });

  it("requirePermission maps disposisi:sign correctly via DEFAULT_ROLE_CAPABILITIES fallback", async () => {
    mockGetSession.mockResolvedValueOnce({ user: { id: "user-5" } });
    mockSelectLimit.mockResolvedValueOnce([
      { role: "pejabat", roleId: null, isSuperAdmin: false },
    ]);
    mockSelectWhereQueue
      .mockReturnValueOnce([]) // getUserAccess
      .mockReturnValueOnce([]) // userRoles
      .mockReturnValueOnce([]); // userCapabilityOverrides

    const session = await requirePermission("disposisi", "sign");
    expect(session.user.id).toBe("user-5");
  });

  it("requires explicit absensi:manage and keeps absensi:sync independent", async () => {
    mockGetSession.mockResolvedValueOnce({ user: { id: "user-abs-1" } });
    mockSelectLimit.mockResolvedValueOnce([
      { role: "staff", roleId: 10, isSuperAdmin: false },
    ]);
    mockSelectWhereQueue
      .mockReturnValueOnce([]) // getUserAccess
      .mockReturnValueOnce([]) // userRoles
      .mockReturnValueOnce([{ capability: "absensi:manage" }]) // roleCapabilities
      .mockReturnValueOnce([]); // userCapabilityOverrides

    const session1 = await requirePermission("absensi", "manage");
    expect(session1.user.id).toBe("user-abs-1");

    mockGetSession.mockResolvedValueOnce({ user: { id: "user-abs-2" } });
    mockSelectLimit.mockResolvedValueOnce([
      { role: "staff", roleId: 11, isSuperAdmin: false },
    ]);
    mockSelectWhereQueue
      .mockReturnValueOnce([]) // getUserAccess
      .mockReturnValueOnce([]) // userRoles (primary check: absensi:manage)
      .mockReturnValueOnce([{ capability: "absensi:sync" }]) // roleCapabilities
      .mockReturnValueOnce([]); // userCapabilityOverrides

    await expect(requirePermission("absensi", "manage")).rejects.toThrow("Forbidden");

    mockGetSession.mockResolvedValueOnce({ user: { id: "user-abs-2" } });
    mockSelectLimit.mockResolvedValueOnce([
      { role: "staff", roleId: 11, isSuperAdmin: false },
    ]);
    mockSelectWhereQueue
      .mockReturnValueOnce([])
      .mockReturnValueOnce([])
      .mockReturnValueOnce([{ capability: "absensi:sync" }]) // roleCapabilities
      .mockReturnValueOnce([]); // userCapabilityOverrides

    const session2 = await requirePermission("absensi", "sync");
    expect(session2.user.id).toBe("user-abs-2");
  });
});

describe("Course logbook access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectWhereQueue.mockReturnValue([]);
  });
  function setup(caps: string[], overrides: { capability: string; effect: string }[] = [], role = "staff", isSuperAdmin = false) {
    mockGetSession.mockResolvedValueOnce({ user: { id: "logbook-user", isActive: true } });
    mockSelectLimit.mockResolvedValueOnce([{ role, roleId: 12, isSuperAdmin, isActive: true }]);
    mockSelectWhereQueue.mockReturnValueOnce([]).mockReturnValueOnce([]).mockReturnValueOnce(caps.map(capability => ({ capability }))).mockReturnValueOnce(overrides);
  }
  it("allows a read-only role to view but not mutate", async () => {
    setup(["course_logbook:view"]);
    expect(await getCourseLogbookAccess()).toMatchObject({ canWrite: false, canManage: false });
  });
  it("requires view, even with write or legacy schedule permissions", async () => {
    setup(["course_logbook:write", "jadwal_ujian:view", "jadwal_ujian:manage"]);
    await expect(getCourseLogbookAccess()).rejects.toThrow("Forbidden");
  });
  it("supports dedicated contributors and managers", async () => {
    setup(["course_logbook:view", "course_logbook:write"]);
    expect(await getCourseLogbookAccess()).toMatchObject({ canWrite: true, canManage: false });
    setup(["course_logbook:view", "course_logbook:manage"]);
    expect(await getCourseLogbookAccess()).toMatchObject({ canWrite: true, canManage: true });
  });
  it("does not grant ordinary legacy admins write or manage without explicit logbook capabilities", async () => {
    setup(["course_logbook:view", "jadwal_ujian:manage"], [], "admin");
    expect(await getCourseLogbookAccess()).toMatchObject({ canWrite: false, canManage: false });
  });
  it("does not show logbook navigation to an ordinary admin without view", async () => {
    setup(["jadwal_ujian:view"], [], "admin");
    expect(await canViewCourseLogbook()).toBe(false);
  });
  it("shows logbook navigation to an ordinary admin with explicit view", async () => {
    setup(["course_logbook:view"], [], "admin");
    expect(await canViewCourseLogbook()).toBe(true);
  });
  it("retains full access for the super admin", async () => {
    setup([], [], "admin", true);
    expect(await getCourseLogbookAccess()).toMatchObject({ canWrite: true, canManage: true });
  });
  it("does not provide logbook write or manage via generic legacy-role fallback", () => {
    for (const caps of Object.values(DEFAULT_ROLE_CAPABILITIES)) {
      expect(caps).not.toContain("course_logbook:write");
      expect(caps).not.toContain("course_logbook:manage");
    }
  });
  it("honors explicit view revocation", async () => {
    setup(["course_logbook:view", "course_logbook:manage"], [{ capability: "course_logbook:view", effect: "revoke" }]);
    await expect(getCourseLogbookAccess()).rejects.toThrow("Forbidden");
  });
});
