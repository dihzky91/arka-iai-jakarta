import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect, type PgTable } from "drizzle-orm/pg-core";
import { type SQL } from "drizzle-orm";
import { globalSearch } from "@/server/actions/search";
import { disposisi, suratKeluar, suratMasuk } from "@/server/db/schema";
import type { Capability } from "@/lib/rbac/capabilities";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getCurrentUserAccess: vi.fn(),
  select: vi.fn(),
}));

vi.mock("@/server/actions/auth", () => ({
  requireSession: mocks.requireSession,
  getCurrentUserAccess: mocks.getCurrentUserAccess,
}));
vi.mock("@/server/db", () => ({ db: { select: mocks.select } }));

const queries: { table: PgTable; condition: SQL | undefined }[] = [];

function grant(capabilities: Capability[], isSuperAdmin = false) {
  mocks.getCurrentUserAccess.mockResolvedValue({ capabilities, isSuperAdmin });
}

describe("Akses pencarian ARKA", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    queries.length = 0;
    mocks.requireSession.mockResolvedValue({ user: { id: "user-current" } });
    mocks.select.mockReturnValue({
      from: (table: PgTable) => {
        const query = {
          innerJoin: () => query,
          where: (condition?: SQL) => {
            queries.push({ table, condition });
            return query;
          },
          orderBy: () => query,
          limit: () => Promise.resolve([]),
        };
        return query;
      },
    });
  });

  it("memerlukan sesi sebelum menjalankan pencarian", async () => {
    mocks.requireSession.mockRejectedValue(new Error("Unauthorized"));
    await expect(globalSearch({ query: "rapat" })).rejects.toThrow(
      "Unauthorized",
    );
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it("melewati kueri data jika akun tidak punya capability terkait", async () => {
    grant(["cuti:view"]);
    await expect(globalSearch({ query: "rapat" })).resolves.toEqual([]);
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it("mencari hanya arsip yang dapat dibuka dari hasil", async () => {
    grant(["surat_keluar:view", "surat_masuk:view"]);
    await globalSearch({ query: "rapat" });
    expect(queries.map(({ table }) => table)).toEqual([suratKeluar]);

    queries.length = 0;
    grant(["surat_masuk:view", "disposisi:view"]);
    await globalSearch({ query: "rapat" });
    expect(queries.map(({ table }) => table)).toEqual([suratMasuk, disposisi]);
  });

  it.each([false, true])(
    "menjaga batas kotak masuk saat isSuperAdmin=%s",
    async (isSuperAdmin) => {
      grant(["disposisi:view"], isSuperAdmin);
      await globalSearch({ query: "rapat", userId: "user-other" });

      const condition = queries.find(
        ({ table }) => table === disposisi,
      )?.condition;
      expect(condition).toBeDefined();
      const { sql, params } = new PgDialect().sqlToQuery(condition!);
      expect(sql).toMatch(/"kepada_user_id" = \$1 and/);
      expect(params).toEqual([
        "user-current",
        "%rapat%",
        "%rapat%",
        "%rapat%",
        "user-other",
        "user-other",
      ]);
    },
  );
});
