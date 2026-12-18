import { PgDialect } from "drizzle-orm/pg-core";
import { getTableName } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Stmt = { table: string; joins: string[]; sql: string; params: unknown[]; limit?: number };
const h = vi.hoisted(() => ({
  statements: [] as Stmt[],
  rows: {} as Record<string, unknown[] | ((s: Stmt) => unknown[])>,
  cache: new Map<string, unknown>(),
  tagIndex: new Map<string, Set<string>>(),
  cacheRuns: { n: 0 },
}));

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...a: never[]) => Promise<unknown>>(fn: T, key: string[], opts: { tags?: string[] }) =>
    async (...args: Parameters<T>) => {
      const k = JSON.stringify([key, args]);
      if (!h.cache.has(k)) {
        h.cacheRuns.n += 1;
        h.cache.set(k, await fn(...args));
        for (const tag of opts.tags ?? []) {
          if (!h.tagIndex.has(tag)) h.tagIndex.set(tag, new Set());
          h.tagIndex.get(tag)!.add(k);
        }
      }
      return h.cache.get(k);
    },
  updateTag: (tag: string) => {
    for (const k of h.tagIndex.get(tag) ?? []) h.cache.delete(k);
    h.tagIndex.delete(tag);
  },
}));

vi.mock("@/server/db", async () => {
  const { PgDialect: Dialect } = await import("drizzle-orm/pg-core");
  const { getTableName: nameOf } = await import("drizzle-orm");
  const dialect = new Dialect();
  return {
    db: {
      select: () => {
        const stmt: Stmt = { table: "", joins: [], sql: "", params: [] };
        const chain: Record<string, unknown> = {};
        chain.from = (t: never) => { stmt.table = nameOf(t); return chain; };
        chain.innerJoin = (t: never) => { stmt.joins.push(nameOf(t)); return chain; };
        chain.leftJoin = chain.innerJoin;
        chain.where = (cond: never) => {
          const q = dialect.sqlToQuery(cond);
          stmt.sql = q.sql; stmt.params = q.params; return chain;
        };
        chain.orderBy = (...order: Parameters<typeof dialect.sqlToQuery>[0][]) => {
          for (const term of order) {
            const q = dialect.sqlToQuery(term);
            stmt.sql += ` ORDER BY ${q.sql}`;
            stmt.params.push(...q.params);
          }
          return chain;
        };
        chain.limit = (n: number) => { stmt.limit = n; h.statements.push(stmt); const src = h.rows[stmt.table]; const list = typeof src === "function" ? src(stmt) : (src ?? []); return Promise.resolve(list.slice(0, n)); };
        return chain;
      },
    },
  };
});

import { updateTag } from "next/cache";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import type { Capability } from "@/lib/rbac/capabilities";
import {
  AGENDA_ROWS_PER_SOURCE,
  assembleAgenda,
  buildAgendaScopeSignature,
  buildAgendaWindow,
  dedupeAgendaItems,
  EMPTY_ROWS,
  fetchAgendaRows,
  readDashboardAgenda,
  resolveAgendaScopes,
  type AgendaRowSet,
  type AgendaScopes,
  type DashboardAgendaItem,
} from "@/server/lib/dashboard-agenda";

void PgDialect; void getTableName;

const TODAY = "2026-12-18";
const access = (caps: Capability[], isSuperAdmin = false) => ({ isSuperAdmin, capabilities: caps });
const scopesFor = (caps: Capability[], su = false) => resolveAgendaScopes(access(caps, su));
const rows = (patch: Partial<AgendaRowSet>): AgendaRowSet => ({ ...EMPTY_ROWS, ...patch });
const run = (r: AgendaRowSet, opts: { userId?: string; scopes?: AgendaScopes; upcoming?: boolean } = {}) =>
  assembleAgenda(r, {
    userId: opts.userId ?? "me",
    scopes: opts.scopes ?? scopesFor([], true),
    window: buildAgendaWindow(TODAY, opts.upcoming ?? true),
    includeUpcoming: opts.upcoming ?? true,
  });

beforeEach(() => {
  h.statements.length = 0;
  h.rows = {};
  h.cache.clear();
  h.tagIndex.clear();
  h.cacheRuns.n = 0;
});

