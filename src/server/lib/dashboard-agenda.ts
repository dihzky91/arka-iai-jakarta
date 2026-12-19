import "server-only";

import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import type { Capability } from "@/lib/rbac/capabilities";
import { addDaysToIsoDate, parseIsoDateTimeInJakarta } from "@/lib/utils";
import { db } from "@/server/db";
import {
  calendarEvents,
  classSessions,
  coursePauses,
  cutiBersama,
  kelasPelatihan,
  makeupSessions,
  nationalHolidays,
  pengajuanCuti,
  pengajuanLembur,
  pengajuanPenugasan,
  projectMembers,
  projectMilestones,
  projects,
  users,
} from "@/server/db/schema";

/**
 * Reader agenda operasional Dashboard (PO-03 / DSH-10).
 *
 * - Rentang berbasis Asia/Jakarta: `today` s/d `today + 7` (8 hari), atau 1 hari bila
 *   hanya "Agenda Hari Ini" yang tampil.
 * - Overlap multi-hari: item yang mulai sebelum rentang tetapi masih berlangsung ikut terbaca.
 * - Satu statement SQL per sumber (maks. 11), proyeksi kolom minimal, tanpa N+1,
 *   tanpa `getCalendarMonthFeed`.
 * - Scope tiap modul diputuskan SERVER-SIDE dan independen (lihat `resolveAgendaScopes`).
 *   Sumber yang scope-nya tidak dimiliki tidak pernah di-query.
 * - Teks sensitif (alasan cuti/lembur, keterangan penugasan, lokasi) tidak pernah dibaca.
 */

export const AGENDA_SOURCES = [
  "calendar_event",
  "class_session",
  "makeup_session",
  "course_pause",
  "penugasan",
  "lembur",
  "cuti",
  "cuti_bersama",
  "national_holiday",
  "project",
  "project_milestone",
] as const;
export type DashboardAgendaSource = (typeof AGENDA_SOURCES)[number];

export const AGENDA_WINDOW_DAYS = 8;
/** Batas baris per sumber agar payload & transfer tetap terbatas. */
export const AGENDA_ROWS_PER_SOURCE = 40;
export const AGENDA_TODAY_LIMIT = 8;
export const AGENDA_UPCOMING_LIMIT = 10;
export const AGENDA_CACHE_VERSION = "agenda-cp07-v5";

export interface DashboardAgendaItem {
  /** Stabil, unik per sumber: `${source}:${rowId}`. */
  id: string;
  source: DashboardAgendaSource;
  title: string;
  /** YYYY-MM-DD Asia/Jakarta. */
  startDate: string;
  /** YYYY-MM-DD Asia/Jakarta, inklusif. */
  endDate: string;
  /** HH:mm Asia/Jakarta; null bila sepanjang hari. */
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  href: string | null;
}

export interface DashboardAgenda {
  /** Item yang beririsan dengan hari ini (termasuk multi-hari yang sedang berlangsung). */
  today: DashboardAgendaItem[];
  /** Item yang beririsan dengan besok s/d hari ke-7 (termasuk multi-hari yang masih berjalan); tanpa item yang hanya hari ini. */
  upcoming: DashboardAgendaItem[];
  /** Jumlah item hari ini sebelum dipotong `AGENDA_TODAY_LIMIT`. Batas bawah bila `todayCountExact` false. */
  todayCount: number;
  /** false bila ada sumber yang melewati batas baris sehingga hitungan hari ini mungkin kurang (tampilkan sebagai "N+"). */
  todayCountExact: boolean;
}

export const EMPTY_DASHBOARD_AGENDA: DashboardAgenda = { today: [], upcoming: [], todayCount: 0, todayCountExact: true };

export interface AgendaScopes {
  /** Gerbang masuk: capability widget agenda (`calendar:view`) atau Super Admin. */
  entry: boolean;
  calendarEvents: boolean;
  classSessions: boolean;
  coursePauses: boolean;
  /** Cuti milik sendiri. */
  cutiOwn: boolean;
  /** Seluruh cuti disetujui (approver cuti). */
  cutiAll: boolean;
  lemburOwn: boolean;
  lemburAll: boolean;
  /** Penugasan milik sendiri atau sebagai PIC. */
  penugasanOwn: boolean;
  penugasanAll: boolean;
  holidays: boolean;
  /** Project & milestone khusus project yang user menjadi anggotanya. */
  projectMember: boolean;
}

export interface AgendaAccessInput {
  isSuperAdmin: boolean;
  capabilities: readonly Capability[];
}

