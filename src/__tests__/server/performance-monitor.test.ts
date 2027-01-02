import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ results: [] as unknown[][], columns: [] as string[][] }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/actions/auth", () => ({ requireSession: async () => ({ user: { id: "sintetis", isSuperAdmin: true } }) }));
vi.mock("@/server/lib/audit", () => ({ writeAuditLog: vi.fn() }));
vi.mock("@/server/db", () => ({
  db: {
    select: (fields?: Record<string, unknown>) => {
      mocks.columns.push(Object.keys(fields ?? {}));
      const rows = mocks.results.shift() ?? [];
      const query: Record<string, unknown> = { then: (resolve: (value: unknown[]) => unknown) => resolve(rows) };
      for (const method of ["from", "innerJoin", "leftJoin", "where", "orderBy", "limit"]) query[method] = () => query;
      return query;
    },
  },
}));

import { canMonitorPerformance, canOpenPerformance, getPerformanceMonitor } from "@/server/lib/performance/monitor";

beforeEach(() => {
  mocks.results = [];
  mocks.columns = [];
});

it("menolak bila database tidak lagi mencatat akun sebagai super admin aktif", async () => {
  await expect(canMonitorPerformance()).resolves.toBe(false);
  await expect(canOpenPerformance()).resolves.toBe(false);
  await expect(getPerformanceMonitor()).rejects.toThrow("Forbidden");
});

it("hanya mengambil nama dan status", async () => {
  const period = { id: 3, tahun: 2026, triwulan: 3, status: "open" };
  const rows = [{ subjectNama: "Pegawai Sintetis", status: "submitted" }];
  mocks.results = [[{ userId: "sintetis", isSuperAdmin: true, peran: null }], [{ ...period, createdBy: "x" }], rows];
  await expect(getPerformanceMonitor("3")).resolves.toEqual({ periods: [period], selected: period, rows });
  expect(mocks.columns.at(-1)).toEqual(["subjectNama", "status"]);
});