describe("CP-04B — jendela WIB", () => {
  it("rentang 8 hari mulai 00:00 WIB dan eksklusif di 00:00 WIB hari ke-9", () => {
    const w = buildAgendaWindow(TODAY, true);
    expect(w.endIso).toBe("2026-12-25");
    expect(w.startTs.toISOString()).toBe("2026-12-17T17:00:00.000Z");
    expect(w.endExclusiveTs.toISOString()).toBe("2026-12-25T17:00:00.000Z");
    expect(buildAgendaWindow(TODAY, false).endIso).toBe(TODAY);
  });

  it("batas hari WIB: 23:59:59 WIB tanggal 18 hari ini, 00:00 WIB tanggal 19 bukan hari ini", () => {
    const base = { entitasType: null, entitasId: null, eventType: "other", allDay: false };
    const out = run(rows({ calendar: [
      { ...base, id: "late", title: "Late", startDate: new Date("2026-12-18T16:59:59Z"), endDate: null },
      { ...base, id: "next", title: "Next", startDate: new Date("2026-12-18T17:00:00Z"), endDate: null },
      { ...base, id: "early", title: "Early", startDate: new Date("2026-12-17T17:00:00Z"), endDate: null },
      { ...base, id: "prevday", title: "Prev", startDate: new Date("2026-12-17T16:59:59Z"), endDate: null },
      { ...base, id: "edge", title: "Edge", startDate: new Date("2026-12-25T16:59:59Z"), endDate: null },
      { ...base, id: "out", title: "Out", startDate: new Date("2026-12-25T17:00:00Z"), endDate: null },
    ] }));
    expect(out.today.map((i) => i.id)).toEqual(["calendar_event:early", "calendar_event:late"]);
    expect(out.upcoming.map((i) => i.id)).toContain("calendar_event:next");
    expect(out.upcoming.map((i) => i.id)).toContain("calendar_event:edge");
    expect([...out.today, ...out.upcoming].map((i) => i.id)).not.toContain("calendar_event:out");
    expect([...out.today, ...out.upcoming].map((i) => i.id)).not.toContain("calendar_event:prevday");
  });

  it("predikat SQL memakai batas WIB sebagai parameter dan overlap (bukan start >= today)", async () => {
    await fetchAgendaRows({ userId: "me", scopes: scopesFor([], true), window: buildAgendaWindow(TODAY, true) });
    const cal = h.statements.find((s) => s.table === "calendar_events")!;
    expect(cal.params).toContainEqual(new Date("2026-12-25T17:00:00.000Z"));
    expect(cal.params).toContainEqual(new Date("2026-12-17T17:00:00.000Z"));
    expect(cal.sql).toMatch(/COALESCE\("calendar_events"\."end_date", "calendar_events"\."start_date"\)\s*>=/);
    const cuti = h.statements.find((s) => s.table === "pengajuan_cuti")!;
    expect(cuti.params).toEqual(expect.arrayContaining(["disetujui", "2026-12-25", TODAY]));
    expect(cuti.sql).toContain('"pengajuan_cuti"."tanggal_mulai" <=');
    expect(cuti.sql).toContain('"pengajuan_cuti"."tanggal_selesai" >=');
  });
});

describe("CP-04B — agenda multi-hari yang sedang berlangsung", () => {
  it("menyertakan item yang mulai sebelum hari ini tetapi belum selesai, dan membuang yang sudah selesai atau mulai setelah jendela", () => {
    const out = run(rows({
      cuti: [
        { id: "c-ongoing", userId: "me", namaLengkap: "Saya", jenisCuti: "tahunan", tanggalMulai: "2026-12-15", tanggalSelesai: "2026-12-20" },
        { id: "c-ended", userId: "me", namaLengkap: "Saya", jenisCuti: "tahunan", tanggalMulai: "2026-12-10", tanggalSelesai: "2026-12-17" },
        { id: "c-later", userId: "me", namaLengkap: "Saya", jenisCuti: "tahunan", tanggalMulai: "2026-12-26", tanggalSelesai: "2026-12-28" },
        { id: "c-last-day", userId: "me", namaLengkap: "Saya", jenisCuti: "tahunan", tanggalMulai: "2026-12-16", tanggalSelesai: "2026-12-18" },
      ],
      projects: [{ id: "p1", title: "Panjang", startDate: "2026-12-01", endDate: "2027-01-10", waktuMulai: null, waktuSelesai: null }],
      pauses: [{ id: "z1", kelasId: null, name: null, startDate: "2026-12-17", endDate: "2026-12-19" }],
    }));
    const ids = out.today.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(["cuti:c-ongoing", "cuti:c-last-day", "project:p1", "course_pause:z1"]));
    expect(ids).not.toContain("cuti:c-ended");
    expect(ids).not.toContain("cuti:c-later");
    expect(out.upcoming.map((i) => i.id)).not.toContain("cuti:c-later");
    expect(out.todayCount).toBe(4);
  });

  it("end date < start date dinormalisasi menjadi satu hari", () => {
    const out = run(rows({ projects: [{ id: "p", title: "Rusak", startDate: TODAY, endDate: "2026-12-01", waktuMulai: "09:00", waktuSelesai: "10:00" }] }));
    expect(out.today[0]).toMatchObject({ startDate: TODAY, endDate: TODAY, startTime: "09:00", endTime: "10:00", allDay: false });
  });

  it("jendela hanya-hari-ini memotong upcoming dan hanya menyertakan item hari ini", () => {
    const out = run(rows({ cutiBersama: [{ id: 1, tanggal: TODAY, keterangan: "A" }, { id: 2, tanggal: "2026-12-20", keterangan: "B" }] }), { upcoming: false });
    expect(out.upcoming).toEqual([]);
    expect(out.today.map((i) => i.id)).toEqual(["cuti_bersama:1"]);
  });
});

describe("CP-04B — deduplikasi", () => {
  const cal = (id: string, title: string, entitas?: [string, string]) => ({
    id, title, eventType: "ujian", entitasType: entitas?.[0] ?? null, entitasId: entitas?.[1] ?? null,
    startDate: new Date("2026-12-18T03:00:00Z"), endDate: null, allDay: false,
  });

  it("calendar_events dengan entitas sama atau identik hanya tampil sekali", () => {
    const out = run(rows({ calendar: [
      cal("a", "Ujian CPA", ["ujian", "u1"]), cal("b", "Ujian CPA (sinkron ulang)", ["ujian", "u1"]),
      cal("c", "Rapat Tim"), cal("d", "  rapat tim "), cal("e", "Rapat Lain"),
    ] }));
    expect(out.today.map((i) => i.id).sort()).toEqual(["calendar_event:a", "calendar_event:c", "calendar_event:e"]);
  });

  it("libur nasional pada tanggal cuti bersama disembunyikan; id duplikat dibuang", () => {
    const out = run(rows({
      cutiBersama: [{ id: 7, tanggal: "2026-12-24", keterangan: "Natal" }],
      holidays: [{ id: "h1", date: "2026-12-24", name: "Hari Natal" }, { id: "h2", date: "2026-12-25", name: "Natal" }, { id: "h2", date: "2026-12-25", name: "Natal" }],
    }));
    expect(out.upcoming.map((i) => i.id)).toEqual(["cuti_bersama:7", "national_holiday:h2"]);
  });

  it("dedupeAgendaItems menjaga item non-kalender dengan judul sama dari sumber berbeda", () => {
    const mk = (source: DashboardAgendaItem["source"], id: string): DashboardAgendaItem => ({ id: `${source}:${id}`, source, title: "Sama", startDate: TODAY, endDate: TODAY, startTime: null, endTime: null, allDay: true, href: null });
    expect(dedupeAgendaItems([mk("project", "1"), mk("lembur", "1"), mk("project", "1")])).toHaveLength(2);
  });

  it("project dari calendar_events (entitas project/milestone) tidak diteruskan agar tidak melewati keanggotaan", () => {
    const out = run(rows({ calendar: [cal("p", "Project X", ["project", "p1"]), cal("m", "Milestone X", ["project_milestone", "m1"])] }));
    expect(out.today).toEqual([]);
  });
});

