// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Capability } from "@/lib/rbac/capabilities";

const { getSession, query, transaction, resolveBatch, cacheEntries } = vi.hoisted(() => ({
  getSession: vi.fn(),
  query: vi.fn<(statement: string, params: unknown[], method: string) => Promise<{ rows: unknown[][] }>>(),
  transaction: vi.fn(),
  resolveBatch: vi.fn<typeof resolveEffectiveAttendanceBatch>(),
  cacheEntries: new Map<string, Promise<unknown>>(),
}));

vi.mock("@/server/auth", () => ({ auth: { api: { getSession } } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  updateTag: vi.fn(),
  unstable_cache: (load: (...args: unknown[]) => Promise<unknown>, key: string[]) =>
    (...args: unknown[]) => {
      const id = JSON.stringify([key, args]);
      if (!cacheEntries.has(id)) cacheEntries.set(id, load(...args));
      return cacheEntries.get(id);
    },
}));
vi.mock("@/server/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const db = drizzle(query);
  transaction.mockImplementation((run: (executor: typeof db) => unknown) => run(db));
  return { db: Object.assign(db, { transaction }) };
});
vi.mock("@/server/lib/attendance-effective", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/lib/attendance-effective")>(),
  resolveEffectiveAttendanceBatch: resolveBatch,
}));

import { GET as getRawApi } from "@/app/api/absensi/route";
import { GET as getStatsApi } from "@/app/api/absensi/stats/route";
import { GET as getDetailApi } from "@/app/api/absensi/[recordId]/route";
import {
  getAbsensiStats,
  getAttendanceLocationDetail,
  getEffectiveAttendanceStats,
  listAbsensiKaryawan,
  listEffectiveAttendance,
} from "@/server/actions/absensi";
import {
  addAbsensiLocation,
  deleteAbsensiLocation,
  getTodayClockStatus,
  updateAbsensiConfig,
} from "@/server/actions/absensi-clock";
import {
  archiveAttendanceLocation,
  createAttendanceLocation,
  updateAttendanceLocation,
} from "@/server/actions/attendance-management";
import { getAttendanceAccess } from "@/server/actions/auth";
import { getRoleDashboardData } from "@/server/actions/statistics";
import {
  resolveEffectiveAttendanceForDay,
  type resolveEffectiveAttendanceBatch,
} from "@/server/lib/attendance-effective";
import { buildPhase4Schedule } from "../fixtures/attendance-phase4.fixtures";
import { getHonorariumBatchDetail } from "@/server/actions/jadwal-otomatis/honorarium-batch-crud";
import { markHonorariumBatchPaid } from "@/server/actions/jadwal-otomatis/honorarium-batch-workflow";
import { recordHonorariumPayment } from "@/server/actions/jadwal-otomatis/honorarium-payments";
import {
  exportFinanceHonorariumRecapExcel,
  exportHonorariumBatchExcel,
  getFinanceHonorariumRecap,
  logHonorariumBatchPdfExport,
} from "@/server/actions/jadwal-otomatis/honorarium-export";
import { DEFAULT_ROLE_CAPABILITIES } from "@/lib/rbac/capabilities";

const DATE = "2026-12-10";
const OWN = "fixture-staff";
const OTHER = "fixture-other";
const LOCATION_NOTE = "private fixture address";
const LOCATION = { namaLokasi: "Fixture location", lat: 12.345, lng: 23.456, radiusMeter: 150 };
const CONFIG = {
  namaLokasi: LOCATION.namaLokasi,
  officeLat: LOCATION.lat,
  officeLng: LOCATION.lng,
  radiusMeter: 250,
  wajibGpsWfo: true,
  weekdayJamMasuk: "09:00",
  weekdayJamPulang: "18:00",
  weekendJamMasuk: "09:00",
  weekendJamPulang: "17:00",
  toleransiTerlambatMenit: 0,
};
const attendanceRows = [
  { id: "record-self", user_id: OWN, sumber: "dingtalk" },
  { id: "record-other", user_id: OTHER, sumber: "arka" },
  { id: "record-unlinked", user_id: null, sumber: "dingtalk" },
].map((row) => ({
  tanggal: DATE, status: "hadir", mode_kerja: "wfo", keterlambatan_menit: 0,
  dingtalk_nama: "Fixture", dingtalk_user_id: "external-fixture-id",
  nama_lengkap: "Fixture", jam_masuk: `${DATE}T02:00:00.000Z`, jam_pulang: null,
  lat_masuk: LOCATION.lat, lng_masuk: LOCATION.lng, lat_pulang: null, lng_pulang: null,
  jarak_masuk_meter: 12, jarak_pulang_meter: null, catatan: LOCATION_NOTE,
  ...row,
}));

