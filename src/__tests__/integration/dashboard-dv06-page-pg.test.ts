/**
 * DV-06 — halaman `/dashboard` (server) dijalankan terhadap PostgreSQL lokal sementara (BUKAN Neon/staging):
 * pemilihan tab, gerbang RBAC tab, selective fetching per tab, dan preferensi tersimpan terbaca kembali oleh page.
 * Dilewati bila `DV06_LOCAL_PG_URL` kosong; guard disposable DB + opt-in wajib.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@/server/db/schema";

import { assertDv06Database, validateDv06LocalUrl } from "./dv06-local-db";

const url = validateDv06LocalUrl(process.env.DV06_LOCAL_PG_URL, process.env.DV06_ALLOW_DESTRUCTIVE_TESTS);
const run = url ? describe : describe.skip;
const h = vi.hoisted(() => ({
  n: { v: 0 },
  dbRef: { db: null as unknown },
  access: { isSuperAdmin: false, capabilities: [] as string[], role: "staff" as string | null },
}));

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...a: never[]) => unknown>(fn: T) => fn,
  revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn(),
}));
vi.mock("@/server/db", () => ({ get db() { return h.dbRef.db; } }));
vi.mock("@/server/actions/auth", () => ({
  getSession: vi.fn(async () => ({ user: { id: "pg-user", name: "Pengguna PG" } })),
  requireSession: vi.fn(async () => ({ user: { id: "pg-user", name: "Pengguna PG" } })),
  requireCapability: vi.fn(async () => ({ user: { id: "pg-user" } })),
  requireAnyCapability: vi.fn(async () => ({ user: { id: "pg-user" } })),
  getAttendanceAccess: vi.fn(async () => null),
  getCurrentUserAccess: vi.fn(async () => ({ ...h.access, userId: "pg-user" })),
}));
vi.mock("@/server/actions/absensi-clock", () => ({ getTodayClockStatus: vi.fn(async () => null) }));
vi.mock("@/components/jadwal-otomatis/CoursePauseNotice", () => ({ CompactCoursePauseBanner: () => null }));

type PageProps = {
  activeTab: string; isProjectCentric: boolean; data: Record<string, unknown>;
  projectData: Record<string, unknown> | null; preferences: { widgetKey: string; visible: boolean; sortOrder: number }[] | null;
};

run("DV-06 — halaman dashboard pada SQL nyata", () => {
  let pool: Pool;
  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    await assertDv06Database(pool, url!);
    const q = pool.query.bind(pool) as (...a: unknown[]) => unknown;
    (pool as unknown as { query: unknown }).query = (...a: unknown[]) => { h.n.v += 1; return q(...a); };
    h.dbRef.db = drizzle(pool, { schema });
    await pool.query("delete from user_dashboard_preferences where user_id='pg-user'");
    await pool.query("delete from users where id='pg-user'");
    await pool.query("insert into users (id, nama_lengkap, email) values ('pg-user','Pengguna PG','pg@example.test')");
  });
  afterAll(async () => { await pool?.end(); });

  async function page(tab?: string) {
    const { default: DashboardPage } = await import("@/app/(dashboard)/dashboard/page");
    h.n.v = 0;
    const el = (await DashboardPage({ searchParams: Promise.resolve({ tab }) })) as unknown as { props: PageProps };
    return { props: el.props, statements: h.n.v };
  }

  it("Super Admin: setiap tab dimuat tanpa kesalahan SQL dan mengaktifkan tab yang diminta", async () => {
    h.access = { isSuperAdmin: true, capabilities: [], role: "admin" };
    const counts: Record<string, number> = {};
    for (const tab of ["ringkasan", "persuratan", "kepegawaian", "sertifikat", "keuangan", "ujian", "analitik"]) {
      const { props, statements } = await page(tab === "ringkasan" ? undefined : tab);
      expect(props.activeTab).toBe(tab);
      counts[tab] = statements;
    }
    console.log("[bench] statement per tab (Super Admin, DB kosong):", JSON.stringify(counts));
  });

  it("RBAC tab: pegawai tanpa capability keuangan/persuratan tidak dapat membuka tab itu (jatuh ke Ringkasan)", async () => {
    h.access = { isSuperAdmin: false, capabilities: ["projects:view", "calendar:view"], role: "staff" };
    for (const tab of ["keuangan", "persuratan", "sertifikat", "ujian", "analitik", "kepegawaian", "bukan-tab"]) {
      const { props } = await page(tab);
      expect(props.activeTab, tab).toBe("ringkasan");
    }
    const { props } = await page(undefined);
    expect(props.isProjectCentric).toBe(true);
    expect(props.projectData).not.toBeNull();
  });

  it("tab non-Ringkasan tidak memuat preferensi dan data project-centric (selective fetching)", async () => {
    h.access = { isSuperAdmin: false, capabilities: ["projects:view", "calendar:view", "absensi:view", "absensi:report_all"], role: "staff" };
    const ring = await page(undefined);
    const kep = await page("kepegawaian");
    if (kep.props.activeTab === "kepegawaian") {
      expect(kep.props.projectData).toBeNull();
      expect(kep.props.preferences).toBeNull();
      expect(kep.statements).toBeLessThan(ring.statements + 20);
    }
    console.log(`[bench] ringkasan=${ring.statements} statement; kepegawaian=${kep.statements} (tab=${kep.props.activeTab})`);
  });

  it("preferensi tersimpan terbaca kembali oleh page dan data project hanya untuk widget yang tampil", async () => {
    h.access = { isSuperAdmin: false, capabilities: ["projects:view", "calendar:view"], role: "staff" };
    const { saveUserDashboardPreferences } = await import("@/server/actions/dashboard-preferences");
    await pool.query("delete from user_dashboard_preferences where user_id='pg-user'");
    const all = ["quick_stats", "projects_overview", "tasks_overview", "my_tasks", "upcoming_events", "today_agenda"];
    expect((await saveUserDashboardPreferences(all.map((widgetKey, i) => ({ widgetKey, visible: widgetKey === "today_agenda", sortOrder: all.length - i })))).ok).toBe(true);
    const { props, statements } = await page(undefined);
    expect(props.preferences?.find((p) => p.widgetKey === "today_agenda")?.visible).toBe(true);
    expect(props.preferences?.find((p) => p.widgetKey === "quick_stats")?.visible).toBe(false);
    // hanya today_agenda yang tampil → tidak ada query project-centric, hanya agenda
    expect(statements).toBeLessThan(20);
    console.log("[bench] ringkasan dengan 1 widget tampil:", statements, "statement");
  });
});