describe("CP-04B — scope RBAC server-side independen per modul", () => {
  it("tanpa calendar:view tidak ada scope (sekalipun punya capability modul lain)", () => {
    const s = scopesFor(["cuti:approve", "lembur:approve", "projects:view", "jadwal_pelatihan:view"]);
    expect(Object.values(s).every((v) => v === false)).toBe(true);
  });

  it("saldo_cuti:view_all dan absensi:report_all tidak membuka cuti/lembur/penugasan", () => {
    const s = scopesFor(["calendar:view", "saldo_cuti:view_all", "absensi:report_all", "absensi:view"]);
    expect(s).toMatchObject({ cutiOwn: false, cutiAll: false, lemburOwn: false, lemburAll: false, penugasanOwn: false, penugasanAll: false, projectMember: false, classSessions: false, coursePauses: false });
  });

  it("matriks capability → scope", () => {
    expect(scopesFor(["calendar:view", "cuti:view"])).toMatchObject({ cutiOwn: true, cutiAll: false, lemburOwn: false });
    expect(scopesFor(["calendar:view", "cuti:approve"])).toMatchObject({ cutiAll: true, penugasanAll: true, lemburAll: false, lemburOwn: false });
    expect(scopesFor(["calendar:view", "lembur:approve"])).toMatchObject({ lemburAll: true, penugasanAll: true, cutiAll: false });
    expect(scopesFor(["calendar:view", "lembur:create"])).toMatchObject({ lemburOwn: true, penugasanOwn: true, penugasanAll: false });
    expect(scopesFor(["calendar:view", "jadwal_ujian:view"])).toMatchObject({ coursePauses: true, classSessions: false });
    expect(scopesFor(["calendar:view", "projects:view"])).toMatchObject({ projectMember: true });
    expect(scopesFor([], true)).toMatchObject({ entry: true, cutiAll: true, lemburAll: true, projectMember: true });
  });

  it("jumlah statement mengikuti scope; tanpa entry tidak ada query", async () => {
    const win = buildAgendaWindow(TODAY, true);
    await fetchAgendaRows({ userId: "me", scopes: scopesFor(["cuti:approve"]), window: win });
    expect(h.statements).toHaveLength(0);
    await fetchAgendaRows({ userId: "me", scopes: scopesFor(["calendar:view"]), window: win });
    expect(h.statements.map((s) => s.table).sort()).toEqual(["calendar_events", "cuti_bersama", "national_holidays"]);
    h.statements.length = 0;
    await fetchAgendaRows({ userId: "me", scopes: scopesFor([], true), window: win });
    expect(h.statements).toHaveLength(11);
  });

  it("cuti/lembur/penugasan non-approver dibatasi pada user sendiri (dan PIC) di SQL; approver tidak", async () => {
    const win = buildAgendaWindow(TODAY, true);
    await fetchAgendaRows({ userId: "me", scopes: scopesFor(["calendar:view", "cuti:view", "lembur:view"]), window: win });
    const own = Object.fromEntries(h.statements.map((s) => [s.table, s]));
    expect(own.pengajuan_cuti!.sql).toContain('"pengajuan_cuti"."user_id" =');
    expect(own.pengajuan_cuti!.params).toContain("me");
    expect(own.pengajuan_lembur!.sql).toContain('"pengajuan_lembur"."user_id" =');
    expect(own.pengajuan_penugasan!.sql).toContain('"pengajuan_penugasan"."pic_user_id" =');
    h.statements.length = 0;
    await fetchAgendaRows({ userId: "me", scopes: scopesFor(["calendar:view", "cuti:approve", "lembur:approve"]), window: win });
    const all = Object.fromEntries(h.statements.map((s) => [s.table, s]));
    expect(all.pengajuan_cuti!.sql).not.toContain('"pengajuan_cuti"."user_id" =');
    expect(all.pengajuan_lembur!.sql).not.toContain('"pengajuan_lembur"."user_id" =');
    expect(all.pengajuan_penugasan!.sql).not.toContain('"pengajuan_penugasan"."user_id" =');
  });

  it("project & milestone hanya lewat project_members milik user, bukan template", async () => {
    await fetchAgendaRows({ userId: "me", scopes: scopesFor(["calendar:view", "projects:view"]), window: buildAgendaWindow(TODAY, true) });
    for (const table of ["projects", "project_milestones"]) {
      const s = h.statements.find((x) => x.table === table)!;
      expect(s.joins).toContain("project_members");
      expect(s.sql).toContain('"project_members"."user_id" =');
      expect(s.params).toContain("me");
      expect(s.sql).toContain('"projects"."is_template" =');
    }
  });

  it("lapis kedua: baris di luar scope dibuang walau query mengembalikannya", () => {
    const data = rows({
      cuti: [{ id: "x", userId: "other", namaLengkap: "Budi", jenisCuti: "sakit", tanggalMulai: TODAY, tanggalSelesai: TODAY }],
      lembur: [{ id: "y", userId: "other", namaLengkap: "Budi", tanggal: TODAY, jamMulai: "18:00", jamSelesai: "20:00" }],
      penugasan: [
        { id: "z", userId: "other", picUserId: "someone", namaLengkap: "Budi", judulKegiatan: "Ujian", tanggal: TODAY, jamMulai: "08:00", jamSelesai: "10:00" },
        { id: "z2", userId: "other", picUserId: "me", namaLengkap: "Budi", judulKegiatan: "Kelas", tanggal: TODAY, jamMulai: "10:00", jamSelesai: "12:00" },
      ],
    });
    const limited = run(data, { scopes: scopesFor(["calendar:view", "cuti:view", "lembur:view"]) });
    expect(limited.today.map((i) => i.id)).toEqual(["penugasan:z2"]);
    const hr = run(data, { scopes: scopesFor(["calendar:view", "cuti:approve", "lembur:approve"]) });
    expect(hr.todayCount).toBe(4);
  });

  it("payload tidak memuat teks sensitif (alasan, lokasi, keterangan) dan cuti sendiri tidak membawa nama orang lain", () => {
    const out = run(rows({
      cuti: [{ id: "x", userId: "me", namaLengkap: "Saya", jenisCuti: "sakit", tanggalMulai: TODAY, tanggalSelesai: TODAY }],
      lembur: [{ id: "y", userId: "me", namaLengkap: "Saya", tanggal: TODAY, jamMulai: "18:00", jamSelesai: "20:00" }],
    }), { scopes: scopesFor(["calendar:view", "cuti:view", "lembur:view"]) });
    expect(Object.keys(out.today[0]!).sort()).toEqual(["allDay", "endDate", "endTime", "href", "id", "source", "startDate", "startTime", "title"]);
    expect(out.today.map((i) => i.title).sort()).toEqual(["Cuti Sakit", "Lembur Anda"]);
  });

  it("proyeksi kolom minimal: tidak membaca description/alasan/lokasi/keterangan sensitif", async () => {
    const fieldsSeen: string[] = [];
    const { db } = await import("@/server/db");
    const original = db.select;
    (db as { select: unknown }).select = (fields: Record<string, unknown>) => { fieldsSeen.push(...Object.keys(fields)); return (original as (f: unknown) => unknown)(fields); };
    try {
      await fetchAgendaRows({ userId: "me", scopes: scopesFor([], true), window: buildAgendaWindow(TODAY, true) });
    } finally { (db as { select: unknown }).select = original; }
    for (const banned of ["description", "alasan", "lokasi", "keterangan2", "rejectedReason", "lampiranUrl", "koreksiCatatan", "picCatatan", "hrdCatatan", "riwayat"]) {
      expect(fieldsSeen).not.toContain(banned);
    }
  });

  it("setiap statement dibatasi limit per sumber (cap + 1 untuk mendeteksi pemotongan)", async () => {
    expect(AGENDA_ROWS_PER_SOURCE).toBe(40);
    await fetchAgendaRows({ userId: "me", scopes: scopesFor([], true), window: buildAgendaWindow(TODAY, true) });
    expect(h.statements.map((s) => s.limit)).toEqual(Array(11).fill(AGENDA_ROWS_PER_SOURCE + 1));
  });
});

