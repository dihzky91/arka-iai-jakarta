import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  superAdmin: vi.fn(async () => ({ user: { id: "synthetic-superadmin" } })),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/db", () => ({
  db: { select: mocks.select, insert: mocks.insert, update: mocks.update, delete: mocks.remove },
}));
// Setiap guard lama diluluskan: penolakan harus datang dari gerbang penutupan.
vi.mock("@/server/actions/auth", () => ({
  requireSession: mocks.superAdmin,
  requirePermission: mocks.superAdmin,
  requireAnyCapability: mocks.superAdmin,
}));

import * as actions from "@/server/actions/penilaianKinerja";
import { listAuditLog } from "@/server/actions/auditLog";

beforeEach(() => vi.clearAllMocks());

const navigationSource = readFileSync(
  join(process.cwd(), "src/components/layout/navigation.ts"),
  "utf8",
);

describe("PM-02a: modul penilaian kinerja lama ditutup", () => {
  const entries = Object.entries(actions).filter(([, value]) => typeof value === "function");

  it("mencakup seluruh server action", () => {
    expect(entries.length).toBeGreaterThanOrEqual(25);
  });

  it.each(entries)("%s menolak tanpa menyentuh database", async (_name, action) => {
    await expect((action as (arg: unknown) => Promise<unknown>)({})).rejects.toThrow(
      "Modul penilaian kinerja lama sudah ditutup.",
    );
    for (const operation of [mocks.select, mocks.insert, mocks.update, mocks.remove]) {
      expect(operation).not.toHaveBeenCalled();
    }
  });

  it("semua halaman lama berakhir 404 tanpa mengambil data", () => {
    const root = join(process.cwd(), "src/app/(dashboard)/penilaian-kinerja");
    const pages = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) =>
      file.endsWith("page.tsx"),
    );
    expect(pages).toHaveLength(7);
    for (const page of pages) {
      const source = readFileSync(join(root, page), "utf8");
      expect(source).toContain("notFound();");
      expect(source).not.toContain("@/server");
    }
  });

  it("menu tidak lagi menautkan modul lama", () => {
    expect(navigationSource).not.toContain("/penilaian-kinerja");
  });

  it("audit log tidak menampilkan detail penilaian", async () => {
    const selections: Record<string, unknown>[] = [];
    mocks.select.mockImplementation((selection: Record<string, unknown>) => {
      selections.push(selection);
      const chain: Record<string, unknown> = {
        then: (resolve: (rows: unknown[]) => unknown) => resolve([]),
      };
      for (const method of ["from", "leftJoin", "where", "orderBy", "limit", "offset"]) {
        chain[method] = () => chain;
      }
      return chain;
    });

    await listAuditLog();

    const detail = selections.find((selection) => "detail" in selection)?.detail;
    const query = new PgDialect().sqlToQuery(detail as Parameters<PgDialect["sqlToQuery"]>[0]);
    expect(query.sql).toContain("= 'penilaian_kinerja' then null");
  });
});
