/**
 * DV-06 — benchmark jumlah statement & waktu `getProjectCentricData()` pada PostgreSQL lokal sementara.
 * Dilewati bila `DV06_LOCAL_PG_URL` kosong; guard disposable DB + opt-in wajib. Berkas yang sama dijalankan pada baseline `main`
 * (5fc59cd) dan pada HEAD agar perbandingannya apel-dengan-apel. Waktu pada DB lokal bukan indikasi latensi Neon;
 * yang bermakna adalah jumlah statement (round-trip) dan kebenaran hasil.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@/server/db/schema";

import { assertDv06Database, validateDv06LocalUrl } from "./dv06-local-db";

const url = validateDv06LocalUrl(process.env.DV06_LOCAL_PG_URL, process.env.DV06_ALLOW_DESTRUCTIVE_TESTS);
const run = url ? describe : describe.skip;
const h = vi.hoisted(() => ({ n: { v: 0 }, dbRef: { db: null as unknown } }));

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...a: never[]) => unknown>(fn: T) => fn,
  revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn(),
}));
vi.mock("@/server/db", () => ({ get db() { return h.dbRef.db; } }));
vi.mock("@/server/actions/auth", () => ({
  getSession: vi.fn(async () => ({ user: { id: "bench-user" } })),
  requireSession: vi.fn(async () => ({ user: { id: "bench-user" } })),
  requireCapability: vi.fn(async () => ({ user: { id: "bench-user" } })),
  getCurrentUserAccess: vi.fn(async () => ({
    // BENCH_SU=1 → Super Admin (seluruh sumber agenda ber-scope); default: pegawai projects+calendar+announcement.
    isSuperAdmin: process.env.BENCH_SU === "1", userId: "bench-user",
    capabilities: ["projects:view", "calendar:view", "announcement:view"],
  })),
}));

run("DV-06 benchmark dashboard project-centric", () => {
  let pool: Pool;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    await assertDv06Database(pool, url!);
    const q = pool.query.bind(pool) as (...a: unknown[]) => unknown;
    (pool as unknown as { query: unknown }).query = (...a: unknown[]) => { h.n.v += 1; return q(...a); };
    h.dbRef.db = drizzle(pool, { schema });
    await pool.query("delete from calendar_events where id like 'dv06-fixture-%'");
    await pool.query("delete from users where id='bench-user'");
    await pool.query("insert into users (id, nama_lengkap, email) values ('bench-user','Bench','bench@example.test')");
    const rows = Array.from({ length: 12 }, (_, i) => `('dv06-fixture-bench-${i}','Agenda ${i}','other','${today} 00:00','${today} 00:00',true,true,null)`)
      .concat([`('dv06-fixture-bench-t','Besok','other','${tomorrow} 00:00','${tomorrow} 00:00',true,true,null)`]);
    await pool.query(`insert into calendar_events (id,title,event_type,start_date,end_date,all_day,is_public,user_id) values ${rows.join(",")}`);
  });
  afterAll(async () => { await pool?.end(); });

  it("mengukur statement dan median waktu (20 iterasi)", async () => {
    const { getProjectCentricData } = await import("@/server/actions/statistics");
    await getProjectCentricData(); // warm-up
    const times: number[] = [];
    let statements = 0;
    for (let i = 0; i < 20; i++) {
      h.n.v = 0;
      const t0 = performance.now();
      const d = await getProjectCentricData();
      times.push(performance.now() - t0);
      statements = h.n.v;
      expect(d.eventsToday ?? (d as unknown as { eventsToday?: number }).eventsToday).toBeGreaterThanOrEqual(0);
    }
    times.sort((a, b) => a - b);
    console.log(`[bench] statements=${statements} median_ms=${times[10]!.toFixed(2)} p95_ms=${times[18]!.toFixed(2)}`);
    expect(statements).toBeGreaterThan(0);
  });
});