describe("CP04B-REV-02 — Event Mendatang = besok s/d hari ke-7", () => {
  const cb = (id: number, tanggal: string) => ({ id, tanggal, keterangan: `CB ${id}` });
  const tomorrow = "2026-12-19";

  it("agenda hari ini tidak menghabiskan slot; item besok..H+7 tampil", () => {
    const todayRows = Array.from({ length: 15 }, (_, i) => cb(i + 1, TODAY));
    // Sepuluh slot upcoming harus terisi item besok.. meski ada 15 item hari ini.
    const later = [cb(101, tomorrow), cb(102, "2026-12-22"), cb(103, "2026-12-25")];
    const out = run(rows({ cutiBersama: [...todayRows, ...later] }));
    expect(out.upcoming.map((i) => i.id)).toEqual(["cuti_bersama:101", "cuti_bersama:102", "cuti_bersama:103"]);
    expect(out.todayCount).toBe(15);
  });

  it("item multi-hari yang mulai hari ini/sebelumnya dan masih beririsan dengan besok ikut; yang berakhir hari ini tidak", () => {
    const out = run(rows({
      cuti: [
        { id: "ongoing", userId: "me", namaLengkap: "S", jenisCuti: "tahunan", tanggalMulai: "2026-12-16", tanggalSelesai: "2026-12-19" },
        { id: "today-start", userId: "me", namaLengkap: "S", jenisCuti: "tahunan", tanggalMulai: TODAY, tanggalSelesai: "2026-12-21" },
        { id: "ends-today", userId: "me", namaLengkap: "S", jenisCuti: "tahunan", tanggalMulai: "2026-12-16", tanggalSelesai: TODAY },
        { id: "last-day", userId: "me", namaLengkap: "S", jenisCuti: "tahunan", tanggalMulai: "2026-12-25", tanggalSelesai: "2026-12-30" },
        { id: "after", userId: "me", namaLengkap: "S", jenisCuti: "tahunan", tanggalMulai: "2026-12-26", tanggalSelesai: "2026-12-27" },
      ],
    }));
    expect(out.upcoming.map((i) => i.id)).toEqual(["cuti:ongoing", "cuti:today-start", "cuti:last-day"]);
    expect(out.today.map((i) => i.id)).toEqual(expect.arrayContaining(["cuti:ends-today"]));
  });

  it("batas rentang WIB: 00:00 WIB besok masuk, 23:59:59 WIB H+7 masuk, 00:00 WIB H+8 tidak", () => {
    const base = { entitasType: null, entitasId: null, eventType: "other", allDay: false, endDate: null };
    const out = run(rows({ calendar: [
      { ...base, id: "a", title: "A", startDate: new Date("2026-12-18T17:00:00Z") },
      { ...base, id: "b", title: "B", startDate: new Date("2026-12-25T16:59:59Z") },
      { ...base, id: "c", title: "C", startDate: new Date("2026-12-25T17:00:00Z") },
      { ...base, id: "d", title: "D", startDate: new Date("2026-12-18T16:59:59Z") },
    ] }));
    expect(out.upcoming.map((i) => i.id)).toEqual(["calendar_event:a", "calendar_event:b"]);
  });

  it("jendela hari ini saja tidak menghasilkan upcoming", () => {
    expect(run(rows({ cutiBersama: [cb(1, tomorrow)] }), { upcoming: false }).upcoming).toEqual([]);
  });
});

