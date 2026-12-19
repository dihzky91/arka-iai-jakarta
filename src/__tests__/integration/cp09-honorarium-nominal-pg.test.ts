/**
 * CP-09E — akurasi nominal honorarium bukan nol pada SQL nyata (PostgreSQL lokal sementara, BUKAN Neon).
 * Fixture sintetis dengan nominal tetap; tidak ada pembayaran nyata. Dilewati tanpa `DV06_LOCAL_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@/server/db/schema";

import { assertDv06Database, validateDv06LocalUrl } from "./dv06-local-db";

const url = validateDv06LocalUrl(process.env.DV06_LOCAL_PG_URL, process.env.DV06_ALLOW_DESTRUCTIVE_TESTS);
const run = url ? describe : describe.skip;
const h = vi.hoisted(() => ({ dbRef: { db: null as unknown } }));

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...a: never[]) => unknown>(fn: T) => fn,
  revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn(),
}));
vi.mock("@/server/db", () => ({ get db() { return h.dbRef.db; } }));
vi.mock("@/server/actions/auth", () => ({
  requireSession: vi.fn(async () => ({ user: { id: "cp09-fin" } })),
  requireAnyCapability: vi.fn(async () => ({ user: { id: "cp09-fin" } })),
  requireCapability: vi.fn(async () => ({ user: { id: "cp09-fin" } })),
  getSession: vi.fn(async () => ({ user: { id: "cp09-fin" } })),
}));

run("CP-09E — nominal honorarium (fixture sintetis nominal bukan nol)", () => {
  let pool: Pool;
  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    await assertDv06Database(pool, url!);
    h.dbRef.db = drizzle(pool, { schema });
    const c = await pool.connect();
    try {
      // Hanya pada DB lokal sekali pakai: lewati FK agar fixture minimal (tidak memengaruhi logika agregasi).
      await c.query("set session_replication_role = replica");
      await c.query("delete from honorarium_deductions where batch_id like 'cp09-hb-%'");
      await c.query("delete from honorarium_items where batch_id like 'cp09-hb-%'");
      await c.query("delete from honorarium_batches");
      const batch = (id: string, status: string, paid: boolean) =>
        c.query(
          "insert into honorarium_batches (id, document_number, status, period_start, period_end, submitted_at, paid_at) values ($1,$2,$3,'2026-12-01','2026-12-31', now() - interval '3 day', $4)",
          [id, `CP09/${id}`, status, paid ? new Date() : null],
        );
      await batch("cp09-hb-draft", "draft", false);
      await batch("cp09-hb-kirim", "dikirim_ke_keuangan", false);
      await batch("cp09-hb-proses", "diproses_keuangan", false);
      await batch("cp09-hb-bayar", "dibayar", true);
      const item = (id: string, b: string, amount: number) =>
        c.query(
          "insert into honorarium_items (id, batch_id, assignment_id, session_id, kelas_id, program_id, scheduled_date, paid_instructor_id, paid_instructor_name, source, materi_block, rate_snapshot, amount) values ($1,$2,$4,$5,'k','p','2026-12-10','i','Instruktur Sintetis','assignment','M1',$3,$3)",
          [id, b, amount, `a-${id}`, `s-${id}`],
        );
      await item("cp09-hi-1", "cp09-hb-kirim", 1_500_000);
      await item("cp09-hi-2", "cp09-hb-kirim", 2_250_000);
      await item("cp09-hi-3", "cp09-hb-proses", 800_000);
      await item("cp09-hi-4", "cp09-hb-bayar", 1_000_000);
      await item("cp09-hi-5", "cp09-hb-draft", 9_999_999); // draft tidak boleh terhitung
      await c.query(
        "insert into honorarium_deductions (id, batch_id, instructor_id, deduction_type, description, amount) values ('cp09-hd-1','cp09-hb-kirim','i','pph','Potongan sintetis',250000)",
      );
    } finally {
      await c.query("set session_replication_role = default");
      c.release();
    }
  });
  afterAll(async () => { await pool?.end(); });

  it("outstanding, dibayar bulan ini, YTD, dan total dibayar sesuai nominal fixture", async () => {
    const { getKeuanganDashboardMetrics } = await import("@/server/actions/statistics");
    const m = await getKeuanganDashboardMetrics();
    // kirim: 1.500.000 + 2.250.000 - 250.000 = 3.500.000; proses: 800.000 -> outstanding 4.300.000
    expect(m.totals.outstanding).toBe(4_300_000);
    expect(m.totals.bulanIni).toBe(1_000_000);
    expect(m.totals.ytd).toBe(1_000_000);
    expect(m.totals.paidAllTime).toBe(1_000_000);
    expect(m.statusCounts).toMatchObject({ draft: 1, dikirimKeuangan: 1, diprosesKeuangan: 1, dibayar: 1, locked: 0 });
    expect(m.oldestPending?.netAmount).toBe(3_500_000);
  });

  it("G-08: pembayaran bulan lalu dan tahun lalu memisahkan bulanIni, ytd, dan paidAllTime", async () => {
    const yearOf = (d: Date) => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric" }).format(d));
    const DAY = 86_400_000;
    const lastMonth = new Date(Date.now() - 40 * DAY);
    const lastYear = new Date(Date.now() - 400 * DAY);
    const lastMonthSameYear = yearOf(lastMonth) === yearOf(new Date());
    const c = await pool.connect();
    try {
      await c.query("set session_replication_role = replica");
      for (const [id, when, amount] of [["cp09-hb-lm", lastMonth, 500_000], ["cp09-hb-ly", lastYear, 700_000]] as const) {
        await c.query(
          "insert into honorarium_batches (id, document_number, status, period_start, period_end, submitted_at, paid_at) values ($1,$2,'dibayar','2026-12-01','2026-12-31', now() - interval '3 day', $3)",
          [id, `CP09/${id}`, when],
        );
        await c.query(
          "insert into honorarium_items (id, batch_id, assignment_id, session_id, kelas_id, program_id, scheduled_date, paid_instructor_id, paid_instructor_name, source, materi_block, rate_snapshot, amount) values ($1,$2,$4,$5,'k','p','2026-12-10','i','Instruktur Sintetis','assignment','M1',$3,$3)",
          [`${id}-i`, id, amount, `a-${id}`, `s-${id}`],
        );
      }
      const { getKeuanganDashboardMetrics } = await import("@/server/actions/statistics");
      const m = await getKeuanganDashboardMetrics();
      expect(m.totals.bulanIni).toBe(1_000_000);
      expect(m.totals.ytd).toBe(1_000_000 + (lastMonthSameYear ? 500_000 : 0));
      expect(m.totals.paidAllTime).toBe(2_200_000);
      expect(m.totals.bulanIni).toBeLessThanOrEqual(m.totals.ytd);
      expect(m.totals.ytd).toBeLessThan(m.totals.paidAllTime);
    } finally {
      await c.query("delete from honorarium_items where batch_id in ('cp09-hb-lm','cp09-hb-ly')");
      await c.query("delete from honorarium_batches where id in ('cp09-hb-lm','cp09-hb-ly')");
      await c.query("set session_replication_role = default");
      c.release();
    }
  });
});