function asRawCandidate(row: (typeof attendanceRows)[number]) {
  return {
    id: row.id,
    userId: row.user_id,
    tanggal: row.tanggal,
    jamMasuk: new Date(row.jam_masuk),
    jamPulang: row.jam_pulang,
    status: row.status,
    modeKerja: row.mode_kerja,
    keterlambatanMenit: row.keterlambatan_menit,
    jarakMasukMeter: row.jarak_masuk_meter,
    jarakPulangMeter: row.jarak_pulang_meter,
    sumber: row.sumber,
    catatan: row.catatan,
  };
}

type Actor = {
  id?: string;
  role?: "staff" | "admin" | "viewer";
  capabilities?: Capability[];
  overrides?: Array<[Capability, "grant" | "revoke"]>;
  superAdmin?: boolean;
  active?: boolean;
  accountKind?: "employee" | "system" | "test" | "non_employee" | "unclassified";
  records?: typeof attendanceRows;
};

function selectParam(statement: string, column: string, params: unknown[]) {
  const where = statement.split(" where ")[1] ?? "";
  const match = new RegExp(`"${column}" = \\$([0-9]+)`).exec(where);
  return match ? params[Number(match[1]) - 1] : undefined;
}

function authenticate({
  id = OWN,
  role = "staff",
  capabilities,
  overrides = [],
  superAdmin = false,
  active = true,
  accountKind = "employee",
  records = attendanceRows,
}: Actor = {}) {
  getSession.mockResolvedValue({ user: { id } });
  let hasConfig = false;
  query.mockImplementation(async (statement, params) => {
    if (statement.includes('from "users"')) {
      const target = selectParam(statement, "id", params);
      if (statement.includes('"is_super_admin"')) {
        expect(target).toBe(id);
        const legacy = [role, capabilities ? 10 : null, superAdmin, active];
        return { rows: [statement.includes('"account_kind"') ? [accountKind, ...legacy] : legacy] };
      }
      if (statement.includes('"id" in (')) {
        return { rows: [...new Set(records.map((row) => row.user_id))]
          .filter((userId) => userId !== null && params.includes(userId))
          .sort()
          .map((userId) => [userId]) };
      }
      if (statement.includes('"account_kind"') && target === id && (accountKind !== "employee" || !active)) return { rows: [] };
      return { rows: [[target, "Fixture"]] };
    }
    if (statement.includes('from "user_roles"')) return { rows: [] };
    if (statement.includes('from "role_capabilities"')) {
      return { rows: capabilities?.map((capability) => [capability]) ?? [] };
    }
    if (statement.includes('from "user_capability_overrides"')) return { rows: overrides };
    if (statement.startsWith("select ") && statement.includes('from "absensi_config"')) {
      return { rows: hasConfig ? [[1]] : [] };
    }
    if (statement.startsWith("select ") && statement.includes('from "absensi_locations"')) {
      return { rows: [[1, LOCATION.namaLokasi, LOCATION.lat, LOCATION.lng, LOCATION.radiusMeter,
        true, `${DATE}T00:00:00.000Z`, `${DATE}T00:00:00.000Z`]] };
    }
    if (statement.startsWith("select ") && statement.includes('from "absensi_karyawan"')) {
      const userId = selectParam(statement, "user_id", params);
      const recordId = selectParam(statement, "id", params);
      const localCandidates = /"sumber" <> \$\d+/.test(statement);
      const rows = records.filter((r) =>
        (userId === undefined || r.user_id === userId) &&
        (recordId === undefined || r.id === recordId) &&
        (!localCandidates || (r.user_id !== null && r.sumber !== "dingtalk"))
      );
      if (statement.includes("group by")) return { rows: rows.length ? [["hadir", rows.length]] : [] };
      if (statement.includes("count(*)")) return { rows: [[rows.length]] };
      const projection = statement.slice(0, statement.indexOf(" from "));
      const keys = Array.from(projection.matchAll(/"([^"]+)"(?=, |$)/g), (m) => m[1]);
      return { rows: rows.map((r) => keys.map((key) => r[key as keyof typeof r])) };
    }
    if (/^(insert into|update|delete from) "absensi_(config|locations)"/.test(statement)) {
      if (statement.startsWith('insert into "absensi_config"')) hasConfig = true;
      // Drizzle's full RETURNING for a location has seven fields, including timestamps.
      const row = statement.includes('"nama_lokasi", "lat", "lng", "radius_meter", "is_active", "created_at", "updated_at"')
        ? [1, LOCATION.namaLokasi, LOCATION.lat, LOCATION.lng, LOCATION.radiusMeter, true,
          `${DATE}T00:00:00.000Z`, `${DATE}T00:00:00.000Z`]
        : [1];
      return { rows: [row] };
    }
    return { rows: [] };
  });
}

