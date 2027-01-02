import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ results: [] as unknown[][], write: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/actions/auth", () => ({ requireSession: async () => ({ user: { id: "sintetis" } }) }));
vi.mock("@/server/lib/audit", () => ({ writeAuditLog: vi.fn() }));
vi.mock("@/server/db", () => ({
  db: {
    select: () => {
      const rows = mocks.results.shift() ?? [];
      const query: Record<string, unknown> = { then: (resolve: (value: unknown[]) => unknown) => resolve(rows) };
      for (const method of ["from", "innerJoin", "leftJoin", "where", "orderBy", "limit"]) query[method] = () => query;
      return query;
    },
    transaction: mocks.write, insert: mocks.write, update: mocks.write, delete: mocks.write,
  },
}));

import { CAPABILITY_GROUPS } from "@/lib/rbac/capabilities";
import { assignPerformanceAccess, revokePerformanceAccess } from "@/server/actions/performance-access";
import * as actions from "@/server/actions/performance";
import { GET } from "@/app/api/penilaian/[id]/[format]/route";
import { hasPerformanceAccess } from "@/server/lib/performance/access";
import { getQuarterRecap } from "@/server/lib/performance/service";

const viewer = [{ userId: "sintetis", peran: "pemantau", isSuperAdmin: true }];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.results = [];
});

describe("pengaturan akses", () => {
  it("menolak siapa pun yang bukan super admin aktif", async () => {
    const input = { peran: "penilai", userId: "x", alasan: "Pengujian" };
    await expect(assignPerformanceAccess(input)).rejects.toThrow("Forbidden");
    await expect(revokePerformanceAccess(input)).rejects.toThrow("Forbidden");
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("mewajibkan alasan", async () => {
    mocks.results = [[{ userId: "sintetis", isSuperAdmin: true, peran: null }]];
    await expect(assignPerformanceAccess({ peran: "penilai", userId: "x", alasan: " " })).resolves.toMatchObject({ ok: false });
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("izin modul lama tidak ditawarkan di pengaturan Role", () => {
    expect(CAPABILITY_GROUPS.flatMap((group) => group.capabilities).filter((name) => name.startsWith("penilaian_kinerja:"))).toEqual([]);
  });
});

describe("Pemantau", () => {
  it("bisa membaca, tetapi tidak punya mode sunting", async () => {
    mocks.results = [viewer, viewer];
    await expect(hasPerformanceAccess()).resolves.toBe(true);
    await expect(hasPerformanceAccess("edit")).resolves.toBe(false);
  });

  it("gugur bila bukan lagi super admin", async () => {
    mocks.results = [[{ peran: "pemantau", isSuperAdmin: false }]];
    await expect(hasPerformanceAccess()).resolves.toBe(false);
  });

  const step = { assessmentId: "a", revision: 0 };
  const items = [{ bagian: "tugas", uraian: "A", bobotBp: 10000 }];
  it.each([
    ["createPerformancePeriod", { tahun: 2026, triwulan: 3 }],
    ["closePerformancePeriod", { periodId: 1 }],
    ["savePerformanceTemplateDraft", { subjectUserId: "a", items }],
    ["activatePerformanceTemplate", { templateId: 1 }],
    ["createPerformanceAssessment", { periodId: 1, subjectUserId: "a" }],
    ["submitPerformanceAssessments", { steps: [step] }],
    ["returnPerformanceAssessment", { ...step, alasan: "Pengujian" }],
    ["approvePerformanceAssessment", step],
    ["acknowledgePerformanceAssessments", { steps: [step] }],
    ["reopenPerformanceAssessment", { ...step, alasan: "Pengujian" }],
    ["applyLatestPerformanceTemplate", step],
  ] as const)("%s ditolak", async (name, input) => {
    mocks.results = [viewer];
    await expect((actions[name] as (arg: unknown) => Promise<unknown>)(input)).rejects.toThrow("Forbidden");
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("tidak bisa membuka rekap antar-triwulan", async () => {
    await expect(getQuarterRecap({} as never, { userId: "sintetis", peran: "pemantau" })).rejects.toThrow("Forbidden");
  });

  it("tidak bisa mengekspor", async () => {
    mocks.results = [viewer];
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: "a", format: "pdf" }) });
    expect(response.status).toBe(403);
  });
});
