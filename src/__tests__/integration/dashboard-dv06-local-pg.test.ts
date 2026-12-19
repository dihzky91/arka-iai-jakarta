/**
 * DV-06 — verifikasi SQL nyata pada PostgreSQL lokal sementara (BUKAN Neon/staging/production).
 *
 * Dilewati bila `DV06_LOCAL_PG_URL` kosong; guard disposable DB + opt-in wajib.
 * Jalankan berurutan (`vitest run src/__tests__/integration --no-file-parallelism`): berkas berbagi satu database. Schema dibuat oleh `drizzle-kit push`
 * pada database lokal itu. Menutup celah suite lain yang seluruhnya memakai mock DB: sintaks SQL, hitungan
 * statement, kuota agenda, scope RBAC, dan persistensi preferensi diuji terhadap mesin SQL sungguhan.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@/server/db/schema";

import { assertDv06Database, validateDv06LocalUrl } from "./dv06-local-db";

const url = validateDv06LocalUrl(process.env.DV06_LOCAL_PG_URL, process.env.DV06_ALLOW_DESTRUCTIVE_TESTS);
const run = url ? describe : describe.skip;

const h = vi.hoisted(() => ({
  statements: { n: 0 },
  access: { isSuperAdmin: false, capabilities: [] as string[] },
  userId: "dv06-user",
  dbRef: { db: null as unknown },
}));

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...a: never[]) => unknown>(fn: T) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/server/db", () => ({
  get db() {
    return h.dbRef.db;
  },
}));
vi.mock("@/server/actions/auth", () => ({
  getSession: vi.fn(async () => ({ user: { id: h.userId } })),
  requireSession: vi.fn(async () => ({ user: { id: h.userId } })),
  requireCapability: vi.fn(async () => ({ user: { id: h.userId } })),
  getCurrentUserAccess: vi.fn(async () => ({ ...h.access, userId: h.userId })),
}));

run("DV-06 — SQL nyata pada PostgreSQL lokal", () => {
  let pool: Pool;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    await assertDv06Database(pool, url!);
    const original = pool.query.bind(pool) as (...a: unknown[]) => unknown;
    (pool as unknown as { query: unknown }).query = (...a: unknown[]) => {
      h.statements.n += 1;
      return original(...a);
    };
    h.dbRef.db = drizzle(pool, { schema });
  });
  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await pool.query("delete from user_dashboard_preferences where user_id in ('dv06-user','dv06-other')");
    await pool.query("delete from calendar_events where id like 'dv06-fixture-%'");
    await pool.query("delete from users where id in ('dv06-user','dv06-other')");
    await pool.query(
      "insert into users (id, nama_lengkap, email) values ('dv06-user','DV06 User','dv06@example.test'),('dv06-other','DV06 Other','dv06o@example.test')",
    );
    h.statements.n = 0;
    h.access = { isSuperAdmin: false, capabilities: ["projects:view", "calendar:view"] };
  });

  async function seedEvents(todayCount: number, tomorrowCount: number, extra: { priv?: boolean } = {}) {
    const rows: string[] = [];
    for (let i = 0; i < todayCount; i++) rows.push(`('dv06-fixture-t${i}','Hari ini ${i}','other','${today} 00:00','${today} 00:00',true,true,null)`);
    for (let i = 0; i < tomorrowCount; i++) rows.push(`('dv06-fixture-b${i}','Besok ${i}','other','${plus(1)} 00:00','${plus(1)} 00:00',true,true,null)`);
    if (extra.priv) rows.push(`('dv06-fixture-priv','RAHASIA orang lain','other','${today} 00:00','${today} 00:00',true,false,'dv06-other')`);
    if (rows.length === 0) return;
    await pool.query(
      `insert into calendar_events (id,title,event_type,start_date,end_date,all_day,is_public,user_id) values ${rows.join(",")}`,
    );
  }

  it("project-centric end-to-end: SQL valid, hasil kosong benar, ≤ 3 + 11 statement", async () => {
    const { getProjectCentricData } = await import("@/server/actions/statistics");
    const data = await getProjectCentricData();
    expect(data.agenda.today).toEqual([]);
    expect(data.agenda.todayCountExact).toBe(true);
    // 3 statement project-centric + 11 sumber agenda (hanya sumber ber-scope yang jalan).
    expect(h.statements.n).toBeLessThanOrEqual(3 + 11);
    console.log("[bench] statement project-centric+agenda (data kosong):", h.statements.n);
  });

  it("CP04B-REV-02 pada SQL nyata: 45 agenda hari ini tidak menghabiskan kuota Event Mendatang", async () => {
    await seedEvents(45, 1);
    const { getProjectCentricData } = await import("@/server/actions/statistics");
    const t0 = performance.now();
    const data = await getProjectCentricData();
    const ms = performance.now() - t0;
    expect(data.agenda.today.length).toBeLessThanOrEqual(8);
    expect(data.agenda.todayCountExact).toBe(false); // >40 pada satu sumber → "N+"
    expect(data.agenda.upcoming.map((i) => i.title)).toContain("Besok 0");
    console.log(`[bench] 45 hari ini + 1 besok: ${h.statements.n} statement, ${ms.toFixed(1)} ms (DB lokal, bukan indikasi latensi Neon)`);
  });

  it("agenda multi-hari yang terpotong oleh kuota hari ini tetap tampil besok", async () => {
    await seedEvents(45, 0);
    await pool.query(
      "insert into calendar_events (id,title,event_type,start_date,end_date,all_day,is_public) values ($1,$2,'other',$3,$4,true,true)",
      ["dv06-fixture-multiday", "Agenda multi-hari", `${today} 12:00`, `${plus(1)} 12:00`],
    );
    const { getProjectCentricData } = await import("@/server/actions/statistics");
    const data = await getProjectCentricData();
    expect(data.agenda.upcoming.map((i) => i.title)).toContain("Agenda multi-hari");
    expect(data.agenda.todayCountExact).toBe(false);
  });

  it("QA-F01: 45 agenda multi-hari + awal besok dan H+2 tetap terlihat", async () => {
    for (let i = 0; i < 45; i++) {
      await pool.query(
        "insert into calendar_events (id,title,event_type,start_date,end_date,all_day,is_public) values ($1,$2,'other',$3,$4,true,true)",
        [`dv06-fixture-multi-${i}`, `Multi ${i}`, `${plus(-2)} 00:00`, `${plus(3)} 00:00`],
      );
    }
    for (const offset of [1, 2]) {
      await pool.query(
        "insert into calendar_events (id,title,event_type,start_date,end_date,all_day,is_public) values ($1,$2,'other',$3,$3,true,true)",
        [`dv06-fixture-new-${offset}`, `Mulai H+${offset}`, `${plus(offset)} 00:00`],
      );
    }
    const { getProjectCentricData } = await import("@/server/actions/statistics");
    const data = await getProjectCentricData();
    expect(data.agenda.upcoming.map((i) => i.title)).toEqual(expect.arrayContaining(["Mulai H+1", "Mulai H+2"]));
    expect(data.agenda.upcoming.some((i) => i.title.startsWith("Multi "))).toBe(true);
    expect(data.agenda.upcoming).toHaveLength(10);
    expect(data.agenda.todayCountExact).toBe(false);
  });

  it("agenda menghitung pasti ≤ 40 dan tidak membocorkan event privat milik user lain", async () => {
    await seedEvents(12, 2, { priv: true });
    const { getProjectCentricData } = await import("@/server/actions/statistics");
    const data = await getProjectCentricData();
    expect(data.agenda.todayCountExact).toBe(true);
    expect(data.agenda.todayCount).toBe(12);
    expect(JSON.stringify(data)).not.toContain("RAHASIA");
  });

  it("RBAC: tanpa calendar:view agenda kosong dan tidak ada query agenda", async () => {
    await seedEvents(5, 1);
    h.access = { isSuperAdmin: false, capabilities: ["projects:view"] };
    const { getProjectCentricData } = await import("@/server/actions/statistics");
    const data = await getProjectCentricData();
    expect(data.agenda.today).toEqual([]);
    expect(data.agenda.upcoming).toEqual([]);
    expect(data.eventsToday).toBe(0);
  });

  it("selective fetching: hanya widget agenda hari ini → tanpa query project", async () => {
    await seedEvents(3, 0);
    const { getProjectCentricData } = await import("@/server/actions/statistics");
    h.statements.n = 0;
    const data = await getProjectCentricData({ tasks: false, projects: false, myTasks: false, agenda: true, upcoming: false, announcements: false });
    expect(data.agenda.todayCount).toBe(3);
    expect(h.statements.n).toBeLessThanOrEqual(11);
  });

  it("preferensi: simpan → baca ulang (urutan+visibilitas), simpan parsial mempertahankan widget lain, reset", async () => {
    const { saveUserDashboardPreferences, getUserDashboardPreferences, resetDashboardPreferences } = await import(
      "@/server/actions/dashboard-preferences"
    );
    expect(await getUserDashboardPreferences()).toBeNull();
    expect((await saveUserDashboardPreferences([
      { widgetKey: "quick_stats", visible: true, sortOrder: 0 },
      { widgetKey: "today_agenda", visible: false, sortOrder: 1 },
      { widgetKey: "upcoming_events", visible: true, sortOrder: 2 },
    ])).ok).toBe(true);
    let rows = await getUserDashboardPreferences();
    expect(rows?.map((r) => [r.widgetKey, r.visible, r.sortOrder])).toEqual([
      ["quick_stats", true, 0], ["today_agenda", false, 1], ["upcoming_events", true, 2],
    ]);
    // simpan ulang hanya satu widget: yang lain tetap
    expect((await saveUserDashboardPreferences([{ widgetKey: "quick_stats", visible: false, sortOrder: 5 }])).ok).toBe(true);
    rows = await getUserDashboardPreferences();
    expect(rows?.find((r) => r.widgetKey === "quick_stats")).toMatchObject({ visible: false, sortOrder: 5 });
    expect(rows?.find((r) => r.widgetKey === "today_agenda")?.visible).toBe(false);
    // widget di luar capability ditolak dan tidak ditulis
    h.access = { isSuperAdmin: false, capabilities: ["projects:view"] };
    const denied = await saveUserDashboardPreferences([{ widgetKey: "metric_keuangan", visible: true, sortOrder: 0 }]);
    expect(denied.ok).toBe(false);
    expect((await getUserDashboardPreferences())?.some((r) => r.widgetKey === "metric_keuangan")).toBe(false);
    // widget tidak dikenal dan payload ber-field ekstra ditolak server
    expect((await saveUserDashboardPreferences([{ widgetKey: "tidak_ada", visible: true, sortOrder: 0 }])).ok).toBe(false);
    expect((await saveUserDashboardPreferences([{ widgetKey: "quick_stats", visible: true, sortOrder: 0, extra: 1 } as never])).ok).toBe(false);
    await resetDashboardPreferences();
    expect(await getUserDashboardPreferences()).toBeNull();
  });
});
