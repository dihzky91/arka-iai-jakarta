import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";

const mocks = vi.hoisted(() => ({
  counts: {} as Record<string, number>,
  exists: true,
  del: vi.fn(),
  audit: vi.fn(),
  guard: vi.fn(),
  transaction: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/server/db", () => {
  const tx = {
    select: () => ({ from: (table: Parameters<typeof getTableName>[0]) => ({
      where: () => {
        const rows = Promise.resolve([{ count: mocks.counts[getTableName(table)] ?? 0 }]);
        return Object.assign(rows, { for: () => Promise.resolve(mocks.exists ? [{ id: "kelas" }] : []) });
      },
    }) }),
    delete: mocks.del,
  };
  mocks.transaction.mockImplementation((callback) => callback(tx));
  return { db: { transaction: mocks.transaction } };
});
vi.mock("@/server/actions/auth", () => ({ requirePermission: mocks.guard }));
vi.mock("@/server/lib/audit", () => ({ writeAuditLog: mocks.audit }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate, updateTag: vi.fn() }));
vi.mock("@/lib/validators/jadwalOtomatis.schema", () => ({}));
vi.mock("@/lib/utils", () => ({ addDaysToIsoDate: vi.fn() }));
vi.mock("@/lib/jadwal-otomatis/scheduleSimulator", () => ({ expandIsoDateRange: vi.fn() }));
vi.mock("@/server/actions/jadwal-otomatis/honorarium-utils", () => ({ toNumber: vi.fn() }));
vi.mock("@/server/actions/jadwal-otomatis/generate", () => ({ generateSchedule: vi.fn() }));

import { deleteKelasOtomatis } from "@/server/actions/jadwal-otomatis/kelasOtomatis";

describe("delete kelas with FK dependencies", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.counts = {};
    mocks.exists = true;
    mocks.guard.mockResolvedValue({ user: { id: "test" } });
    mocks.del.mockReturnValue({ where: vi.fn().mockResolvedValue([]) });
    mocks.audit.mockResolvedValue(undefined);
  });
  it.each(["certificate_batches", "course_pauses", "honorarium_items", "peserta_kelas", "kelas_ujian"])(
    "blocks removal if %s references the class", async (table) => {
      mocks.counts[table] = 1;
      expect(await deleteKelasOtomatis("kelas")).toMatchObject({ ok: false });
      expect(mocks.del).not.toHaveBeenCalled();
      expect(mocks.audit).not.toHaveBeenCalled();
    }
  );
  it("deletes unreferenced class and records audit inside transaction", async () => {
    expect(await deleteKelasOtomatis("kelas")).toEqual({ ok: true });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.del).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ entitasId: "kelas" }), expect.objectContaining({ delete: mocks.del }));
  });
  it("handles a wrapped foreign-key violation without audit or revalidation", async () => {
    mocks.del.mockReturnValue({ where: vi.fn().mockRejectedValue({ cause: { code: "23503" } }) });
    expect(await deleteKelasOtomatis("kelas")).toMatchObject({ ok: false });
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("does not touch the DB for forbidden caller", async () => {
    mocks.guard.mockRejectedValue(new Error("Forbidden"));
    await expect(deleteKelasOtomatis("kelas")).rejects.toThrow("Forbidden");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
