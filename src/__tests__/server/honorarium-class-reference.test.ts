// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, requirePermission, requireAnyCapability } = vi.hoisted(() => ({
  query: vi.fn<(statement: string, params: unknown[], method: string) => Promise<{ rows: unknown[][] }>>(),
  requirePermission: vi.fn(),
  requireAnyCapability: vi.fn(),
}));

vi.mock("@/server/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return { db: drizzle(query) };
});
vi.mock("@/server/actions/auth", () => ({
  requirePermission,
  requireAnyCapability,
  requireCapability: vi.fn(),
  getCurrentUserAccess: vi.fn(),
}));
vi.mock("@/server/lib/honorarium-payment", () => ({ saveHonorariumPayment: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { getHonorariumBatchDetail, listHonorariumBatchesPage } from "@/server/actions/jadwal-otomatis/honorarium-batch-crud";
import { exportHonorariumTransferInstructions } from "@/server/actions/jadwal-otomatis/honorarium-payments";

const batch = "fixture-batch";
const day = "2026-12-12";
const instant = "2026-12-12 00:00:00";
const cls = ["kelas-a", "Brevet C Angkatan 25", 25, "Weekend Pagi"];
const cls2 = ["kelas-b", "Brevet C Angkatan 25", 25, "Weekend Siang"];

describe("honorarium class reference read models", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    requirePermission.mockResolvedValue({});
    requireAnyCapability.mockResolvedValue({});
  });
  it("joins class master through the honorarium item and keeps gross/net and per-instructor class references", async () => {
    query.mockImplementation(async (sql, params) => {
      if (sql.includes('from "honorarium_batches"')) {
        return { rows: [[batch, "HON-001", day, day, "dikirim_ke_keuangan", null, null, null, null, null, null, null, null, null, null, null, null, null, instant, instant]] };
      }
      if (sql.includes('from "honorarium_items"') && sql.includes('join "kelas_pelatihan"')) {
        expect(sql).toContain('"honorarium_items"."kelas_id" = "kelas_pelatihan"."id"');
        expect(params).toContain(batch);
        return { rows: [
          ["item-a", day, "Brevet C", ...cls, "ins-a", "Fixture A", "actual", "Materi", "middle", "480000", "480000"],
          ["item-b", day, "Brevet C", ...cls2, "ins-a", "Fixture A", "planned", "Materi", "middle", "480000", "480000"],
        ] };
      }
      if (sql.includes('from "honorarium_items"')) return { rows: [["ins-a", "Fixture A", 2, "960000"]] };
      if (sql.includes('from "honorarium_deductions"')) return { rows: [["ins-a", "10000"]] };
      return { rows: [] };
    });
    const detail = await getHonorariumBatchDetail(batch);
    expect(detail?.items).toHaveLength(2);
    expect(detail?.items[0]).toMatchObject({ kelasId: "kelas-a", angkatan: 25, classTypeName: "Weekend Pagi" });
    expect(detail?.recaps[0]).toMatchObject({
      totalSessions: 2, grossAmount: 960000, netAmount: 950000,
      classReferences: ["Brevet C Angkatan 25 · Weekend Pagi", "Brevet C Angkatan 25 · Weekend Siang"],
    });
  });
  it("loads class references only for the visible payment queue page without changing aggregate totals", async () => {
    query.mockImplementation(async (sql, params) => {
      if (sql.includes('from "honorarium_batches"')) return { rows: [[batch, "HON-001", day, day, "dikirim_ke_keuangan", null, instant, null, null, null, instant]] };
      if (sql.includes('select distinct')) {
        expect(params).toContain(batch);
        return { rows: [[batch, "kelas-a", "Brevet C", ...cls.slice(1)]] };
      }
      if (sql.includes('from "honorarium_items"')) return { rows: [[batch, 2, "960000"]] };
      if (sql.includes('from "honorarium_deductions"')) return { rows: [[batch, "10000"]] };
      return { rows: [] };
    });
    const page = await listHonorariumBatchesPage({ financeOnly: true });
    expect(page.rows[0]).toMatchObject({ itemCount: 2, netAmount: 950000, classReferences: ["Brevet C Angkatan 25 · Weekend Pagi"] });
    expect(page.totals.netAmount).toBe(950000);
  });
  it("adds class references to transfer CSV without splitting instructors or changing amounts", async () => {
    query.mockImplementation(async (sql) => {
      if (sql.includes('select distinct')) return { rows: [
        ["ins-a", "kelas-a", "Brevet C", ...cls.slice(1)],
        ["ins-a", "kelas-b", "Brevet C", ...cls2.slice(1)],
      ] };
      if (sql.includes('from "honorarium_items"')) return { rows: [["ins-a", "Fixture A", "960000", null, null, null]] };
      if (sql.includes('from "honorarium_deductions"')) return { rows: [["ins-a", "10000"]] };
      return { rows: [] };
    });
    const result = await exportHonorariumTransferInstructions(batch);
    expect(result.data.csv.trim().split("\n")).toEqual([
      "Nama Instruktur,Bank,Nomor Rekening,Nama Pemilik Rekening,Gross,Potongan,Net,Kelas Pelatihan",
      "Fixture A,,,,960000.00,10000.00,950000.00,Brevet C Angkatan 25 · Weekend Pagi; Brevet C Angkatan 25 · Weekend Siang",
    ]);
  });
});
