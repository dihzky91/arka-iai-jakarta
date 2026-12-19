/**
 * CP-09A — isolasi project/milestone/agenda pada SQL nyata (PostgreSQL lokal sementara, BUKAN Neon).
 * Kebijakan PO: project internal hanya untuk owner/anggota dan administrator RBAC; milestone mengikuti
 * project induk; agenda pribadi hanya untuk pemiliknya. Dilewati bila `DV06_LOCAL_PG_URL` kosong.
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
  who: { id: "cp09-a", isSuperAdmin: false, capabilities: ["calendar:view", "projects:view"] as string[], role: "staff" as string | null },
}));

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...a: never[]) => unknown>(fn: T) => fn,
  revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn(),
}));
vi.mock("@/server/db", () => ({ get db() { return h.dbRef.db; } }));
vi.mock("@/server/actions/auth", () => ({
  getSession: vi.fn(async () => ({ user: { id: h.who.id } })),
  requireSession: vi.fn(async () => ({ user: { id: h.who.id } })),
  requireCapability: vi.fn(async () => ({ user: { id: h.who.id } })),
  requirePermission: vi.fn(async () => ({ user: { id: h.who.id } })),
  getCurrentUserAccess: vi.fn(async () => ({ ...h.who, roleId: null })),
}));

const P1 = "09000000-0000-4000-8000-000000000001"; // A = member
const P2 = "09000000-0000-4000-8000-000000000002"; // A = owner
const P3 = "09000000-0000-4000-8000-000000000003"; // B saja (privat bagi A)
const TITLE = { [P1]: "CP09 PROJ-ALPHA", [P2]: "CP09 PROJ-BETA", [P3]: "CP09 PROJ-RAHASIA" };

function monthNow() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit" }).formatToParts(new Date());
  return { year: Number(parts.find((p) => p.type === "year")!.value), month: Number(parts.find((p) => p.type === "month")!.value) };
}

run("CP-09A — isolasi project & agenda pada SQL nyata", () => {
  let pool: Pool;
  const { year, month } = monthNow();
  const day = (d: number) => `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    await assertDv06Database(pool, url!);
    const q = pool.query.bind(pool) as (...a: unknown[]) => unknown;
    (pool as unknown as { query: unknown }).query = (...a: unknown[]) => { h.n.v += 1; return q(...a); };
    h.dbRef.db = drizzle(pool, { schema });
    const ids = ["cp09-a", "cp09-b", "cp09-admin", "cp09-noview"];
    await pool.query("delete from calendar_events where id like 'cp09-%'");
    await pool.query("delete from project_tasks where project_id = any($1)", [[P1, P2, P3]]);
    await pool.query("delete from project_timesheets where project_id = any($1)", [[P1, P2, P3]]);
    await pool.query("delete from project_milestones where project_id = any($1)", [[P1, P2, P3]]);
    await pool.query("delete from project_members where project_id = any($1)", [[P1, P2, P3]]);
    await pool.query("delete from projects where id = any($1)", [[P1, P2, P3]]);
    await pool.query("delete from users where id = any($1)", [ids]);
    for (const id of ids) {
      await pool.query("insert into users (id, nama_lengkap, email) values ($1,$2,$3)", [id, `Pengguna ${id}`, `${id}@example.test`]);
    }
    await pool.query("update users set role='admin' where id='cp09-admin'");
    for (const [id, title] of Object.entries(TITLE)) {
      await pool.query(
        "insert into projects (id, title, type, created_by, start_date, end_date, lokasi, is_template) values ($1,$2,'Workshop','cp09-b',$3,$4,$5,false)",
        [id, title, day(10), day(12), `LOKASI-${title}`],
      );
      await pool.query("insert into project_milestones (project_id, title, target_date) values ($1,$2,$3)", [id, `MS ${title}`, day(11)]);
      await pool.query(
        "insert into project_timesheets (project_id, user_id, start_time, end_time, duration_minutes) values ($1,'cp09-b', now() - interval '2 hour', now() - interval '1 hour', 60)",
        [id],
      );
    }
    await pool.query("insert into project_members (project_id, user_id, role, added_by) values ($1,'cp09-a','member','cp09-b'),($2,'cp09-a','owner','cp09-b'),($3,'cp09-b','owner','cp09-b'),($1,'cp09-noview','member','cp09-b')", [P1, P2, P3]);
    // Agenda pribadi A dan B, plus baris sinkronisasi project lama (public) milik P3.
    const ev = (id: string, title: string, userId: string | null, pub: boolean, entType: string | null, entId: string | null) =>
      pool.query(
        "insert into calendar_events (id, title, event_type, start_date, all_day, user_id, is_public, entitas_type, entitas_id) values ($1,$2,'other',$3,true,$4,$5,$6,$7)",
        [id, title, `${day(10)} 03:00:00`, userId, pub, entType, entId],
      );
    await ev("cp09-ev-a", "CP09 AGENDA-PRIBADI-A", "cp09-a", false, null, null);
    await ev("cp09-ev-b", "CP09 AGENDA-PRIBADI-B", "cp09-b", false, null, null);
    await ev("cp09-ev-pub", "CP09 AGENDA-PUBLIK", null, true, null, null);
    await ev("cp09-ev-legacy", "Project: CP09 PROJ-RAHASIA", null, true, "project", P3);
  });
  afterAll(async () => { await pool?.end(); });

  const as = (id: string, over: Partial<typeof h.who> = {}) => {
    h.who = { id, isSuperAdmin: false, capabilities: ["calendar:view", "projects:view"], role: "staff", ...over };
  };
  async function feedText() {
    const { getCalendarMonthFeed } = await import("@/server/actions/calendar");
    h.n.v = 0;
    const feed = await getCalendarMonthFeed(year, month);
    return { text: JSON.stringify(feed), statements: h.n.v };
  }

  it("kebijakan PO: pemegang projects:view melihat semua project dan milestone di kalender (baca saja)", async () => {
    as("cp09-a");
    const { text } = await feedText();
    expect(text).toContain("CP09 PROJ-ALPHA");
    expect(text).toContain("CP09 PROJ-BETA");
    expect(text).toContain("CP09 PROJ-RAHASIA"); // bukan anggota, tetapi pemegang projects:view
    expect(text).toContain("MS CP09 PROJ-RAHASIA");
    expect(text).not.toContain("cp09-ev-legacy"); // baris sinkronisasi lama tetap tersaring
    expect(text).toContain("CP09 AGENDA-PUBLIK");
    expect(text).toContain("CP09 AGENDA-PRIBADI-A");
    expect(text).not.toContain("CP09 AGENDA-PRIBADI-B");
  });

  it("agenda pribadi tidak tertukar antar pengguna meski project terbuka untuk dibaca", async () => {
    as("cp09-b");
    const { text } = await feedText();
    expect(text).toContain("CP09 PROJ-RAHASIA");
    expect(text).toContain("CP09 PROJ-ALPHA");
    expect(text).toContain("CP09 PROJ-BETA");
    expect(text).toContain("CP09 AGENDA-PRIBADI-B");
    expect(text).not.toContain("CP09 AGENDA-PRIBADI-A");
  });

  it("administrator RBAC (role admin) mengikuti mekanisme existing: melihat seluruh project", async () => {
    as("cp09-admin", { isSuperAdmin: true, capabilities: [], role: "admin" });
    const { text } = await feedText();
    for (const t of Object.values(TITLE)) expect(text).toContain(t);
  });

  it("anggota tanpa capability projects:view tidak menerima project/milestone sama sekali (dan tanpa query-nya)", async () => {
    as("cp09-noview", { capabilities: ["calendar:view"] });
    const viewer = await feedText();
    expect(viewer.text).not.toContain("CP09 PROJ-");
    as("cp09-a");
    const member = await feedText();
    // Dua query project/milestone tidak dijalankan untuk pengguna tanpa hak lihat.
    expect(member.statements - viewer.statements).toBe(2);
  });

  it("getCalendarEvents: userId dari klien tidak membuka agenda pribadi orang lain; baris project lama tersaring", async () => {
    as("cp09-a");
    const { getCalendarEvents } = await import("@/server/actions/calendar");
    const mine = (await getCalendarEvents()).map((e) => e.title);
    expect(mine).toContain("CP09 AGENDA-PRIBADI-A");
    expect(mine).not.toContain("CP09 AGENDA-PRIBADI-B");
    expect(mine).not.toContain("Project: CP09 PROJ-RAHASIA");
    const spoof = (await getCalendarEvents({ userId: "cp09-b", includePublic: true })).map((e) => e.title);
    expect(spoof).not.toContain("CP09 AGENDA-PRIBADI-B");
  });

  it("update/delete/deadline dengan userId milik orang lain ditolak", async () => {
    as("cp09-a");
    const { updateManualCalendarEvent, deleteManualCalendarEvent, getUpcomingDeadlines } = await import("@/server/actions/calendar");
    const input = { title: "x", category: "other" as const, startDateIso: day(10), allDay: true, isPublic: false };
    // Event milik orang lain: tidak ditemukan untuk pengguna ini, baris tidak berubah.
    await expect(updateManualCalendarEvent("cp09-ev-b", input)).rejects.toThrow();
    await deleteManualCalendarEvent("cp09-ev-b");
    await expect(getUpcomingDeadlines("cp09-b")).rejects.toThrow("Forbidden");
    const { rows } = await pool.query("select title from calendar_events where id='cp09-ev-b'");
    expect(rows[0]?.title).toBe("CP09 AGENDA-PRIBADI-B");
  });

  it("G-02: agenda hasil sinkronisasi (entitas_type terisi) tidak bisa diubah/dihapus lewat CRUD manual, walau milik sendiri", async () => {
    as("cp09-a");
    await pool.query("delete from calendar_events where id='cp09-ev-disp'");
    await pool.query(
      "insert into calendar_events (id, title, event_type, start_date, all_day, user_id, is_public, entitas_type, entitas_id) values ('cp09-ev-disp','CP09 DISPOSISI-A','other',$1,true,'cp09-a',false,'disposisi','cp09-disp-1')",
      [`${day(10)} 03:00:00`],
    );
    const { updateManualCalendarEvent, deleteManualCalendarEvent } = await import("@/server/actions/calendar");
    const input = { title: "DIUBAH", category: "other" as const, startDateIso: day(10), allDay: true, isPublic: false };
    await expect(updateManualCalendarEvent("cp09-ev-disp", input)).rejects.toThrow();
    await deleteManualCalendarEvent("cp09-ev-disp");
    const { rows } = await pool.query("select title from calendar_events where id='cp09-ev-disp'");
    expect(rows[0]?.title).toBe("CP09 DISPOSISI-A");
  });

  it("G-02: kategori sistem (ujian, admin_jaga) ditolak saat runtime pada create dan update", async () => {
    as("cp09-a");
    const { createManualCalendarEvent, updateManualCalendarEvent } = await import("@/server/actions/calendar");
    const base = { title: "CP09 KATEGORI", startDateIso: day(10), allDay: true, isPublic: false };
    for (const category of ["ujian", "admin_jaga", "disposisi"]) {
      await expect(createManualCalendarEvent({ ...base, category } as never)).rejects.toThrow("Kategori agenda tidak valid");
      await expect(updateManualCalendarEvent("cp09-ev-a", { ...base, category } as never)).rejects.toThrow("Kategori agenda tidak valid");
    }
    const { rows } = await pool.query("select count(*)::int as n from calendar_events where title='CP09 KATEGORI'");
    expect(rows[0].n).toBe(0);
  });

  it("G-05: baris lama entitas_type=project_milestone (publik) tidak muncul di feed maupun getCalendarEvents", async () => {
    as("cp09-a");
    await pool.query("delete from calendar_events where id='cp09-ev-legacy-ms'");
    await pool.query(
      "insert into calendar_events (id, title, event_type, start_date, all_day, user_id, is_public, entitas_type, entitas_id) values ('cp09-ev-legacy-ms','CP09 LEGACY-MS-RAHASIA','other',$1,true,null,true,'project_milestone',$2)",
      [`${day(10)} 03:00:00`, P3],
    );
    const { text } = await feedText();
    expect(text).not.toContain("LEGACY-MS-RAHASIA");
    const { getCalendarEvents } = await import("@/server/actions/calendar");
    expect((await getCalendarEvents()).map((e) => e.title)).not.toContain("CP09 LEGACY-MS-RAHASIA");
  });

  it("daftar tugas saya memuat tugas yang ditugaskan kepada pengguna, juga pada project yang hanya dibaca", async () => {
    await pool.query("delete from project_tasks where project_id = any($1)", [[P1, P3]]);
    await pool.query(
      "insert into project_tasks (project_id, title, status, assignee_id, created_by) values ($1,'CP09 TUGAS-P1','todo','cp09-noview','cp09-b'),($2,'CP09 TUGAS-P3-BEKAS','todo','cp09-noview','cp09-b')",
      [P1, P3],
    );
    as("cp09-noview");
    const { listMyTasks } = await import("@/server/actions/project-global");
    const titles = (await listMyTasks()).map((t) => t.title);
    expect(titles).toContain("CP09 TUGAS-P1");
    expect(titles).toContain("CP09 TUGAS-P3-BEKAS");
  });

  it("G-03: mengeluarkan anggota melepas penugasan tugasnya, sehingga tidak lagi tampil", async () => {
    as("cp09-admin", { isSuperAdmin: true, capabilities: [], role: "admin" });
    const { removeProjectMember } = await import("@/server/actions/project-core");
    const res = await removeProjectMember(P1, "cp09-noview");
    expect(res.ok).toBe(true);
    const { rows } = await pool.query("select assignee_id from project_tasks where project_id=$1 and title='CP09 TUGAS-P1'", [P1]);
    expect(rows[0].assignee_id).toBeNull();
    as("cp09-noview");
    const { listMyTasks } = await import("@/server/actions/project-global");
    expect((await listMyTasks()).map((t) => t.title)).not.toContain("CP09 TUGAS-P1");
    await pool.query("insert into project_members (project_id, user_id, role, added_by) values ($1,'cp09-noview','member','cp09-b') on conflict do nothing", [P1]);
  });

  it("ringkasan project dari modul PPL: pemegang projects:view membaca; tanpa projects:view dan bukan anggota mendapat null", async () => {
    await pool.query("update projects set ppl_kegiatan_id = null where id = any($1)", [[P1, P3]]);
    await pool.query("delete from ppl_kegiatan where nama_kegiatan='CP09 KEGIATAN'");
    const { rows: kg } = await pool.query(
      "insert into ppl_kegiatan (nama_kegiatan, kategori_ppl, tipe_pelaksanaan, tanggal_mulai, tanggal_selesai, skp) values ('CP09 KEGIATAN','Audit',(select enumlabel from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='tipe_pelaksanaan' limit 1)::tipe_pelaksanaan,$1,$1,1) returning id",
      [day(10)],
    );
    await pool.query("update projects set ppl_kegiatan_id=$1 where id=$2", [kg[0].id, P3]);
    try {
      const { getEmbeddedProjectData } = await import("@/server/actions/ppl-evaluasi/project-embedded");
      as("cp09-a");
      expect((await getEmbeddedProjectData(kg[0].id))?.title).toBe("CP09 PROJ-RAHASIA");
      as("cp09-noview", { capabilities: ["calendar:view", "pplEvaluasi:view"] });
      expect(await getEmbeddedProjectData(kg[0].id)).toBeNull();
      as("cp09-b");
      expect((await getEmbeddedProjectData(kg[0].id))?.title).toBe("CP09 PROJ-RAHASIA");
    } finally {
      await pool.query("update projects set ppl_kegiatan_id = null where id=$1", [P3]);
      await pool.query("delete from ppl_kegiatan where nama_kegiatan='CP09 KEGIATAN'");
    }
  });

  it("timesheet global dan laporan project memuat semua project bagi pemegang projects:view; laporan <= 2 statement", async () => {
    as("cp09-a");
    const { listGlobalTimesheets, getGlobalTimesheetSummary, getProjectsReport } = await import("@/server/actions/project-global");
    const ts = await listGlobalTimesheets();
    expect(ts.map((r) => r.projectTitle).sort()).toEqual(["CP09 PROJ-ALPHA", "CP09 PROJ-BETA", "CP09 PROJ-RAHASIA"]);
    const sum = await getGlobalTimesheetSummary();
    expect(sum.byProject.map((r) => r.projectTitle)).toContain("CP09 PROJ-RAHASIA");
    h.n.v = 0;
    const report = await getProjectsReport();
    const reportStatements = h.n.v;
    expect(report.map((r) => r.title).filter((t) => t.startsWith("CP09")).sort()).toEqual(["CP09 PROJ-ALPHA", "CP09 PROJ-BETA", "CP09 PROJ-RAHASIA"]);
    expect(reportStatements).toBeLessThanOrEqual(2); // sebelumnya 1 + 3 per project (N+1)
    as("cp09-admin", { isSuperAdmin: true, capabilities: [], role: "admin" });
    const all = await getProjectsReport();
    expect(all.filter((r) => r.title.startsWith("CP09")).length).toBe(3);
  });

  it("pencarian referensi chat memuat semua project bagi pemegang projects:view, tidak bagi yang tanpa hak lihat", async () => {
    as("cp09-a");
    const { searchChatReferences } = await import("@/server/actions/internal-chat");
    const found = await searchChatReferences("CP09 PROJ");
    const titles = found.filter((r) => r.category === "Project").map((r) => r.title).sort();
    expect(titles).toEqual(["CP09 PROJ-ALPHA", "CP09 PROJ-BETA", "CP09 PROJ-RAHASIA"]);
    as("cp09-noview", { capabilities: ["calendar:view"] });
    expect((await searchChatReferences("CP09 PROJ")).filter((r) => r.category === "Project")).toEqual([]);
  });

  it("daftar undangan massal tidak memuat direktori pegawai bagi pengguna tanpa project yang dikelola", async () => {
    as("cp09-noview");
    const { getBulkInviteOptions } = await import("@/server/actions/project-core");
    const res = await getBulkInviteOptions();
    expect(res.users).toEqual([]);
    expect(res.projects).toEqual([]);
    as("cp09-a");
    const owner = await getBulkInviteOptions();
    expect(owner.users.length).toBeGreaterThan(0);
    expect(owner.projects.map((p) => p.title)).toEqual(["CP09 PROJ-BETA"]);
  });
  it("R07: non-admin mendapat pesan sama untuk project tidak ada dan project yang bukan miliknya", async () => {
    as("cp09-a");
    const { bulkAddProjectMembers } = await import("@/server/actions/project-core");
    const ghost = "09000000-0000-4000-8000-0000000000ff";
    const notMine = await bulkAddProjectMembers({ projectIds: [P3], userIds: ["cp09-b"], role: "member" });
    const missing = await bulkAddProjectMembers({ projectIds: [ghost], userIds: ["cp09-b"], role: "member" });
    expect(notMine.ok).toBe(false);
    expect(missing.ok).toBe(false);
    expect((missing as { error: string }).error).toBe((notMine as { error: string }).error);
  });

  it("G-08: pencarian referensi chat mengikuti capability surat_masuk/surat_keluar dan admin role=admin non-Super Admin", async () => {
    await pool.query("delete from surat_masuk where perihal like 'CP09 SM-%'");
    await pool.query("delete from surat_keluar where perihal like 'CP09 SK-%'");
    // Isi kolom wajib secara generik agar fixture tidak bergantung pada skema lengkap.
    const ins = async (t: string, perihal: string) => {
      const { rows: info } = await pool.query(
        "select column_name, data_type, udt_name, is_nullable, column_default from information_schema.columns where table_name=$1",
        [t],
      );
      const vals: Record<string, unknown> = {};
      for (const col of info.filter((r) => r.is_nullable === "NO" && r.column_default === null)) {
        const c = col.column_name as string;
        if (c === "perihal") vals[c] = perihal;
        else if (col.data_type === "USER-DEFINED") {
          const { rows } = await pool.query("select enumlabel from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname=$1 limit 1", [col.udt_name]);
          vals[c] = rows[0].enumlabel;
        } else if (col.data_type === "date") vals[c] = day(10);
        else if (String(col.data_type).includes("timestamp")) vals[c] = new Date();
        else if (["integer", "bigint", "numeric"].includes(col.data_type)) vals[c] = 1;
        else if (col.data_type === "boolean") vals[c] = false;
        else vals[c] = "cp09-x";
      }
      const keys = Object.keys(vals);
      await pool.query(`insert into ${t} (${keys.join(",")}) values (${keys.map((_, k) => `$${k + 1}`).join(",")})`, keys.map((k) => vals[k]));
    };
    await ins("surat_masuk", "CP09 SM-RAHASIA");
    await ins("surat_keluar", "CP09 SK-RAHASIA");
    try {
      const { searchChatReferences } = await import("@/server/actions/internal-chat");
      const cats = async () => (await searchChatReferences("CP09 ")).map((r) => r.category);
      as("cp09-noview", { capabilities: ["calendar:view"] });
      expect(await cats()).not.toContain("Surat Masuk");
      expect(await cats()).not.toContain("Surat Keluar");
      as("cp09-noview", { capabilities: ["surat_masuk:view"] });
      expect(await cats()).toContain("Surat Masuk");
      expect(await cats()).not.toContain("Surat Keluar");
      as("cp09-noview", { capabilities: ["surat_keluar:view"] });
      expect(await cats()).toContain("Surat Keluar");
      expect(await cats()).not.toContain("Surat Masuk");
      // role=admin tetapi bukan Super Admin: diperlakukan sebagai admin (isProjectAdmin).
      as("cp09-admin", { isSuperAdmin: false, capabilities: [], role: "admin" });
      const adminCats = await cats();
      expect(adminCats).toContain("Surat Masuk");
      expect(adminCats).toContain("Surat Keluar");
      expect(adminCats).toContain("Project");
    } finally {
      await pool.query("delete from surat_masuk where perihal like 'CP09 SM-%'");
      await pool.query("delete from surat_keluar where perihal like 'CP09 SK-%'");
    }
  });

  it("kebijakan PO: non-anggota pemegang projects:view membaca detail project tetapi DITOLAK menulis", async () => {
    as("cp09-a"); // bukan anggota P3
    const core = await import("@/server/actions/project-core");
    const detail = await core.getProjectById(P3);
    expect(detail?.title).toBe("CP09 PROJ-RAHASIA");
    expect(detail?.currentUserProjectRole).toBe("viewer");
    expect((await core.getProjectMembers(P3)).length).toBeGreaterThan(0);
    const list = await core.listProjects({});
    const row = list.rows.find((r) => r.id === P3);
    expect(row?.currentUserProjectRole).toBeNull();
    // Tulis: ditolak (anggota/peran diperlukan).
    const upd = await core.updateProjectStatus(P3, "on_hold").catch((e: Error) => ({ ok: false as const, error: e.message }));
    expect((upd as { ok: boolean }).ok).toBe(false);
    const rm = await core.removeProjectMember(P3, "cp09-b");
    expect(rm.ok).toBe(false);
    const { rows } = await pool.query("select status from projects where id=$1", [P3]);
    expect(rows[0].status).not.toBe("on_hold");
    const { rows: mem } = await pool.query("select 1 from project_members where project_id=$1 and user_id='cp09-b'", [P3]);
    expect(mem.length).toBe(1);
    // Tanpa projects:view dan bukan anggota: ditolak membaca.
    as("cp09-noview", { capabilities: ["calendar:view"] });
    await expect(core.getProjectById(P3)).rejects.toThrow("Forbidden");
  });
});