/**
 * Setiap modul dinilai sendiri. `saldo_cuti:view_all`, `absensi:report_all`, dan
 * capability modul lain tidak pernah membuka modul agenda yang tidak terkait.
 */
export function resolveAgendaScopes(access: AgendaAccessInput): AgendaScopes {
  const su = access.isSuperAdmin;
  const has = (cap: Capability) => su || access.capabilities.includes(cap);
  const entry = has("calendar:view");
  const none: AgendaScopes = {
    entry: false, calendarEvents: false, classSessions: false, coursePauses: false,
    cutiOwn: false, cutiAll: false, lemburOwn: false, lemburAll: false,
    penugasanOwn: false, penugasanAll: false, holidays: false, projectMember: false,
  };
  if (!entry) return none;
  const cutiAll = has("cuti:approve");
  const lemburAll = has("lembur:approve");
  const penugasanAll = lemburAll || cutiAll;
  return {
    entry,
    calendarEvents: true,
    classSessions: has("jadwal_pelatihan:view"),
    coursePauses: has("jadwal_pelatihan:view") || has("jadwal_ujian:view") || has("course_logbook:view"),
    cutiOwn: has("cuti:view") || has("cuti:create") || cutiAll,
    cutiAll,
    lemburOwn: has("lembur:view") || has("lembur:create") || lemburAll,
    lemburAll,
    penugasanOwn: has("lembur:view") || has("lembur:create") || penugasanAll,
    penugasanAll,
    holidays: true,
    projectMember: has("projects:view"),
  };
}

/** Fingerprint scope: bagian dari argumen cache sehingga revoke/grant tidak membaca entri lama. */
export function buildAgendaScopeSignature(scopes: AgendaScopes): string {
  return (Object.keys(scopes) as (keyof AgendaScopes)[])
    .sort()
    .map((key) => `${key}:${scopes[key] ? 1 : 0}`)
    .join("|");
}

export interface AgendaWindow {
  todayIso: string;
  /** Hari terakhir inklusif. */
  endIso: string;
  startTs: Date;
  /** Eksklusif: 00:00 WIB hari setelah `endIso`. */
  endExclusiveTs: Date;
}

export function buildAgendaWindow(todayIso: string, includeUpcoming: boolean): AgendaWindow {
  const endIso = includeUpcoming ? addDaysToIsoDate(todayIso, AGENDA_WINDOW_DAYS - 1) : todayIso;
  return {
    todayIso,
    endIso,
    startTs: parseIsoDateTimeInJakarta(todayIso, "00:00"),
    endExclusiveTs: parseIsoDateTimeInJakarta(addDaysToIsoDate(endIso, 1), "00:00"),
  };
}

const jakartaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
});
const jakartaTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hour12: false,
});
const toWibDate = (d: Date) => jakartaDate.format(d);
const toWibTime = (d: Date) => jakartaTime.format(d);

const JENIS_CUTI: Record<string, string> = {
  tahunan: "Cuti Tahunan", kompensasi: "Cuti Kompensasi", sakit: "Cuti Sakit",
  melahirkan: "Cuti Melahirkan", menikah: "Cuti Menikah", kematian: "Cuti Kedukaan", lainnya: "Cuti Lainnya",
};

type ItemInput = Omit<DashboardAgendaItem, "id" | "endDate"> & { rowId: string; endDate?: string | null };
function makeItem(input: ItemInput): DashboardAgendaItem {
  const { rowId, endDate, ...rest } = input;
  const end = endDate && endDate >= rest.startDate ? endDate : rest.startDate;
  return { ...rest, id: `${rest.source}:${rowId}`, endDate: end };
}

export function overlapsDay(item: Pick<DashboardAgendaItem, "startDate" | "endDate">, dayIso: string) {
  return item.startDate <= dayIso && item.endDate >= dayIso;
}

function overlapsWindow(item: Pick<DashboardAgendaItem, "startDate" | "endDate">, window: AgendaWindow) {
  return item.startDate <= window.endIso && item.endDate >= window.todayIso;
}

/**
 * Deduplikasi:
 *  1. id sumber yang sama;
 *  2. libur nasional pada tanggal yang sama dengan cuti bersama (cuti bersama menang);
 *  3. calendar_events yang menunjuk entitas sama, atau identik (judul+tanggal+jam), mis. hasil sinkronisasi ganda.
 */