describe("CP04B-REV-03 — akurasi hitungan hari ini di atas batas baris", () => {
  const read = (caps: Capability[], su = false) =>
    readDashboardAgenda({ userId: "me", todayIso: TODAY, access: access(caps, su), selection: { today: true, upcoming: true } });
  const calRow = (i: number, day: string) => ({
    id: `e${i}`, title: `Event ${i}`, eventType: "other", entitasType: null, entitasId: null,
    startDate: new Date(`${day}T03:00:00Z`), endDate: null, allDay: false,
  });

  it("lebih dari 40 baris hari ini dalam satu sumber: hitungan dibatasi dan ditandai tidak pasti", async () => {
    h.rows.calendar_events = Array.from({ length: 60 }, (_, i) => calRow(i, "2026-12-18"));
    const out = await read(["calendar:view"]);
    expect(h.statements.find((s) => s.table === "calendar_events")!.limit).toBe(AGENDA_ROWS_PER_SOURCE + 1);
    expect(out.todayCount).toBe(AGENDA_ROWS_PER_SOURCE);
    expect(out.todayCountExact).toBe(false);
    expect(out.today).toHaveLength(8); // payload tetap kecil
  });

  it("lebih dari 40 baris hanya karena hari-hari berikutnya: hitungan hari ini tetap pasti", async () => {
    h.rows.calendar_events = [
      ...Array.from({ length: 5 }, (_, i) => calRow(i, "2026-12-18")),
      ...Array.from({ length: 50 }, (_, i) => calRow(100 + i, "2026-12-20")),
    ];
    const out = await read(["calendar:view"]);
    expect(out.todayCount).toBe(5);
    expect(out.todayCountExact).toBe(true);
  });

  it("tepat 40 baris tidak dianggap terpotong; 41 baris hari ini dianggap terpotong", async () => {
    h.rows.calendar_events = Array.from({ length: 40 }, (_, i) => calRow(i, "2026-12-18"));
    expect((await read(["calendar:view"])).todayCountExact).toBe(true);
    h.cache.clear(); h.tagIndex.clear();
    h.rows.calendar_events = Array.from({ length: 41 }, (_, i) => calRow(i, "2026-12-18"));
    const out = await read(["calendar:view"]);
    expect(out.todayCountExact).toBe(false);
    expect(out.todayCount).toBe(40);
  });

  it("sumber lain (cuti approver, 45 baris multi-hari yang sedang berjalan) juga menandai tidak pasti", async () => {
    h.rows.pengajuan_cuti = Array.from({ length: 45 }, (_, i) => ({
      id: `c${i}`, userId: `u${i}`, namaLengkap: `Pegawai ${i}`, jenisCuti: "tahunan", tanggalMulai: "2026-12-15", tanggalSelesai: "2026-12-19",
    }));
    const out = await read(["calendar:view", "cuti:approve"]);
    expect(out.todayCountExact).toBe(false);
    expect(out.todayCount).toBe(AGENDA_ROWS_PER_SOURCE);
    expect(out.today.length).toBeLessThanOrEqual(8);
  });

  it("tanpa pemotongan, hitungan pasti", async () => {
    h.rows.calendar_events = Array.from({ length: 3 }, (_, i) => calRow(i, "2026-12-18"));
    const out = await read(["calendar:view"]);
    expect(out).toMatchObject({ todayCount: 3, todayCountExact: true });
  });
});