const writes = () => query.mock.calls.filter(([statement]) => /^(insert|update|delete) /i.test(statement));
const attendanceReads = () => query.mock.calls.filter(([statement]) => statement.includes('from "absensi_karyawan"'));
const rawRequest = (path = "", suffix = "") => new Request(`http://localhost/api/absensi${path}${suffix}`);
const effectiveInput = { scope: "mine", from: DATE, to: DATE };

beforeEach(() => {
  vi.clearAllMocks();
  cacheEntries.clear();
  authenticate();
  resolveBatch.mockReset().mockImplementation(async ({ userIds, from }) =>
    userIds.includes(OWN) ? [resolveEffectiveAttendanceForDay({
      userId: OWN,
      workDate: from,
      schedule: buildPhase4Schedule({ workDate: from }),
      rawRows: [{ ...asRawCandidate(attendanceRows[0]!), id: "record-self-local", sumber: "arka" }],
    })] : [],
  );
});

describe("A2 AF-06 — read scope and private projection", () => {
  it("EM-03 keeps a non-employee Super Admin's operational reporting access", async () => {
    authenticate({ role: "admin", superAdmin: true, accountKind: "system" });
    expect(await getAttendanceAccess()).toMatchObject({
      isEmployee: false, isSuperAdmin: true, canViewAllAttendanceReport: true,
      canManageAttendanceGroups: true,
    });
  });
  it("binds raw list and stats without a userId to the session and accepts an explicit self filter", async () => {
    const list = await listAbsensiKaryawan();
    expect(list.total).toBe(1);
    expect(list.rows.map(({ id }) => id)).toEqual(["record-self"]);
    await expect(getAbsensiStats()).resolves.toMatchObject({ hadir: 1, total: 1 });
    await expect(listAbsensiKaryawan({ userId: OWN })).resolves.toMatchObject({ total: 1 });
    for (const [statement, params] of attendanceReads()) {
      expect(selectParam(statement, "user_id", params)).toBe(OWN);
    }
  });

  it("rejects foreign or malformed IDs in direct actions and URL parameters before querying attendance", async () => {
    await expect(listAbsensiKaryawan({ userId: OTHER })).rejects.toThrow("Forbidden");
    await expect(getAbsensiStats({ userId: { id: OWN } as unknown as string })).rejects.toThrow("Forbidden");
    const responses = await Promise.all([
      getRawApi(rawRequest("", `?userId=${OTHER}`)),
      getStatsApi(rawRequest("/stats", `?userId=${OTHER}`)),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(attendanceReads()).toHaveLength(0);
  });

  it("preserves report_all history including unlinked rows, with an export-safe list projection", async () => {
    authenticate({ capabilities: ["absensi:report_all"] });
    const response = await getRawApi(rawRequest());
    const text = await response.text();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(JSON.parse(text).data.rows.map((row: { id: string }) => row.id))
      .toEqual(["record-self", "record-other", "record-unlinked"]);
    for (const field of ["latMasuk", "lngMasuk", "jarakMasukMeter", "catatan", "dingtalkUserId", LOCATION_NOTE]) {
      expect(text).not.toContain(field);
    }
    const [select] = attendanceReads().find(([statement]) => statement.includes("left join"))!;
    expect(select).not.toMatch(/"lat_masuk"|"jarak_masuk_meter"|"catatan"|"dingtalk_user_id"/);
    const stats = await getStatsApi(rawRequest("/stats"));
    expect(await stats.json()).toMatchObject({ data: { hadir: 3, total: 3 } });
    await expect(getAbsensiStats({ userId: OTHER })).resolves.toMatchObject({ total: 1 });
  });

  it("uses the same access for effective reads and omits location fields in both paging paths", async () => {
    await expect(listEffectiveAttendance({ ...effectiveInput, userId: OTHER })).rejects.toThrow("Forbidden");
    await expect(getEffectiveAttendanceStats({ ...effectiveInput, scope: "all" })).rejects.toThrow("Forbidden");
    expect(resolveBatch).not.toHaveBeenCalled();
    for (const includeStats of [true, false]) {
      const result = await listEffectiveAttendance({ ...effectiveInput, includeStats });
      expect(result.rows[0]).toMatchObject({ userId: OWN, checkIn: { source: "arka" } });
      expect(JSON.stringify(result)).not.toMatch(/catatan|jarakMasukMeter|private fixture address/);
    }
    expect(resolveBatch).toHaveBeenCalledWith(expect.objectContaining({ userIds: [OWN] }));
    authenticate({ capabilities: ["absensi:report_all"] });
    resolveBatch.mockResolvedValue([]);
    await getEffectiveAttendanceStats({ ...effectiveInput, scope: "all", userId: OTHER });
    expect(resolveBatch).toHaveBeenLastCalledWith(expect.objectContaining({ userIds: [OTHER] }));
  });

  it.each([
    { name: "staff", actor: {}, allowed: false },
    { name: "admin biasa tanpa grant", actor: { role: "admin" }, allowed: false },
    { name: "report_all saja", actor: { capabilities: ["absensi:view", "absensi:report_all"] }, allowed: false },
    { name: "location_detail saja", actor: { capabilities: ["absensi:view", "absensi:location_detail"] }, allowed: false },
    { name: "manage saja", actor: { capabilities: ["absensi:view", "absensi:manage"] }, allowed: false },
    { name: "kedua grant", actor: { capabilities: ["absensi:report_all", "absensi:location_detail"] }, allowed: true },
    { name: "super admin", actor: { role: "admin", superAdmin: true }, allowed: true },
  ] satisfies Array<{ name: string; actor: Actor; allowed: boolean }>)(
    "requires both cross-employee grants for $name",
    async ({ actor, allowed }) => {
      authenticate(actor);
      const response = await getDetailApi(rawRequest("/record-other"), {
        params: Promise.resolve({ recordId: "record-other" }),
      });
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.status).toBe(allowed ? 200 : 404);
      const body = await response.text();
      expect(body.includes(LOCATION_NOTE)).toBe(allowed);
    },
  );

  it("allows own detail and returns the same error for foreign and missing records", async () => {
    await expect(getAttendanceLocationDetail("record-self")).resolves.toMatchObject({
      latMasuk: LOCATION.lat, lngMasuk: LOCATION.lng, jarakMasukMeter: 12, catatan: LOCATION_NOTE,
    });
    await expect(getAttendanceLocationDetail("record-other")).rejects.toThrow("Not Found");
    await expect(getAttendanceLocationDetail("record-missing")).rejects.toThrow("Not Found");
  });

  it("applies effective grants and revocations at each request", async () => {
    authenticate({
      capabilities: ["absensi:view", "absensi:report_all"],
      overrides: [["absensi:location_detail", "grant"]],
    });
    await expect(getAttendanceLocationDetail("record-other")).resolves.toMatchObject({ catatan: LOCATION_NOTE });
    authenticate({
      capabilities: ["absensi:view", "absensi:report_all", "absensi:location_detail"],
      overrides: [["absensi:report_all", "revoke"]],
    });
    await expect(getAttendanceLocationDetail("record-other")).rejects.toThrow("Not Found");
    await expect(getAbsensiStats()).resolves.toMatchObject({ total: 1 });
    authenticate({
      capabilities: ["absensi:report_all", "absensi:location_detail"],
      overrides: [["absensi:location_detail", "revoke"]],
    });
    await expect(getAttendanceLocationDetail("record-other")).rejects.toThrow("Forbidden");
    await expect(getAbsensiStats()).resolves.toMatchObject({ total: 3 });
  });

  it("denies missing sessions and inactive users, including a stale Super Admin session", async () => {
    getSession.mockResolvedValue(null);
    expect((await getRawApi(rawRequest())).status).toBe(401);
    authenticate({ role: "admin", superAdmin: true, active: false });
    expect((await getStatsApi(rawRequest("/stats"))).status).toBe(403);
    await expect(getTodayClockStatus()).resolves.toBeNull();
    await expect(getAttendanceLocationDetail("record-self")).rejects.toThrow("Forbidden");
    expect(attendanceReads()).toHaveLength(0);
  });

  it("suppresses driver errors in public responses", async () => {
    authenticate();
    const safeQuery = query.getMockImplementation()!;
    query.mockImplementation((statement, params, method) => {
      if (statement.includes('from "absensi_karyawan"')) throw new Error(LOCATION_NOTE);
      return safeQuery(statement, params, method);
    });
    const response = await getRawApi(rawRequest());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false, error: "Gagal mengambil absensi." });
  });

  it("isolates dashboard caches by session owner and all scope even after report_all is revoked", async () => {
    const basic: Capability[] = ["absensi:view", "saldo_cuti:view_all"];
    const capabilities: Capability[] = [...basic, "absensi:report_all"];
    const noRecord = "staff-with-no-record";
    const historyOnly = "staff-with-dingtalk-only";
    const [historicalRow, localRow] = attendanceRows;
    const records = [
      ...attendanceRows,
      { ...localRow!, id: "record-self-local", user_id: OWN },
      { ...historicalRow!, id: "record-history-only", user_id: historyOnly },
    ];
    const rawRows = records.map(asRawCandidate);
    resolveBatch.mockImplementation(async ({ userIds, from }) =>
      userIds.map((userId) => resolveEffectiveAttendanceForDay({
        userId,
        workDate: from,
        schedule: buildPhase4Schedule({ workDate: from }),
        rawRows,
      })),
    );

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(`${DATE}T06:00:00Z`));
      authenticate({ id: OWN, capabilities, records });
      expect((await getRoleDashboardData()).kepegawaian)
        .toMatchObject({ attendanceScope: "all", absensiHadirHariIni: 2 });
      expect(resolveBatch).toHaveBeenLastCalledWith(expect.objectContaining({
        userIds: [OTHER, OWN], from: DATE, to: DATE,
      }));
      await expect(getAbsensiStats()).resolves.toMatchObject({ hadir: 5, total: 5 });

      authenticate({ id: OWN, capabilities, overrides: [["absensi:report_all", "revoke"]], records });
      expect((await getRoleDashboardData()).kepegawaian)
        .toMatchObject({ attendanceScope: "mine", absensiHadirHariIni: 1 });
      expect(resolveBatch).toHaveBeenLastCalledWith(expect.objectContaining({ userIds: [OWN] }));

      for (const id of [noRecord, historyOnly]) {
        authenticate({ id, capabilities: basic, records });
        expect((await getRoleDashboardData()).kepegawaian)
          .toMatchObject({ attendanceScope: "mine", absensiHadirHariIni: 0 });
        expect(resolveBatch).toHaveBeenLastCalledWith(expect.objectContaining({ userIds: [id] }));
      }
      await expect(getAbsensiStats()).resolves.toMatchObject({ hadir: 1, total: 1 });

      authenticate({ id: OWN, capabilities, overrides: [["absensi:report_all", "revoke"]], records });
      expect((await getRoleDashboardData()).kepegawaian)
        .toMatchObject({ attendanceScope: "mine", absensiHadirHariIni: 1 });
      expect(resolveBatch).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("A2 AF-07 — permissions before geofence writes", () => {
  const legacyMutations = [
    () => addAbsensiLocation(LOCATION),
    () => deleteAbsensiLocation(1),
    () => updateAbsensiConfig(CONFIG),
  ];

  it.each([
    { name: "staff default/sync", actor: {} },
    { name: "admin tanpa grant", actor: { role: "admin" } },
    { name: "report_all + detail", actor: { capabilities: ["absensi:report_all", "absensi:location_detail"] } },
    { name: "manage direvoke", actor: { capabilities: ["absensi:manage"], overrides: [["absensi:manage", "revoke"]] } },
    { name: "super admin nonaktif", actor: { role: "admin", superAdmin: true, active: false } },
  ] satisfies Array<{ name: string; actor: Actor }>)("denies $name before any write", async ({ actor }) => {
    authenticate(actor);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      for (const mutate of [
        ...legacyMutations,
        () => createAttendanceLocation(LOCATION),
        () => updateAttendanceLocation({ ...LOCATION, id: 1 }),
        () => archiveAttendanceLocation({ id: 1 }),
      ]) {
        await expect(mutate()).rejects.toThrow("Forbidden");
      }
      expect(writes()).toHaveLength(0);
      expect(transaction).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(6);
      expect(JSON.stringify(warn.mock.calls)).not.toContain(String(LOCATION.lat));
    } finally {
      warn.mockRestore();
    }
  });

  it("only the explicit manager or active Super Admin can mutate and audit a sanitized change", async () => {
    authenticate({ overrides: [["absensi:manage", "grant"]] });
    await expect(getAttendanceAccess()).resolves.toMatchObject({
      canManageLegacyAbsensiConfig: true, canViewAllAttendanceReport: false,
    });
    for (const mutate of legacyMutations) await expect(mutate()).resolves.toMatchObject({ ok: true });
    await expect(updateAbsensiConfig({ ...CONFIG, radiusMeter: 300 })).resolves.toMatchObject({ ok: true });
    await expect(createAttendanceLocation(LOCATION)).resolves.toMatchObject({ ok: true });
    await expect(updateAttendanceLocation({ ...LOCATION, id: 1 })).resolves.toMatchObject({ ok: true });
    await expect(archiveAttendanceLocation({ id: 1 })).resolves.toMatchObject({ ok: true });
    const audit = writes().filter(([statement]) => statement.startsWith('insert into "audit_log"'));
    expect(audit).toHaveLength(7);
    expect(transaction).toHaveBeenCalledTimes(7);
    expect(JSON.stringify(audit)).not.toMatch(/12\.345|23\.456|officeLat|officeLng|namaLokasi/);

    authenticate({ role: "admin", superAdmin: true });
    await expect(addAbsensiLocation(LOCATION)).resolves.toMatchObject({ ok: true });
    expect(DEFAULT_ROLE_CAPABILITIES.staff).toContain("absensi:sync");
    for (const caps of Object.values(DEFAULT_ROLE_CAPABILITIES)) {
      expect(caps).not.toContain("absensi:location_detail");
    }
  });
});

describe("A2 R-02/R-03 — existing Honorarium guards", () => {
  const batchId = "fixture-honorarium-batch";

  it("verifikasi tanpa izin pay tidak boleh mengakses kedua entry point pembayaran", async () => {
    authenticate({ capabilities: ["honorarium:verify"] });
    await expect(markHonorariumBatchPaid({
      batchId, paymentReference: "FIXTURE", paymentAmount: 100, paidDate: DATE,
    })).rejects.toThrow("Forbidden");
    await expect(recordHonorariumPayment({
      batchId, paymentReference: "FIXTURE", amount: 100, paidDate: DATE,
    })).rejects.toThrow("Forbidden");
    expect(transaction).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(0);
  });

  it.each(["honorarium:export", "keuangan:export"] as const)(
    "export-only %s passes PDF audit but neither Excel read guard",
    async (capability) => {
      authenticate({ capabilities: [capability] });
      await expect(exportHonorariumBatchExcel(batchId)).rejects.toThrow("Forbidden");
      await expect(exportFinanceHonorariumRecapExcel()).rejects.toThrow("Forbidden");
      expect(writes()).toHaveLength(0);
      await expect(logHonorariumBatchPdfExport({ batchId, fileName: "fixture.pdf" })).resolves.toEqual({ ok: true });
      expect(writes()).toHaveLength(1);
    },
  );

  it("jadwal_ujian:view reaches batch detail, while recap and direct export are denied", async () => {
    authenticate({ capabilities: ["jadwal_ujian:view"] });
    await expect(getHonorariumBatchDetail(batchId)).resolves.toBeNull();
    await expect(getFinanceHonorariumRecap()).rejects.toThrow("Forbidden");
    await expect(exportFinanceHonorariumRecapExcel()).rejects.toThrow("Forbidden");
    await expect(exportHonorariumBatchExcel(batchId)).rejects.toThrow("Forbidden");
    await expect(logHonorariumBatchPdfExport({ batchId, fileName: "fixture.pdf" })).rejects.toThrow("Forbidden");
    expect(writes()).toHaveLength(0);
  });

  it.each(["honorarium:view", "keuangan:view", "jadwal_pelatihan:view"] as const)(
    "%s reaches the Excel batch read and can write the PDF audit",
    async (capability) => {
      authenticate({ capabilities: [capability] });
      await expect(exportHonorariumBatchExcel(batchId)).resolves.toEqual({ ok: false, error: "Batch tidak ditemukan." });
      await expect(logHonorariumBatchPdfExport({ batchId, fileName: "fixture.pdf" })).resolves.toEqual({ ok: true });
    },
  );
});
