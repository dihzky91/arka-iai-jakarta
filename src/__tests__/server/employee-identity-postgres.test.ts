// @vitest-environment node
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import * as schema from "@/server/db/schema";
import { employeeIdentity, activeEmployeeIdentity } from "@/server/lib/employee-identity";

const require = createRequire(import.meta.url);
const { withFixture } = require("../../../scripts/c1/fixture.cjs") as {
  withFixture: (run: (client: unknown, config: Record<string, unknown>) => Promise<void>) => Promise<void>;
};

describe.skipIf(!process.env.C1_PG_BIN)("EM-03 local PostgreSQL identity", () => {
  it("separates accounts and retains history on reclassification", async () => {
    await withFixture(async (_client, config) => {
      const pool = new Pool({ ...config, max: 2 });
      try {
        const db = drizzle(pool, { schema });
        await db.insert(schema.users).values([
          { id: "em-admin", namaLengkap: "Synthetic Admin", email: "em-admin@example.invalid", accountKind: "system", isSuperAdmin: true, role: "admin" },
          { id: "em-test", namaLengkap: "Synthetic Test", email: "em-test@example.invalid", accountKind: "test", isActive: false },
          { id: "em-pending", namaLengkap: "Synthetic Pending", email: "em-pending@example.invalid" },
          { id: "em-employee", namaLengkap: "Synthetic Employee", email: "em-employee@example.invalid", accountKind: "employee" },
        ]);
        await db.insert(schema.saldoCutiTahunan).values({
          userId: "em-employee", tahun: 2026, kuotaAwal: 10, cutiTerpakai: 0, cutiBersamaTerpakai: 0, sisaCuti: 10,
        });
        const employeeIds = async () => (await db.select({ id: schema.users.id }).from(schema.users).where(employeeIdentity())).map((r) => r.id);
        expect(await employeeIds()).toContain("em-employee");
        expect(await employeeIds()).not.toContain("em-admin");
        expect(await employeeIds()).not.toContain("em-test");
        expect(await employeeIds()).not.toContain("em-pending");
        const [pending] = await db.select().from(schema.users).where(eq(schema.users.id, "em-pending"));
        expect(pending).toMatchObject({ accountKind: "unclassified", jenisPegawai: null });
        await db.update(schema.users).set({ isActive: false }).where(eq(schema.users.id, "em-employee"));
        expect(await employeeIds()).toContain("em-employee");
        expect((await db.select({ id: schema.users.id }).from(schema.users).where(activeEmployeeIdentity())).map((r) => r.id)).not.toContain("em-employee");
        await db.update(schema.users).set({ accountKind: "non_employee" }).where(eq(schema.users.id, "em-employee"));
        expect(await employeeIds()).not.toContain("em-employee");
        const [retained] = await db.select().from(schema.saldoCutiTahunan).where(eq(schema.saldoCutiTahunan.userId, "em-employee"));
        expect(retained).toMatchObject({ userId: "em-employee", sisaCuti: 10 });
        const [admin] = await db.select().from(schema.users).where(eq(schema.users.id, "em-admin"));
        expect(admin).toMatchObject({ accountKind: "system", role: "admin", isSuperAdmin: true, isActive: true });
      } finally { await pool.end(); }
    });
  });
});