describe("CP-04B — cache scoped, grant/revoke, dan keanggotaan project", () => {
  const sel = { today: true, upcoming: true };
  const read = (userId: string, caps: Capability[]) =>
    readDashboardAgenda({ userId, todayIso: TODAY, access: access(caps), selection: sel });

  it("signature scope berbeda ketika capability berubah", () => {
    expect(buildAgendaScopeSignature(scopesFor(["calendar:view", "cuti:approve"]))).not.toBe(buildAgendaScopeSignature(scopesFor(["calendar:view"])));
    expect(buildAgendaScopeSignature(scopesFor(["calendar:view"]))).toBe(buildAgendaScopeSignature(scopesFor(["calendar:view", "saldo_cuti:view_all"])));
  });

  it("revoke cuti:approve tidak menyajikan cache lama; grant ulang membaca ulang; hit cache = 0 query", async () => {
    h.rows.pengajuan_cuti = [{ id: "c1", userId: "other", namaLengkap: "Budi", jenisCuti: "sakit", tanggalMulai: TODAY, tanggalSelesai: TODAY }];
    const granted = await read("hr", ["calendar:view", "cuti:approve"]);
    expect(granted.today.map((i) => i.title)).toContain("Cuti: Budi");
    const queriesAfterGrant = h.statements.length;

    const again = await read("hr", ["calendar:view", "cuti:approve"]);
    expect(again).toEqual(granted);
    expect(h.statements.length).toBe(queriesAfterGrant); // cache hit

    const revoked = await read("hr", ["calendar:view"]);
    expect(h.statements.length).toBeGreaterThan(queriesAfterGrant); // key baru, bukan entri lama
    expect(JSON.stringify(revoked)).not.toContain("Budi");

    const revokedEntry = await read("hr", ["calendar:view", "cuti:view"]);
    expect(JSON.stringify(revokedEntry)).not.toContain("Budi");

    const entryRevoked = await read("hr", ["cuti:approve"]);
    expect(entryRevoked).toEqual({ today: [], upcoming: [], todayCount: 0, todayCountExact: true });
  });

  it("isolasi antar user: user kedua tidak membaca entri cache user pertama", async () => {
    h.rows.pengajuan_cuti = [{ id: "c1", userId: "u1", namaLengkap: "Satu", jenisCuti: "sakit", tanggalMulai: TODAY, tanggalSelesai: TODAY }];
    const caps: Capability[] = ["calendar:view", "cuti:view"];
    const first = await read("u1", caps);
    expect(first.today.map((i) => i.title)).toEqual(["Cuti Sakit"]);
    const n = h.statements.length;
    const second = await read("u2", caps);
    expect(h.statements.length).toBeGreaterThan(n); // entri sendiri
    expect(second.today).toEqual([]); // lapis kedua membuang baris user lain
  });

  it("widget tersembunyi: selection kosong atau tanpa entry = 0 query dan 0 entri cache", async () => {
    await readDashboardAgenda({ userId: "me", todayIso: TODAY, access: access(["calendar:view"]), selection: { today: false, upcoming: false } });
    await read("me", []);
    expect(h.statements).toHaveLength(0);
    expect(h.cacheRuns.n).toBe(0);
  });

  it("today-only memakai jendela 1 hari dan kunci cache terpisah dari upcoming", async () => {
    await readDashboardAgenda({ userId: "me", todayIso: TODAY, access: access(["calendar:view"]), selection: { today: true, upcoming: false } });
    const cal = h.statements.find((s) => s.table === "calendar_events")!;
    expect(cal.params).toContainEqual(new Date("2026-12-18T17:00:00.000Z")); // eksklusif 00:00 WIB tgl 19
    expect(h.cacheRuns.n).toBe(1);
    await read("me", ["calendar:view"]);
    expect(h.cacheRuns.n).toBe(2);
  });

  it("penghapusan membership project: updateTag(projects) membersihkan cache sehingga project tidak lagi terbaca", async () => {
    const caps: Capability[] = ["calendar:view", "projects:view"];
    h.rows.projects = [{ id: "p1", title: "Rahasia Tim", startDate: TODAY, endDate: TODAY, waktuMulai: null, waktuSelesai: null }];
    const member = await read("me", caps);
    expect(member.today.map((i) => i.title)).toEqual(["Project: Rahasia Tim"]);

    h.rows.projects = []; // membership dihapus: query berbasis project_members tidak lagi mengembalikan baris
    const stale = await read("me", caps);
    expect(stale.today).toHaveLength(1); // tanpa invalidasi, TTL masih menyimpan (bukti invalidasi diperlukan)

    updateTag(DASHBOARD_TAGS.projects);
    const afterRemoval = await read("me", caps);
    expect(JSON.stringify(afterRemoval)).not.toContain("Rahasia Tim");
  });

  it("updateTag(agenda) membersihkan cache sumber lain (cuti, lembur, kelas)", async () => {
    const caps: Capability[] = ["calendar:view", "cuti:view"];
    h.rows.pengajuan_cuti = [{ id: "c1", userId: "me", namaLengkap: "Saya", jenisCuti: "tahunan", tanggalMulai: TODAY, tanggalSelesai: TODAY }];
    expect((await read("me", caps)).todayCount).toBe(1);
    h.rows.pengajuan_cuti = [];
    updateTag(DASHBOARD_TAGS.agenda);
    expect((await read("me", caps)).todayCount).toBe(0);
  });
});

describe("CP-04B — benchmark jumlah query agenda (dipisah dari project-centric)", () => {
  const scenarios: [string, Capability[], boolean, { today: boolean; upcoming: boolean }, number][] = [
    ["Super Admin, semua widget agenda", [], true, { today: true, upcoming: true }, 11],
    ["Staf calendar+cuti+lembur+projects", ["calendar:view", "cuti:view", "lembur:view", "projects:view"], false, { today: true, upcoming: true }, 8],
    ["Hanya calendar:view", ["calendar:view"], false, { today: true, upcoming: true }, 3],
    ["Tanpa calendar:view", ["projects:view", "cuti:approve"], false, { today: true, upcoming: true }, 0],
    ["Widget agenda tersembunyi", [], true, { today: false, upcoming: false }, 0],
  ];
  it.each(scenarios)("%s", async (_name, caps, su, selection, expected) => {
    await readDashboardAgenda({ userId: "bench", todayIso: TODAY, access: access(caps, su), selection });
    expect(h.statements).toHaveLength(expected);
    console.info(`[bench-agenda] ${_name}: ${h.statements.length} statement`);
  });
});

