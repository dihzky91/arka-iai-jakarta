// @vitest-environment node

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@/server/db/schema";
import { listAbsensiKaryawan } from "@/server/actions/absensi";
import { GET as getDetail } from "@/app/api/absensi/[recordId]/route";
import { addAbsensiLocation, deleteAbsensiLocation, updateAbsensiConfig } from "@/server/actions/absensi-clock";
import { archiveAttendanceLocation, createAttendanceLocation, updateAttendanceLocation } from "@/server/actions/attendance-management";
import { listAuditLog } from "@/server/actions/auditLog";

const { getSession, database } = vi.hoisted(() => ({
  getSession: vi.fn(),
  database: { db: undefined as unknown },
}));
vi.mock("@/server/auth", () => ({ auth: { api: { getSession } } }));
vi.mock("@/server/db", () => ({
  get db() { return database.db; },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));

const connectionString = process.env.B1_TEST_DATABASE_URL;
const namespace = "b1_" + randomUUID().replaceAll("-", "");
const { Pool } = createRequire(import.meta.url)("pg");
const own = "fixture-owner";
const other = "fixture-other";
const date = "2026-12-10";
const location = { namaLokasi: "Fixture", lat: 12.345, lng: 23.456, radiusMeter: 150 };
const config = {
  namaLokasi: location.namaLokasi, officeLat: location.lat, officeLng: location.lng,
  radiusMeter: 250, wajibGpsWfo: true, weekdayJamMasuk: "09:00", weekdayJamPulang: "18:00",
  weekendJamMasuk: "09:00", weekendJamPulang: "17:00", toleransiTerlambatMenit: 0,
};

describe.skipIf(!connectionString)("B1 attendance on PostgreSQL", () => {
  let admin: InstanceType<typeof Pool>;
  let pool: InstanceType<typeof Pool>;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let fixtureCreated = false;

  beforeAll(async () => {
    const url = new URL(connectionString!);
    if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" ||
        url.pathname !== "/arka_b1_fixture" || url.search || url.hash) {
      throw new Error("Use a disposable loopback PostgreSQL database named arka_b1_fixture.");
    }
    const ddl = execFileSync(process.execPath, [
      "node_modules/drizzle-kit/bin.cjs", "export", "--dialect", "postgresql",
      "--schema", "./src/server/db/schema.ts",
    ], { encoding: "utf8" });
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query('create schema "' + namespace + '"');
    fixtureCreated = true;
    pool = new Pool({
      connectionString,
      application_name: namespace,
      options: "-c search_path=" + namespace + " -c statement_timeout=8000",
      max: 4,
    });
    await pool.query(ddl.replaceAll('"public".', '"' + namespace + '".'));
    db = drizzle(pool, { schema });
    database.db = db;
  }, 20000);

  afterAll(async () => {
    await pool?.end();
    try {
      if (fixtureCreated) await admin.query('drop schema "' + namespace + '" cascade');
    } finally {
      await admin?.end();
    }
  });

  beforeEach(async () => {
    await pool.query("truncate users, absensi_karyawan, audit_log, absensi_config, absensi_locations restart identity cascade");
    await db.insert(schema.users).values([
      { id: own, namaLengkap: "Owner", email: "owner@example.invalid", role: "staff" },
      { id: other, namaLengkap: "Other", email: "other@example.invalid", role: "admin", isSuperAdmin: true },
    ]);
    getSession.mockResolvedValue({ user: { id: own } });
  });

  it("combines owner and report predicates, and conceals foreign record existence", async () => {
    await db.insert(schema.absensiKaryawan).values([
      { id: "own", userId: own, tanggal: date, latMasuk: location.lat },
      { id: "own-old", userId: own, tanggal: "2026-12-09" },
      { id: "other", userId: other, tanggal: date },
      { id: "unlinked", tanggal: date },
    ]);
    const report = await listAbsensiKaryawan({ tanggalMulai: date, tanggalSelesai: date });
    expect(report.total).toBe(1);
    expect(report.rows.map(({ id }) => id)).toEqual(["own"]);
    expect(report.rows[0]).not.toHaveProperty("latMasuk");

    const get = (recordId: string) => getDetail(new Request("http://localhost/api/absensi/" + recordId), {
      params: Promise.resolve({ recordId }),
    });
    expect((await get("own")).status).toBe(200);
    const missing = await get("missing");
    expect(missing.status).toBe(404);
    const expectedBody = await missing.text();
    for (const id of ["other", "unlinked"]) {
      const response = await get(id);
      expect(response.status).toBe(404);
      expect(await response.text()).toBe(expectedBody);
    }
  });

  it("includes other owners and unlinked records in report_all within the date filter", async () => {
    await db.insert(schema.userCapabilityOverrides).values({
      userId: own, capability: "absensi:report_all", effect: "grant",
    });
    await db.insert(schema.absensiKaryawan).values([
      { id: "own", userId: own, tanggal: date },
      { id: "other", userId: other, tanggal: date },
      { id: "unlinked", tanggal: date },
      { id: "old", userId: other, tanggal: "2026-12-09" },
    ]);
    const report = await listAbsensiKaryawan({ tanggalMulai: date, tanggalSelesai: date });
    expect(report.total).toBe(3);
    expect(report.rows.map(({ id }) => id).sort()).toEqual(["other", "own", "unlinked"]);
  });

  it("redacts historical audit payloads in SQL and preserves unrelated details", async () => {
    getSession.mockResolvedValue({ user: { id: other } });
    const privateDetail = { latMasuk: location.lat, officeLat: location.lat, catatan: "private", namaLokasi: "private" };
    const expected = {
      absensi_config: { radiusMeter: 0, wajibGpsWfo: false },
      absensi_location: { radiusMeter: 150, isActive: false },
      absensi_karyawan: { workDate: date, status: "hadir" },
      unrelated: privateDetail,
    };
    for (const [entitasType, allowed] of Object.entries(expected)) {
      await db.insert(schema.auditLog).values({ entitasType, detail: { ...privateDetail, ...allowed } });
    }
    const { rows } = await listAuditLog();
    expect(Object.fromEntries(rows.map(({ entitasType, detail }) => [entitasType, detail]))).toEqual(expected);
  });

  it("preserves an existing configuration when the update cannot be audited", async () => {
    getSession.mockResolvedValue({ user: { id: other } });
    await db.insert(schema.absensiConfig).values(config);
    const original = await db.select().from(schema.absensiConfig);
    await pool.query("alter table audit_log add constraint fixture_reject_audit check (false)");
    try {
      await expect(updateAbsensiConfig({ ...config, radiusMeter: 350 })).rejects.toThrow(
        "Gagal menyimpan pengaturan absensi.",
      );
      expect(await db.select().from(schema.absensiConfig)).toEqual(original);
      expect(await db.select().from(schema.auditLog)).toEqual([]);
    } finally {
      await pool.query("alter table audit_log drop constraint fixture_reject_audit");
    }
    await expect(updateAbsensiConfig({ ...config, radiusMeter: 350 })).resolves.toEqual({ ok: true });
    expect(await db.select().from(schema.absensiConfig)).toEqual([
      expect.objectContaining({ id: original[0]?.id, radiusMeter: 350 }),
    ]);
    expect(await db.select().from(schema.auditLog)).toHaveLength(1);
  });

  it.each([
    ["legacy add", () => addAbsensiLocation(location)],
    ["legacy delete", () => deleteAbsensiLocation(1)],
    ["config bootstrap", () => updateAbsensiConfig(config)],
    ["managed create", () => createAttendanceLocation(location)],
    ["managed update", () => updateAttendanceLocation({ ...location, id: 1, radiusMeter: 333 })],
    ["managed archive", () => archiveAttendanceLocation({ id: 1 })],
  ] as const)("rolls back %s when audit insertion fails", async (_name, mutate) => {
    getSession.mockResolvedValue({ user: { id: other } });
    await db.insert(schema.absensiLocations).values({ ...location, namaLokasi: "Existing fixture" });
    const original = await db.select().from(schema.absensiLocations);
    // Force the audit INSERT to fail inside PostgreSQL without replacing the transaction executor.
    await pool.query("alter table audit_log add constraint fixture_reject_audit check (false)");
    try {
      await expect(mutate()).rejects.toBeInstanceOf(Error);
      expect(await db.select().from(schema.absensiLocations)).toEqual(original);
      expect(await db.select().from(schema.absensiConfig)).toEqual([]);
      expect(await db.select().from(schema.auditLog)).toEqual([]);
    } finally {
      await pool.query("alter table audit_log drop constraint fixture_reject_audit");
    }
    await expect(mutate()).resolves.toMatchObject({ ok: true });
    expect(await db.select().from(schema.auditLog)).toHaveLength(1);
  });

  it("serializes two bootstrap transactions against an empty configuration", async () => {
    getSession.mockResolvedValue({ user: { id: other } });
    const blocker = await pool.connect();
    await blocker.query("begin");
    await blocker.query("select pg_advisory_xact_lock(hashtext('arka-legacy-absensi-config'))");
    const updates = Promise.allSettled([
      updateAbsensiConfig(config),
      updateAbsensiConfig({ ...config, radiusMeter: 350 }),
    ]);
    let waiting = 0;
    try {
      const deadline = Date.now() + 4000;
      while (waiting < 2 && Date.now() < deadline) {
        const result = await admin.query(
          "select count(*)::int as count from pg_stat_activity where application_name = $1 and wait_event = 'advisory'",
          [namespace],
        );
        waiting = result.rows[0].count;
        if (waiting < 2) await new Promise((resolve) => setTimeout(resolve, 25));
      }
    } finally {
      try {
        await blocker.query("rollback");
      } finally {
        blocker.release();
        await updates;
      }
    }
    expect(waiting).toBe(2);
    for (const result of await updates) expect(result).toEqual({ status: "fulfilled", value: { ok: true } });
    const saved = await db.select().from(schema.absensiConfig);
    expect(saved).toHaveLength(1);
    const [row] = saved;
    if (!row) throw new Error("Missing configuration after bootstrap");
    expect([250, 350]).toContain(row.radiusMeter);
    const audit = await db.select().from(schema.auditLog);
    expect(audit).toHaveLength(2);
    expect(audit.map(({ entitasId }) => entitasId)).toEqual([String(row.id), String(row.id)]);
  }, 12000);
});