export function dedupeAgendaItems(
  items: DashboardAgendaItem[],
  calendarEntityKeys: ReadonlyMap<string, string> = new Map(),
): DashboardAgendaItem[] {
  const seenIds = new Set<string>();
  const cutiBersamaDates = new Set(items.filter((i) => i.source === "cuti_bersama").map((i) => i.startDate));
  const seenSignatures = new Set<string>();
  const out: DashboardAgendaItem[] = [];
  for (const item of items) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    if (item.source === "national_holiday" && cutiBersamaDates.has(item.startDate)) continue;
    if (item.source === "calendar_event") {
      const entity = calendarEntityKeys.get(item.id);
      const signature = entity
        ? `entity|${entity}|${item.startDate}`
        : `sig|${item.title.trim().toLowerCase()}|${item.startDate}|${item.endDate}|${item.startTime ?? ""}|${item.endTime ?? ""}`;
      if (seenSignatures.has(signature)) continue;
      seenSignatures.add(signature);
    }
    out.push(item);
  }
  return out;
}

export function sortAgendaItems(items: DashboardAgendaItem[], todayIso: string) {
  // Urut berdasarkan awal tampil (item yang sudah berjalan dianggap mulai hari ini), lalu sepanjang hari lebih dulu, lalu jam.
  const startOf = (i: DashboardAgendaItem) => (i.startDate < todayIso ? todayIso : i.startDate);
  return [...items].sort((a, b) =>
    startOf(a).localeCompare(startOf(b)) ||
    Number(b.allDay) - Number(a.allDay) ||
    (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
    a.title.localeCompare(b.title) ||
    a.id.localeCompare(b.id),
  );
}

export interface AgendaRowSet {
  calendar: { id: string; title: string; eventType: string; entitasType: string | null; entitasId: string | null; startDate: Date; endDate: Date | null; allDay: boolean }[];
  classes: { id: string; namaKelas: string; sessionNumber: number | null; isExamDay: boolean; scheduledDate: string; timeSlotStart: string; timeSlotEnd: string }[];
  makeups: { id: string; namaKelas: string; isExamDay: boolean; scheduledDate: string; timeSlotStart: string; timeSlotEnd: string }[];
  pauses: { id: string; kelasId: string | null; name: string | null; startDate: string; endDate: string }[];
  penugasan: { id: string; userId: string; picUserId: string | null; namaLengkap: string | null; judulKegiatan: string; tanggal: string; jamMulai: string; jamSelesai: string }[];
  lembur: { id: string; userId: string; namaLengkap: string | null; tanggal: string; jamMulai: string; jamSelesai: string }[];
  cuti: { id: string; userId: string; namaLengkap: string | null; jenisCuti: string; tanggalMulai: string; tanggalSelesai: string }[];
  cutiBersama: { id: number; tanggal: string; keterangan: string }[];
  holidays: { id: string; date: string; name: string }[];
  projects: { id: string; title: string; startDate: string | null; endDate: string | null; waktuMulai: string | null; waktuSelesai: string | null }[];
  milestones: { id: string; projectId: string; title: string; targetDate: string | null }[];
  /** true bila sebuah sumber penuh dan baris terakhirnya masih mulai pada/sebelum hari ini. */
  todayTruncated?: boolean;
}

export const EMPTY_ROWS: AgendaRowSet = {
  calendar: [], classes: [], makeups: [], pauses: [], penugasan: [], lembur: [], cuti: [],
  cutiBersama: [], holidays: [], projects: [], milestones: [],
};

/** Murni (tanpa I/O): memetakan baris ke item, menegakkan jendela, dedup, dan potong. */
export function assembleAgenda(rows: AgendaRowSet, ctx: { userId: string; scopes: AgendaScopes; window: AgendaWindow; includeUpcoming: boolean }): DashboardAgenda {
  const { userId, window, scopes } = ctx;
  const items: DashboardAgendaItem[] = [];
  const entityKeys = new Map<string, string>();

  for (const r of rows.calendar) {
    if (r.entitasType === "project" || r.entitasType === "project_milestone") continue; // dibatasi keanggotaan, dibaca dari sumber project
    const startDate = toWibDate(r.startDate);
    const item = makeItem({
      rowId: r.id, source: "calendar_event", title: r.title, startDate,
      endDate: r.endDate ? toWibDate(r.endDate) : startDate,
      startTime: r.allDay ? null : toWibTime(r.startDate),
      endTime: r.allDay || !r.endDate ? null : toWibTime(r.endDate),
      allDay: r.allDay, href: "/kalender",
    });
    items.push(item);
    if (r.entitasType && r.entitasId) entityKeys.set(item.id, `${r.entitasType}:${r.entitasId}`);
  }
  for (const r of rows.classes) {
    items.push(makeItem({
      rowId: r.id, source: "class_session",
      title: `${r.namaKelas}${r.isExamDay ? " (Ujian)" : r.sessionNumber ? ` (Sesi ${r.sessionNumber})` : ""}`,
      startDate: r.scheduledDate, startTime: r.timeSlotStart, endTime: r.timeSlotEnd, allDay: false, href: "/jadwal-otomatis",
    }));
  }
  for (const r of rows.makeups) {
    items.push(makeItem({
      rowId: r.id, source: "makeup_session", title: `[Pengganti] ${r.namaKelas}${r.isExamDay ? " (Ujian)" : ""}`,
      startDate: r.scheduledDate, startTime: r.timeSlotStart, endTime: r.timeSlotEnd, allDay: false, href: "/jadwal-otomatis",
    }));
  }
  for (const r of rows.pauses) {
    items.push(makeItem({
      rowId: r.id, source: "course_pause", title: `Jeda kursus: ${r.name ?? "Seluruh kursus"}`,
      startDate: r.startDate, endDate: r.endDate, startTime: null, endTime: null, allDay: true,
      href: r.kelasId ? `/jadwal-otomatis/${r.kelasId}` : "/jadwal-otomatis",
    }));
  }
  // Lapis pertahanan kedua: baris di luar scope dibuang walau query seharusnya sudah menyaringnya.
  for (const r of rows.penugasan) {
    if (!scopes.penugasanAll && r.userId !== userId && r.picUserId !== userId) continue;
    const mine = r.userId === userId;
    items.push(makeItem({
      rowId: r.id, source: "penugasan",
      title: mine ? `Penugasan: ${r.judulKegiatan}` : `Penugasan: ${r.namaLengkap ?? "Pegawai"} — ${r.judulKegiatan}`,
      startDate: r.tanggal, startTime: r.jamMulai, endTime: r.jamSelesai, allDay: false, href: "/lembur",
    }));
  }
  for (const r of rows.lembur) {
    if (!scopes.lemburAll && r.userId !== userId) continue;
    const mine = r.userId === userId;
    items.push(makeItem({
      rowId: r.id, source: "lembur", title: mine ? "Lembur Anda" : `Lembur: ${r.namaLengkap ?? "Pegawai"}`,
      startDate: r.tanggal, startTime: r.jamMulai, endTime: r.jamSelesai, allDay: false, href: "/lembur",
    }));
  }
  for (const r of rows.cuti) {
    if (!scopes.cutiAll && r.userId !== userId) continue;
    const mine = r.userId === userId;
    items.push(makeItem({
      rowId: r.id, source: "cuti",
      title: mine ? (JENIS_CUTI[r.jenisCuti] ?? "Cuti") : `Cuti: ${r.namaLengkap ?? "Pegawai"}`,
      startDate: r.tanggalMulai, endDate: r.tanggalSelesai, startTime: null, endTime: null, allDay: true, href: "/cuti",
    }));
  }
  for (const r of rows.cutiBersama) {
    items.push(makeItem({
      rowId: String(r.id), source: "cuti_bersama", title: `Cuti Bersama: ${r.keterangan}`,
      startDate: r.tanggal, startTime: null, endTime: null, allDay: true, href: null,
    }));
  }
  for (const r of rows.holidays) {
    items.push(makeItem({
      rowId: r.id, source: "national_holiday", title: r.name,
      startDate: r.date, startTime: null, endTime: null, allDay: true, href: null,
    }));
  }
  for (const r of rows.projects) {
    if (!r.startDate) continue;
    items.push(makeItem({
      rowId: r.id, source: "project", title: `Project: ${r.title}`, startDate: r.startDate, endDate: r.endDate,
      startTime: r.waktuMulai, endTime: r.waktuMulai ? r.waktuSelesai : null, allDay: !r.waktuMulai, href: `/projects/${r.id}`,
    }));
  }
  for (const r of rows.milestones) {
    if (!r.targetDate) continue;
    items.push(makeItem({
      rowId: r.id, source: "project_milestone", title: `Milestone: ${r.title}`, startDate: r.targetDate,
      startTime: null, endTime: null, allDay: true, href: `/projects/${r.projectId}`,
    }));
  }

  // Penegakan jendela di sisi aplikasi sebagai lapis kedua setelah predikat SQL.
  const inWindow = items.filter((i) => overlapsWindow(i, window));
  const sorted = sortAgendaItems(dedupeAgendaItems(inWindow, entityKeys), window.todayIso);
  const today = sorted.filter((i) => overlapsDay(i, window.todayIso));
  // "Event Mendatang" = besok s/d hari ke-7; item yang hanya hari ini tidak boleh menghabiskan slot.
  const tomorrow = addDaysToIsoDate(window.todayIso, 1);
  const candidates = ctx.includeUpcoming
    ? sortAgendaItems(sorted.filter((i) => i.startDate <= window.endIso && i.endDate >= tomorrow), tomorrow)
    : [];
  // When the display cap is reached, ongoing items must not crowd out new starts.
  // Preserve chronological display order within the selected set.
  const upcoming = candidates.length <= AGENDA_UPCOMING_LIMIT ? candidates : sortAgendaItems([
    ...candidates.filter((i) => i.startDate >= tomorrow),
    ...candidates.filter((i) => i.startDate < tomorrow),
  ].slice(0, AGENDA_UPCOMING_LIMIT), tomorrow);
  return {
    today: today.slice(0, AGENDA_TODAY_LIMIT),
    todayCount: today.length,
    todayCountExact: !rows.todayTruncated,
    upcoming: upcoming.slice(0, AGENDA_UPCOMING_LIMIT),
  };
}

export interface AgendaQueryContext {
  userId: string;
  scopes: AgendaScopes;
  window: AgendaWindow;
}

type RangeMode = "window" | "future";
const SOURCE_KEYS = ["calendar", "classes", "makeups", "pauses", "penugasan", "lembur", "cuti", "cutiBersama", "holidays", "projects", "milestones"] as const;
type SourceKey = (typeof SOURCE_KEYS)[number];

/**
 * Maksimum 11 statement pada volume normal; hanya sumber ber-scope yang dijalankan.
 *
 * Kuota "hari ini" dan "mendatang" dipisah secara hemat: query utama per sumber mengambil jendela penuh urut
 * tanggal mulai dengan `LIMIT cap+1`. Hanya bila sebuah sumber penuh DAN baris ke-`cap` masih mulai pada/sebelum
 * hari ini (volume hari ini menghabiskan kuota), dijalankan SATU query lanjutan untuk sumber itu yang hanya
 * mengambil agenda yang beririsan dengan besok s/d hari ke-7, memprioritaskan awal baru (`LIMIT cap`). Total statement dengan demikian 11 pada volume
 * normal dan paling banyak 11 + jumlah sumber yang penuh (maks. 22), dan query lanjutan tidak jalan bila widget
 * "Event Mendatang" tidak tampil.
 */
export async function fetchAgendaRows({ userId, scopes, window }: AgendaQueryContext): Promise<AgendaRowSet> {
  if (!scopes.entry) return EMPTY_ROWS;
  const { todayIso, endIso, startTs, endExclusiveTs } = window;
  const cap = AGENDA_ROWS_PER_SOURCE;
  const includeUpcoming = endIso > todayIso;
  const tomorrowIso = addDaysToIsoDate(todayIso, 1);
  const tomorrowTs = parseIsoDateTimeInJakarta(tomorrowIso, "00:00");
  const none = <T,>() => Promise.resolve([] as T[]);
  // "window": beririsan dengan [hari ini, H+7]; "future": beririsan dengan [besok, H+7].
  const lower = (m: RangeMode) => (m === "future" ? tomorrowIso : todayIso);
  const limit = (m: RangeMode) => (m === "future" ? cap : cap + 1);

  type Builders = { [K in SourceKey]: (m: RangeMode) => Promise<NonNullable<AgendaRowSet[K]>> };
  const q: Builders = {
    calendar: (m) => scopes.calendarEvents
      ? db.select({
          id: calendarEvents.id, title: calendarEvents.title, eventType: calendarEvents.eventType,
          entitasType: calendarEvents.entitasType, entitasId: calendarEvents.entitasId,
          startDate: calendarEvents.startDate, endDate: calendarEvents.endDate, allDay: calendarEvents.allDay,
        }).from(calendarEvents).where(and(
          or(eq(calendarEvents.isPublic, true), eq(calendarEvents.userId, userId)),
          sql`${calendarEvents.startDate} < ${endExclusiveTs}`,
          m === "future"
            ? sql`COALESCE(${calendarEvents.endDate}, ${calendarEvents.startDate}) >= ${tomorrowTs}`
            : sql`COALESCE(${calendarEvents.endDate}, ${calendarEvents.startDate}) >= ${startTs}`,
          sql`${calendarEvents.entitasType} IS DISTINCT FROM 'project'`,
          sql`${calendarEvents.entitasType} IS DISTINCT FROM 'project_milestone'`,
        )).orderBy(
          ...(m === "future" ? [sql`CASE WHEN ${calendarEvents.startDate} >= ${tomorrowTs} THEN 0 ELSE 1 END`] : []),
          asc(calendarEvents.startDate), asc(calendarEvents.id),
        ).limit(limit(m))
      : none(),

    classes: (m) => scopes.classSessions
      ? db.select({
          id: classSessions.id, namaKelas: kelasPelatihan.namaKelas, sessionNumber: classSessions.sessionNumber,
          isExamDay: classSessions.isExamDay, scheduledDate: classSessions.scheduledDate,
          timeSlotStart: classSessions.timeSlotStart, timeSlotEnd: classSessions.timeSlotEnd,
        }).from(classSessions).innerJoin(kelasPelatihan, eq(kelasPelatihan.id, classSessions.kelasId)).where(and(
          gte(classSessions.scheduledDate, lower(m)), lte(classSessions.scheduledDate, endIso),
          ne(classSessions.status, "cancelled"), ne(kelasPelatihan.status, "cancelled"),
        )).orderBy(asc(classSessions.scheduledDate), asc(classSessions.timeSlotStart)).limit(limit(m))
      : none(),

    makeups: (m) => scopes.classSessions
      ? db.select({
          id: makeupSessions.id, namaKelas: kelasPelatihan.namaKelas, isExamDay: makeupSessions.isExamDay,
          scheduledDate: makeupSessions.scheduledDate, timeSlotStart: makeupSessions.timeSlotStart, timeSlotEnd: makeupSessions.timeSlotEnd,
        }).from(makeupSessions).innerJoin(kelasPelatihan, eq(kelasPelatihan.id, makeupSessions.kelasId)).where(and(
          gte(makeupSessions.scheduledDate, lower(m)), lte(makeupSessions.scheduledDate, endIso),
          ne(makeupSessions.status, "cancelled"), ne(kelasPelatihan.status, "cancelled"),
        )).orderBy(asc(makeupSessions.scheduledDate), asc(makeupSessions.timeSlotStart)).limit(limit(m))
      : none(),

    pauses: (m) => scopes.coursePauses
      ? db.select({
          id: coursePauses.id, kelasId: coursePauses.kelasId, name: kelasPelatihan.namaKelas,
          startDate: coursePauses.startDate, endDate: coursePauses.endDate,
        }).from(coursePauses).leftJoin(kelasPelatihan, eq(kelasPelatihan.id, coursePauses.kelasId)).where(and(
          isNull(coursePauses.cancelledAt),
          or(isNull(coursePauses.kelasId), ne(kelasPelatihan.status, "cancelled")),
          lte(coursePauses.startDate, endIso),
          gte(coursePauses.endDate, lower(m)),
        )).orderBy(
          ...(m === "future" ? [sql`CASE WHEN ${coursePauses.startDate} >= ${tomorrowIso} THEN 0 ELSE 1 END`] : []),
          asc(coursePauses.startDate), asc(coursePauses.id),
        ).limit(limit(m))
      : none(),

    penugasan: (m) => scopes.penugasanOwn || scopes.penugasanAll
      ? db.select({
          id: pengajuanPenugasan.id, userId: pengajuanPenugasan.userId, picUserId: pengajuanPenugasan.picUserId, namaLengkap: users.namaLengkap,
          judulKegiatan: pengajuanPenugasan.judulKegiatan, tanggal: pengajuanPenugasan.tanggal,
          jamMulai: pengajuanPenugasan.jamMulai, jamSelesai: pengajuanPenugasan.jamSelesai,
        }).from(pengajuanPenugasan).innerJoin(users, eq(users.id, pengajuanPenugasan.userId)).where(and(
          gte(pengajuanPenugasan.tanggal, lower(m)), lte(pengajuanPenugasan.tanggal, endIso),
          ne(pengajuanPenugasan.status, "dibatalkan"),
          scopes.penugasanAll ? undefined : or(eq(pengajuanPenugasan.userId, userId), eq(pengajuanPenugasan.picUserId, userId)),
        )).orderBy(asc(pengajuanPenugasan.tanggal), asc(pengajuanPenugasan.jamMulai)).limit(limit(m))
      : none(),

    lembur: (m) => scopes.lemburOwn || scopes.lemburAll
      ? db.select({
          id: pengajuanLembur.id, userId: pengajuanLembur.userId, namaLengkap: users.namaLengkap,
          tanggal: pengajuanLembur.tanggal, jamMulai: pengajuanLembur.jamMulai, jamSelesai: pengajuanLembur.jamSelesai,
        }).from(pengajuanLembur).innerJoin(users, eq(users.id, pengajuanLembur.userId)).where(and(
          gte(pengajuanLembur.tanggal, lower(m)), lte(pengajuanLembur.tanggal, endIso),
          inArray(pengajuanLembur.status, ["disetujui", "diajukan"]),
          scopes.lemburAll ? undefined : eq(pengajuanLembur.userId, userId),
        )).orderBy(asc(pengajuanLembur.tanggal), asc(pengajuanLembur.jamMulai)).limit(limit(m))
      : none(),

    cuti: (m) => scopes.cutiOwn || scopes.cutiAll
      ? db.select({
          id: pengajuanCuti.id, userId: pengajuanCuti.userId, namaLengkap: users.namaLengkap,
          jenisCuti: pengajuanCuti.jenisCuti, tanggalMulai: pengajuanCuti.tanggalMulai, tanggalSelesai: pengajuanCuti.tanggalSelesai,
        }).from(pengajuanCuti).innerJoin(users, eq(users.id, pengajuanCuti.userId)).where(and(
          eq(pengajuanCuti.status, "disetujui"),
          lte(pengajuanCuti.tanggalMulai, endIso),
          gte(pengajuanCuti.tanggalSelesai, lower(m)),
          scopes.cutiAll ? undefined : eq(pengajuanCuti.userId, userId),
        )).orderBy(
          ...(m === "future" ? [sql`CASE WHEN ${pengajuanCuti.tanggalMulai} >= ${tomorrowIso} THEN 0 ELSE 1 END`] : []),
          asc(pengajuanCuti.tanggalMulai), asc(pengajuanCuti.id),
        ).limit(limit(m))
      : none(),

    cutiBersama: (m) => scopes.holidays
      ? db.select({ id: cutiBersama.id, tanggal: cutiBersama.tanggal, keterangan: cutiBersama.keterangan })
          .from(cutiBersama).where(and(gte(cutiBersama.tanggal, lower(m)), lte(cutiBersama.tanggal, endIso)))
          .orderBy(asc(cutiBersama.tanggal)).limit(limit(m))
      : none(),

    holidays: (m) => scopes.holidays
      ? db.select({ id: nationalHolidays.id, date: nationalHolidays.date, name: nationalHolidays.name })
          .from(nationalHolidays).where(and(gte(nationalHolidays.date, lower(m)), lte(nationalHolidays.date, endIso)))
          .orderBy(asc(nationalHolidays.date)).limit(limit(m))
      : none(),

    projects: (m) => scopes.projectMember
      ? db.select({
          id: projects.id, title: projects.title, startDate: projects.startDate, endDate: projects.endDate,
          waktuMulai: projects.waktuMulai, waktuSelesai: projects.waktuSelesai,
        }).from(projects).innerJoin(projectMembers, eq(projectMembers.projectId, projects.id)).where(and(
          eq(projectMembers.userId, userId), eq(projects.isTemplate, false), isNotNull(projects.startDate),
          lte(projects.startDate, endIso),
          sql`COALESCE(${projects.endDate}, ${projects.startDate}) >= ${lower(m)}`,
        )).orderBy(
          ...(m === "future" ? [sql`CASE WHEN ${projects.startDate} >= ${tomorrowIso} THEN 0 ELSE 1 END`] : []),
          asc(projects.startDate), asc(projects.id),
        ).limit(limit(m))
      : none(),

    milestones: (m) => scopes.projectMember
      ? db.select({
          id: projectMilestones.id, projectId: projectMilestones.projectId, title: projectMilestones.title,
          targetDate: projectMilestones.targetDate,
        }).from(projectMilestones)
          .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
          .innerJoin(projectMembers, eq(projectMembers.projectId, projects.id)).where(and(
            eq(projectMembers.userId, userId), eq(projects.isTemplate, false),
            gte(projectMilestones.targetDate, lower(m)), lte(projectMilestones.targetDate, endIso),
          )).orderBy(asc(projectMilestones.targetDate)).limit(limit(m))
      : none(),
  };

  const [calendar, classes, makeups, pauses, penugasan, lembur, cuti, cb, holidays, projectRows, milestones] =
    await Promise.all(SOURCE_KEYS.map((key) => q[key]("window"))) as [
      AgendaRowSet["calendar"], AgendaRowSet["classes"], AgendaRowSet["makeups"], AgendaRowSet["pauses"],
      AgendaRowSet["penugasan"], AgendaRowSet["lembur"], AgendaRowSet["cuti"], AgendaRowSet["cutiBersama"],
      AgendaRowSet["holidays"], AgendaRowSet["projects"], AgendaRowSet["milestones"],
    ];

  // Query mengambil cap+1 baris (urut menurut tanggal mulai). Bila sebuah sumber penuh dan baris ke-`cap`
  // masih mulai pada/sebelum hari ini, baris hari ini mungkin terpotong sehingga hitungan hanya batas bawah.
  const trim = <T,>(list: T[], startOf: (row: T) => string): { list: T[]; truncated: boolean } => {
    if (list.length <= cap) return { list, truncated: false };
    return { list: list.slice(0, cap), truncated: startOf(list[cap - 1]!) <= todayIso };
  };
  const t = {
    calendar: trim(calendar, (r) => toWibDate(r.startDate)),
    classes: trim(classes, (r) => r.scheduledDate),
    makeups: trim(makeups, (r) => r.scheduledDate),
    pauses: trim(pauses, (r) => r.startDate),
    penugasan: trim(penugasan, (r) => r.tanggal),
    lembur: trim(lembur, (r) => r.tanggal),
    cuti: trim(cuti, (r) => r.tanggalMulai),
    cutiBersama: trim(cb, (r) => r.tanggal),
    holidays: trim(holidays, (r) => r.date),
    projects: trim(projectRows, (r) => r.startDate ?? todayIso),
    milestones: trim(milestones, (r) => r.targetDate ?? todayIso),
  };
  const result = {
    calendar: t.calendar.list, classes: t.classes.list, makeups: t.makeups.list, pauses: t.pauses.list,
    penugasan: t.penugasan.list, lembur: t.lembur.list, cuti: t.cuti.list, cutiBersama: t.cutiBersama.list,
    holidays: t.holidays.list, projects: t.projects.list, milestones: t.milestones.list,
  } as { [K in SourceKey]: AgendaRowSet[K] };

  // Query lanjutan hanya untuk sumber yang kuotanya dihabiskan baris hari ini, dan hanya bila upcoming dibutuhkan.
  if (includeUpcoming) {
    const saturated = SOURCE_KEYS.filter((key) => t[key].truncated);
    if (saturated.length > 0) {
      const extra = await Promise.all(saturated.map((key) => q[key]("future")));
      saturated.forEach((key, i) => {
        // Agenda multi-hari dapat muncul pada kedua hasil. Gabungkan per ID.
        const target = result[key] as { id: string }[];
        const seen = new Set(target.map((row) => row.id));
        for (const row of extra[i] as { id: string }[]) {
          if (!seen.has(row.id)) { target.push(row); seen.add(row.id); }
        }
      });
    }
  }

  return { ...result, todayTruncated: Object.values(t).some((x) => x.truncated) };
}

export interface AgendaSelection { today: boolean; upcoming: boolean }

async function loadAgendaInternal(userId: string, todayIso: string, scopeSignature: string, scopes: AgendaScopes, includeUpcoming: boolean): Promise<DashboardAgenda> {
  void scopeSignature; // hanya bagian dari kunci cache
  const window = buildAgendaWindow(todayIso, includeUpcoming);
  const rows = await fetchAgendaRows({ userId, scopes, window });
  return assembleAgenda(rows, { userId, scopes, window, includeUpcoming });
}

/**
 * Kunci cache memuat `userId`, tanggal WIB, signature scope, scope itu sendiri, dan lebar jendela.
 * Dicabutnya capability mengubah signature sehingga entri lama tidak pernah terbaca; perubahan data sumber
 * (termasuk keanggotaan project) dibersihkan lewat tag `agenda` dan `projects`. TTL 120 dtk sebagai lapis cadangan.
 */
const cachedAgenda = unstable_cache(
  loadAgendaInternal,
  [DASHBOARD_TAGS.agenda, AGENDA_CACHE_VERSION],
  { tags: [DASHBOARD_TAGS.agenda, DASHBOARD_TAGS.projects], revalidate: 120 },
);

export async function readDashboardAgenda(args: {
  userId: string;
  todayIso: string;
  access: AgendaAccessInput;
  selection: AgendaSelection;
}): Promise<DashboardAgenda> {
  const { userId, todayIso, access, selection } = args;
  if (!selection.today && !selection.upcoming) return EMPTY_DASHBOARD_AGENDA;
  const scopes = resolveAgendaScopes(access);
  if (!scopes.entry) return EMPTY_DASHBOARD_AGENDA;
  return cachedAgenda(userId, todayIso, buildAgendaScopeSignature(scopes), scopes, selection.upcoming);
}