describe("CP04B-REV-02 (residual) — kuota hari ini tidak menghabiskan agenda besok dari sumber yang sama", () => {
  const TOMORROW_TS = "2026-12-18T17:00:00.000Z";
  const calRow = (id: string, iso: string) => ({
    id, title: id, eventType: "other", entitasType: null, entitasId: null,
    startDate: new Date(iso), endDate: null as Date | null, allDay: false,
  });
  /** Meniru DB: query "future" (parameter 00:00 WIB besok) hanya mengembalikan baris yang beririsan dengan besok. */
  const dbLike = (all: ReturnType<typeof calRow>[]) => (stmt: { params: unknown[]; sql: string }) => {
    const future = stmt.params.some((p) => p instanceof Date && p.toISOString() === TOMORROW_TS);
    return all.filter((r) => !future || (r.endDate ?? r.startDate).toISOString() >= TOMORROW_TS).sort((a, b) => (future && stmt.sql.includes("CASE WHEN") ? Number(a.startDate.toISOString() < TOMORROW_TS) - Number(b.startDate.toISOString() < TOMORROW_TS) : 0) || +a.startDate - +b.startDate);
  };
  const read = (caps: Capability[], selection = { today: true, upcoming: true }, su = false) =>
    readDashboardAgenda({ userId: "me", todayIso: TODAY, access: access(caps, su), selection });
  const tables = () => h.statements.map((s) => s.table);

  it("reproduksi: 45 calendar events hari ini + 1 besok -> besok tetap muncul di upcoming", async () => {
    const todayEvents = Array.from({ length: 45 }, (_, i) => calRow(`t${i}`, `2026-12-18T0${i % 9}:00:00Z`));
    h.rows.calendar_events = dbLike([...todayEvents, calRow("besok", "2026-12-19T03:00:00Z")]);
    const out = await read(["calendar:view"]);
    expect(out.upcoming.map((i) => i.id)).toEqual(["calendar_event:besok"]);
    expect(out.todayCountExact).toBe(false);
    expect(out.todayCount).toBe(AGENDA_ROWS_PER_SOURCE);
    expect(out.today.length).toBeLessThanOrEqual(8);
  });

  it("agenda multi-hari yang terpotong tetap muncul, tanpa duplikasi", async () => {
    const ongoing = (id: string, start: string) => ({
      ...calRow(id, start), endDate: new Date("2026-12-19T05:00:00Z"),
    });
    h.rows.calendar_events = dbLike([
      ongoing("awal", "2026-12-18T00:00:00Z"),
      ...Array.from({ length: 45 }, (_, i) => calRow(`t${i}`, "2026-12-18T01:00:00Z")),
      ongoing("terpotong", "2026-12-18T10:00:00Z"),
    ]);
    const out = await read(["calendar:view"]);
    expect(out.upcoming.map((i) => i.id)).toEqual(["calendar_event:awal", "calendar_event:terpotong"]);
    expect(out.todayCount).toBe(41);
    expect(out.todayCountExact).toBe(false);
  });

  it("QA-F01: 45 agenda berkepanjangan tidak menutupi awal baru besok dan H+2", async () => {
    h.rows.calendar_events = dbLike([
      ...Array.from({ length: 45 }, (_, i) => ({
        ...calRow(`multi-${i}`, "2026-12-16T00:00:00Z"),
        endDate: new Date("2026-12-21T05:00:00Z"),
      })),
      calRow("besok", "2026-12-19T03:00:00Z"),
      calRow("h2", "2026-12-20T03:00:00Z"),
    ]);
    const out = await read(["calendar:view"]);
    expect(out.upcoming.map((i) => i.id)).toEqual(expect.arrayContaining(["calendar_event:besok", "calendar_event:h2"]));
    expect(out.upcoming).toHaveLength(10);
    expect(out.upcoming.some((i) => i.id.startsWith("calendar_event:multi-"))).toBe(true);
    expect(out.todayCountExact).toBe(false);
    const follow = h.statements.filter((s) => s.table === "calendar_events")[1]!;
    expect(follow.sql).toContain("CASE WHEN");
    expect(follow.limit).toBe(AGENDA_ROWS_PER_SOURCE);
  });

  it("dampak statement: +1 hanya untuk sumber yang penuh; query lanjutan LIMIT 40, mulai besok, predikat RBAC/entitas tetap", async () => {
    h.rows.calendar_events = dbLike(Array.from({ length: 45 }, (_, i) => calRow(`t${i}`, `2026-12-18T0${i % 9}:00:00Z`)).concat(calRow("besok", "2026-12-19T03:00:00Z")));
    await read(["calendar:view"]);
    expect(tables().sort()).toEqual(["calendar_events", "calendar_events", "cuti_bersama", "national_holidays"]); // 3 normal + 1 lanjutan
    const [main, follow] = h.statements.filter((s) => s.table === "calendar_events");
    expect(main!.limit).toBe(AGENDA_ROWS_PER_SOURCE + 1);
    expect(follow!.limit).toBe(AGENDA_ROWS_PER_SOURCE);
    expect(follow!.params).toContainEqual(new Date(TOMORROW_TS));
    expect(follow!.sql).toContain("IS DISTINCT FROM 'project'");
    expect(follow!.sql).toContain("IS DISTINCT FROM 'project_milestone'");
    expect(follow!.sql).toContain('"calendar_events"."is_public" =');
    expect(follow!.params).toContain("me");
  });

  it("tanpa pemotongan atau tanpa widget mendatang tidak ada query lanjutan", async () => {
    h.rows.calendar_events = dbLike([calRow("a", "2026-12-18T03:00:00Z"), calRow("b", "2026-12-19T03:00:00Z")]);
    await read(["calendar:view"]);
    expect(tables().filter((t) => t === "calendar_events")).toHaveLength(1);

    h.statements.length = 0; h.cache.clear(); h.tagIndex.clear();
    h.rows.calendar_events = dbLike(Array.from({ length: 45 }, (_, i) => calRow(`t${i}`, "2026-12-18T03:00:00Z")));
    await read(["calendar:view"], { today: true, upcoming: false });
    expect(tables().filter((t) => t === "calendar_events")).toHaveLength(1); // today-only: hitungan "N+" saja

    h.statements.length = 0; h.cache.clear(); h.tagIndex.clear();
    // Penuh, tetapi baris ke-40 sudah mulai besok: hari ini lengkap, tidak perlu lanjutan.
    h.rows.calendar_events = dbLike([
      ...Array.from({ length: 5 }, (_, i) => calRow(`t${i}`, "2026-12-18T03:00:00Z")),
      ...Array.from({ length: 50 }, (_, i) => calRow(`f${i}`, "2026-12-20T03:00:00Z")),
    ]);
    const out = await read(["calendar:view"]);
    expect(tables().filter((t) => t === "calendar_events")).toHaveLength(1);
    expect(out).toMatchObject({ todayCount: 5, todayCountExact: true });
  });

  it("query lanjutan mempertahankan scope: cuti non-approver tetap dibatasi user sendiri; sumber lain tidak ikut", async () => {
    const own = (id: string, mulai: string, selesai: string) => ({ id, userId: "me", namaLengkap: "Saya", jenisCuti: "tahunan", tanggalMulai: mulai, tanggalSelesai: selesai });
    const all = [
      ...Array.from({ length: 45 }, (_, i) => own(`c${i}`, "2026-12-15", "2026-12-18")),
      own("cuti-besok", "2026-12-19", "2026-12-19"),
    ];
    h.rows.pengajuan_cuti = (stmt) => {
      const future = stmt.params.includes("2026-12-19");
      return all.filter((r) => !future || r.tanggalSelesai >= "2026-12-19");
    };
    const out = await read(["calendar:view", "cuti:view"]);
    expect(out.upcoming.map((i) => i.id)).toEqual(["cuti:cuti-besok"]);
    const cutiStmts = h.statements.filter((s) => s.table === "pengajuan_cuti");
    expect(cutiStmts).toHaveLength(2);
    for (const stmt of cutiStmts) {
      expect(stmt.sql).toContain('"pengajuan_cuti"."user_id" =');
      expect(stmt.params).toContain("me");
      expect(stmt.params).toContain("disetujui");
    }
    expect(tables().filter((t) => t === "calendar_events")).toHaveLength(1);
  });

  it("cache: hasil dengan query lanjutan ikut tersimpan (pembacaan kedua = 0 query)", async () => {
    h.rows.calendar_events = dbLike(Array.from({ length: 45 }, (_, i) => calRow(`t${i}`, "2026-12-18T03:00:00Z")).concat(calRow("besok", "2026-12-19T03:00:00Z")));
    await read(["calendar:view"]);
    const n = h.statements.length;
    const again = await read(["calendar:view"]);
    expect(h.statements.length).toBe(n);
    expect(again.upcoming.map((i) => i.id)).toEqual(["calendar_event:besok"]);
  });

  it("batas terburuk: semua sumber penuh -> maksimal 22 statement", async () => {
    const many = <T,>(make: (i: number) => T) => Array.from({ length: 60 }, (_, i) => make(i));
    const dated = (extra: Record<string, unknown>) => (stmt: { params: unknown[] }) =>
      many((i) => ({ id: `r${i}`, ...extra, __future: stmt.params.includes("2026-12-19") }));
    h.rows.calendar_events = dbLike(many((i) => calRow(`c${i}`, "2026-12-18T03:00:00Z")));
    for (const [table, shape] of Object.entries({
      class_sessions: { namaKelas: "K", sessionNumber: 1, isExamDay: false, scheduledDate: TODAY, timeSlotStart: "08:00", timeSlotEnd: "09:00" },
      makeup_sessions: { namaKelas: "K", isExamDay: false, scheduledDate: TODAY, timeSlotStart: "08:00", timeSlotEnd: "09:00" },
      course_pauses: { kelasId: null, name: null, startDate: TODAY, endDate: TODAY },
      pengajuan_penugasan: { userId: "me", picUserId: null, namaLengkap: "S", judulKegiatan: "J", tanggal: TODAY, jamMulai: "08:00", jamSelesai: "09:00" },
      pengajuan_lembur: { userId: "me", namaLengkap: "S", tanggal: TODAY, jamMulai: "18:00", jamSelesai: "19:00" },
      pengajuan_cuti: { userId: "me", namaLengkap: "S", jenisCuti: "tahunan", tanggalMulai: TODAY, tanggalSelesai: TODAY },
      cuti_bersama: { tanggal: TODAY, keterangan: "CB" },
      national_holidays: { date: TODAY, name: "H" },
      projects: { title: "P", startDate: TODAY, endDate: TODAY, waktuMulai: null, waktuSelesai: null },
      project_milestones: { projectId: "p", title: "M", targetDate: TODAY },
    })) h.rows[table] = dated(shape);
    await read([], { today: true, upcoming: true }, true);
    expect(h.statements.length).toBe(22);
  });
});
