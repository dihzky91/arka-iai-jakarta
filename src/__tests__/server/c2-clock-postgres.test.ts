// @vitest-environment node

import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/server/db/schema";

const holder = vi.hoisted(() => ({
  db: undefined as unknown,
  session: { user: { id: "c1-user-3", name: "Synthetic" } },
}));

vi.mock("@/server/db", () => ({
  get db() {
    return holder.db;
  },
  schema,
}));
vi.mock("@/server/actions/auth", () => ({
  requireSession: async () => holder.session,
  requireExplicitCapability: async (capability: string) => {
    if (capability === "absensi:manage" && !["c1-user-4", "c1-user-6"].includes(holder.session.user.id)) {
      throw new Error("Forbidden");
    }
    return holder.session;
  },
  getAttendanceAccess: async () => ({
    isEmployee: true,
    userId: holder.session.user.id,
    isSuperAdmin: false,
    isActive: true,
    canViewAbsensi: true,
    canManageAttendanceGroups: false,
    canViewAllAttendanceReport: false,
    canManageLegacyAbsensiConfig: false,
  }),
  getCurrentUserAccess: async () => ({ isSuperAdmin: false, capabilities: ["lembur:view"] }),
  requirePermission: async () => holder.session,
  requireAnyCapability: async () => holder.session,
  requireGeofenceManagement: async () => holder.session,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/lib/dashboard-revalidate", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/lib/user-capabilities", () => ({
  userHasExplicitCapability: async (userId: string, capability: string) => {
    if (capability === "absensi:manage") return ["c1-user-4", "c1-user-6"].includes(userId);
    return capability === "absensi:correction_approve" && ["c1-user-4", "c1-user-5"].includes(userId);
  },
}));

import { listEffectiveAttendance } from "@/server/actions/absensi";
import {
  decideAttendanceCorrection,
  getAttendanceCorrectionDetail,
  listAttendanceCorrections,
  reassignAttendanceCorrection,
  submitAttendanceCorrection,
} from "@/server/actions/attendance-correction";
import {
  clockIn,
  clockInPenugasan,
  clockOut,
  clockOutPenugasan,
  getTodayClockStatus,
} from "@/server/actions/absensi-clock";
import { listPengajuanPenugasan } from "@/server/actions/penugasan";
import { resolveEffectiveAttendance } from "@/server/lib/attendance-effective";

const require = createRequire(import.meta.url);
const { withFixture } = require("../../../scripts/c1/fixture.cjs") as {
  withFixture: (
    run: (client: unknown, config: Record<string, unknown>) => Promise<void>,
  ) => Promise<void>;
};

const hasFixture = Boolean(process.env.C1_PG_BIN);

describe.skipIf(!hasFixture)("C3 correction and attendance report (PostgreSQL 18)", () => {
  it("approves and rejects corrections without changing original or Penugasan records", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await withFixture(async (_client, config) => {
      const pool = new Pool({ ...config, max: 6 });
      const db = drizzle(pool, { schema });
      holder.db = db;
      const workDate = "2026-12-11";
      const employee = "c1-user-3";
      const approver = "c1-user-4";
      const penugasanId = "c3-evening";
      const setRollout = (mode: "off" | "on") => db.update(schema.attendanceNotificationRollouts)
        .set({ mode }).where(eq(schema.attendanceNotificationRollouts.feature, "attendance_correction"));
      const readReport = async () => (await listEffectiveAttendance({
        scope: "mine", from: workDate, to: workDate, includeStats: true,
      })).rows;
      const submit = async (clientRequestId: string, proposal: { proposedInAt?: string; proposedOutAt?: string }) => {
        const result = await submitAttendanceCorrection({
          workDate, clientRequestId, reason: "Koreksi jam sintetis", ...proposal,
        });
        if (!result.ok) throw new Error(`${result.code}: ${result.error}`);
        return result.requestId;
      };

      try {
        await setupFixedSchedule(db, [employee, approver]);
        await db.update(schema.attendanceGroupVersions)
          .set({ correctionApproverUserId: approver })
          .where(eq(schema.attendanceGroupVersions.id, "c2-group-v0"));
        await insertPenugasan(db, { id: penugasanId, userId: employee, tanggal: workDate, jamMulai: "19:00", jamSelesai: "21:00" });

        as(employee);
        at("2026-12-11T02:15:00.000Z");
        expect(await clockIn({ modeKerja: "wfh", catatan: "Catatan masuk asli" })).toMatchObject({ ok: true });
        at("2026-12-11T09:00:00.000Z");
        expect(await clockOut({ catatan: "Catatan pulang asli" })).toMatchObject({ ok: true });
        at("2026-12-11T12:00:00.000Z");
        expect(await clockInPenugasan({
          penugasanId, modeKerja: "wfh", catatan: "Catatan Penugasan",
        })).toMatchObject({ ok: true });
        at("2026-12-11T14:00:00.000Z");
        expect(await clockOutPenugasan({ penugasanId })).toMatchObject({ ok: true });
        const original = await arkaRow(db, employee, workDate);
        const originalPenugasan = await penugasanSessionsOf(db, penugasanId);
        expect(original?.catatan).toContain("Catatan masuk asli");
        expect(original?.catatan).toContain("Catatan pulang asli");
        expect(originalPenugasan).toHaveLength(1);

        const proposedInAt = "2026-12-11T02:00:00.000Z";
        const proposedOutAt = "2026-12-11T09:05:00.000Z";
        expect(await submitAttendanceCorrection({
          workDate, clientRequestId: "c3-disabled", reason: "Koreksi jam sintetis", proposedInAt,
        })).toMatchObject({ ok: false, code: "ROLLOUT_DISABLED" });
        await setRollout("on");
        const inRequest = await submit("c3-in", { proposedInAt });
        expect(await readReport()).toMatchObject([{
          checkIn: { at: "2026-12-11T02:15:00.000Z", source: "arka" },
          checkOut: { at: "2026-12-11T09:00:00.000Z", source: "arka" },
        }]);

        as(approver);
        expect(await listAttendanceCorrections({ scope: "assigned", state: "diajukan" }))
          .toMatchObject({ rows: [{ id: inRequest }] });
        await setRollout("off");
        const approvals = await Promise.all([
          decideAttendanceCorrection({ requestId: inRequest, decision: "approve" }),
          decideAttendanceCorrection({ requestId: inRequest, decision: "approve" }),
        ]);
        expect(approvals).toEqual(expect.arrayContaining([
          expect.objectContaining({ ok: true, state: "disetujui" }),
          expect.objectContaining({ ok: false, code: "ALREADY_DECIDED" }),
        ]));
        const approvalEvents = await db.select().from(schema.attendanceCorrectionEvents)
          .where(and(eq(schema.attendanceCorrectionEvents.requestId, inRequest), eq(schema.attendanceCorrectionEvents.action, "approve")));
        expect(approvalEvents).toHaveLength(1);

        await setRollout("on");
        as(employee);
        const rejectedOut = await submit("c3-reject-out", { proposedOutAt });
        as(approver);
        expect(await decideAttendanceCorrection({
          requestId: rejectedOut, decision: "reject", reason: "Bukti belum sesuai",
        })).toMatchObject({ ok: true, state: "ditolak" });
        as(employee);
        expect(await getAttendanceCorrectionDetail({ requestId: rejectedOut })).toMatchObject({
          request: { events: expect.arrayContaining([expect.objectContaining({ action: "reject", reason: "Bukti belum sesuai" })]) },
        });
        expect(await readReport()).toMatchObject([{
          checkIn: { at: proposedInAt, source: "correction" },
          checkOut: { at: "2026-12-11T09:00:00.000Z", source: "arka" },
        }]);

        const outRequest = await submit("c3-approve-out", { proposedOutAt });
        as(approver);
        expect(await decideAttendanceCorrection({ requestId: outRequest, decision: "approve" }))
          .toMatchObject({ ok: true, state: "disetujui" });
        as(employee);
        expect(await readReport()).toMatchObject([{
          checkIn: { at: proposedInAt, source: "correction" },
          checkOut: { at: proposedOutAt, source: "correction" },
        }]);
        expect(await arkaRow(db, employee, workDate)).toEqual(original);
        expect(await penugasanSessionsOf(db, penugasanId)).toEqual(originalPenugasan);

        as(approver);
        at("2026-12-11T02:10:00.000Z");
        const unassigned = await submit("c3-unassigned", { proposedInAt });
        expect(await getAttendanceCorrectionDetail({ requestId: unassigned }))
          .toMatchObject({ request: { assignedApproverId: null } });
        expect(await decideAttendanceCorrection({ requestId: unassigned, decision: "approve" }))
          .toMatchObject({ ok: false, code: "SELF_APPROVAL" });
        expect(await reassignAttendanceCorrection({
          requestId: unassigned, approverUserId: "c1-user-5", reason: "Penetapan approver",
        })).toMatchObject({ ok: false, code: "FORBIDDEN" });

        as("c1-user-6");
        expect(await listAttendanceCorrections({ scope: "manage" }))
          .toMatchObject({ rows: [{ id: unassigned, approverName: null }] });
        expect(await reassignAttendanceCorrection({
          requestId: unassigned, approverUserId: "c1-user-5", reason: "Penetapan approver",
        })).toMatchObject({ ok: true, approverUserId: "c1-user-5" });

        // A clock-in after submit changes the basis for approval but still permits rejection.
        as(approver);
        at("2026-12-11T02:20:00.000Z");
        expect(await clockIn({ modeKerja: "wfh", catatan: "Clock setelah pengajuan" })).toMatchObject({ ok: true });
        at("2026-12-11T14:00:00.000Z");
        as("c1-user-5");
        expect(await decideAttendanceCorrection({ requestId: unassigned, decision: "approve" }))
          .toMatchObject({ ok: false, code: "STALE_BASE" });
        expect(await decideAttendanceCorrection({
          requestId: unassigned, decision: "reject", reason: "Jam masuk sudah tercatat",
        })).toMatchObject({ ok: true, state: "ditolak" });
      } finally {
        await pool.end();
      }
    });
  }, 120_000);
});

afterEach(() => {
  vi.useRealTimers();
});

type TestDb = ReturnType<typeof drizzle<typeof schema>>;

function as(userId: string) {
  holder.session = { user: { id: userId, name: "Synthetic " + userId } };
}

function at(iso: string) {
  vi.setSystemTime(new Date(iso));
}

/** Versi fixed 2025 (weekday 09–16, weekend 08–17) untuk user C2, tanpa GPS wajib. */
async function setupFixedSchedule(db: TestDb, userIds: string[]) {
  await db
    .insert(schema.attendanceGroupVersions)
    .values({
      id: "c2-group-v0",
      groupId: "c1-group",
      effectiveFrom: "2025-01-01",
      state: "published",
      scheduleType: "fixed",
      allowedModes: ["wfo", "wfh", "dinas_luar"],
      requireWfoGps: false,
      respectNationalHoliday: true,
      respectCollectiveLeave: true,
      publishedAt: new Date("2025-01-01T00:00:00.000Z"),
    })
    .onConflictDoNothing();
  await db
    .insert(schema.attendanceFixedWeekdays)
    .values(
      [1, 2, 3, 4, 5, 6, 7].map((isoWeekday) => ({
        groupVersionId: "c2-group-v0",
        isoWeekday,
        shiftVersionId: isoWeekday <= 5 ? "c1-wd-v1" : "c1-we-v1",
      })),
    )
    .onConflictDoNothing();
  await db.insert(schema.attendanceGroupMemberships).values(
    userIds.map((userId) => ({
      id: "c2-mem-" + userId,
      userId,
      groupId: "c1-group",
      effectiveFrom: "2025-01-01",
      effectiveTo: "2030-01-01",
    })),
  );
}

let kodeSeq = 0;
async function insertPenugasan(
  db: TestDb,
  values: {
    id: string;
    userId: string;
    tanggal: string;
    jamMulai: string;
    jamSelesai: string;
    status?: "menunggu_pic" | "dibatalkan" | "direkap";
  },
) {
  kodeSeq += 1;
  await db.insert(schema.pengajuanPenugasan).values({
    id: values.id,
    kode: `TGS-C2-${String(kodeSeq).padStart(4, "0")}`,
    userId: values.userId,
    jenis: "lainnya",
    judulKegiatan: "Kegiatan sintetis " + values.id,
    tanggal: values.tanggal,
    jamMulai: values.jamMulai,
    jamSelesai: values.jamSelesai,
    durasiMenit: 60,
    status: values.status ?? "menunggu_pic",
  });
}

async function arkaRow(db: TestDb, userId: string, tanggal: string) {
  const [row] = await db
    .select()
    .from(schema.absensiKaryawan)
    .where(
      and(
        eq(schema.absensiKaryawan.userId, userId),
        eq(schema.absensiKaryawan.tanggal, tanggal),
        eq(schema.absensiKaryawan.sumber, "arka"),
      ),
    );
  return row;
}

async function penugasanSessionsOf(db: TestDb, penugasanId: string) {
  return db
    .select()
    .from(schema.attendancePenugasanSessions)
    .where(eq(schema.attendancePenugasanSessions.penugasanId, penugasanId));
}

async function snapshotOf(db: TestDb, userId: string, workDate: string) {
  const [row] = await db
    .select()
    .from(schema.attendanceDaySnapshots)
    .where(
      and(
        eq(schema.attendanceDaySnapshots.userId, userId),
        eq(schema.attendanceDaySnapshots.workDate, workDate),
      ),
    );
  return row;
}

describe.skipIf(!hasFixture)("C2 clock on fixed schedule and Penugasan (PostgreSQL 18)", () => {
  it(
    "follows weekday/weekend fixed schedule and requires Penugasan outside schedule",
    async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      at("2026-12-11T00:00:00.000Z");
      await withFixture(async (_client, config) => {
        const pool = new Pool({ ...(config as Record<string, never>), max: 6 });
        const db = drizzle(pool, { schema });
        holder.db = db;
        try {
          await setupFixedSchedule(db, [
            "c1-user-3", "c1-user-4", "c1-user-5", "c1-user-6", "c1-user-7", "c1-user-8",
          ]);

          // ── Alur 1a: weekday Jumat 2026-12-11, shift 09:00–16:00 WIB ──
          as("c1-user-3");
          at("2026-12-11T02:30:00.000Z"); // 09:30 WIB
          const weekdayStatus = await getTodayClockStatus();
          expect(weekdayStatus?.managed).toMatchObject({
            isManaged: true,
            scheduleState: "scheduled",
            outsideSchedule: false,
            canClockIn: true,
            penugasanOptions: [],
          });
          expect(weekdayStatus?.shift).toMatchObject({ jamMasuk: "09:00", jamPulang: "16:00" });
          await insertPenugasan(db, {
            id: "c2-p-weekday", userId: "c1-user-3", tanggal: "2026-12-11",
            jamMulai: "17:00", jamSelesai: "19:00",
          });
          expect(
            await clockIn({ modeKerja: "wfh", catatan: "Kerja rumah", penugasanId: "c2-p-weekday" }),
          ).toMatchObject({ ok: false, error: expect.stringContaining("hanya dipakai untuk absensi di luar jadwal") });
          const weekdayIn = await clockIn({ modeKerja: "wfh", catatan: "Kerja rumah" });
          expect(weekdayIn).toMatchObject({
            ok: true,
            data: { workDate: "2026-12-11", status: "terlambat", keterlambatanMenit: 30, outsideSchedule: false, penugasanId: null },
          });
          at("2026-12-11T09:10:00.000Z"); // 16:10 WIB
          expect(await clockOut({})).toMatchObject({ ok: true });
          const weekdayRow = await arkaRow(db, "c1-user-3", "2026-12-11");
          expect(weekdayRow).toMatchObject({ status: "terlambat", keterlambatanMenit: 30, penugasanId: null });
          expect(weekdayRow?.jamPulang?.toISOString()).toBe("2026-12-11T09:10:00.000Z");
          const weekdaySnap = await snapshotOf(db, "c1-user-3", "2026-12-11");
          expect(weekdaySnap).toMatchObject({ state: "scheduled", shiftVersionId: "c1-wd-v1" });
          expect(weekdaySnap?.startsAt?.toISOString()).toBe("2026-12-11T02:00:00.000Z");

          // Shift selesai pukul 16:00; kedua aksi tetap tersedia sampai tengah malam.
          as("c1-user-8");
          expect(await clockIn({ modeKerja: "wfh", catatan: "Terlambat sekali" })).toMatchObject({
            ok: true,
            data: { workDate: "2026-12-11", status: "terlambat", keterlambatanMenit: 430 },
          });
          at("2026-12-11T16:59:59.999Z"); // 23:59:59.999 WIB
          expect((await getTodayClockStatus())?.managed).toMatchObject({ canClockOut: true });
          expect(await clockOut({})).toMatchObject({ ok: true, data: { workDate: "2026-12-11" } });

          as("c1-user-7");
          expect(await clockIn({ modeKerja: "wfh", catatan: "Menjelang tengah malam" })).toMatchObject({
            ok: true, data: { workDate: "2026-12-11" },
          });
          at("2026-12-11T17:00:00.000Z"); // 00:00 WIB
          expect((await getTodayClockStatus())?.managed).toMatchObject({
            workDate: "2026-12-12", canClockIn: false, canClockOut: false,
          });
          expect(await clockIn({ modeKerja: "wfh", catatan: "Hari berikutnya" })).toMatchObject({ ok: false });
          expect(await clockOut({})).toMatchObject({ ok: false });
          expect((await arkaRow(db, "c1-user-7", "2026-12-11"))?.jamPulang).toBeNull();

          await db.insert(schema.attendanceScheduleOverrides).values({
            userId: "c1-user-6", workDate: "2026-12-11", kind: "work", shiftVersionId: "c1-night-v1",
          });
          as("c1-user-6");
          at("2026-12-11T18:00:00.000Z"); // 01:00 WIB, shift malam masih berjalan
          expect(await clockIn({ modeKerja: "wfh", catatan: "Shift malam" })).toMatchObject({
            ok: true, data: { workDate: "2026-12-11", status: "terlambat" },
          });
          at("2026-12-11T23:05:00.000Z"); // 06:05 WIB
          expect(await clockOut({})).toMatchObject({ ok: true, data: { workDate: "2026-12-11" } });

          // ── Alur 1b: weekend Sabtu 2026-12-12, shift 08:00–17:00 WIB ──
          as("c1-user-4");
          at("2026-12-12T00:55:00.000Z"); // 07:55 WIB
          expect(await clockIn({ modeKerja: "wfh", catatan: "Weekend" })).toMatchObject({
            ok: true,
            data: { workDate: "2026-12-12", status: "hadir", keterlambatanMenit: 0 },
          });
          at("2026-12-12T10:05:00.000Z"); // 17:05 WIB
          expect(await clockOut({})).toMatchObject({ ok: true });
          const weekendSnap = await snapshotOf(db, "c1-user-4", "2026-12-12");
          expect(weekendSnap).toMatchObject({ state: "scheduled", shiftVersionId: "c1-we-v1" });
          expect(weekendSnap?.startsAt?.toISOString()).toBe("2026-12-12T01:00:00.000Z");

          // ── Alur 2: Minggu 2026-12-13 off (override individu) + Penugasan ──
          await db.insert(schema.attendanceScheduleOverrides).values([
            { userId: "c1-user-5", workDate: "2026-12-13", kind: "off", shiftVersionId: null },
            { userId: "c1-user-7", workDate: "2026-12-13", kind: "off", shiftVersionId: null },
            { userId: "c1-user-8", workDate: "2026-12-13", kind: "off", shiftVersionId: null },
          ]);
          await insertPenugasan(db, { id: "c2-p-valid", userId: "c1-user-5", tanggal: "2026-12-13", jamMulai: "10:00", jamSelesai: "14:00" });
          await insertPenugasan(db, { id: "c2-p-cancel", userId: "c1-user-5", tanggal: "2026-12-13", jamMulai: "15:00", jamSelesai: "16:00", status: "dibatalkan" });
          await insertPenugasan(db, { id: "c2-p-other", userId: "c1-user-6", tanggal: "2026-12-13", jamMulai: "10:00", jamSelesai: "12:00" });
          await insertPenugasan(db, { id: "c2-p-date", userId: "c1-user-5", tanggal: "2026-12-14", jamMulai: "10:00", jamSelesai: "12:00" });

          as("c1-user-5");
          at("2026-12-13T03:00:00.000Z"); // 10:00 WIB
          const offStatus = await getTodayClockStatus();
          expect(offStatus?.managed).toMatchObject({
            scheduleState: "off",
            outsideSchedule: true,
            canClockIn: true,
            blockReason: null,
          });
          expect(offStatus?.managed?.penugasanOptions.map((p) => p.id)).toEqual(["c2-p-valid"]);

          expect(await clockIn({ modeKerja: "wfh", catatan: "Tanpa penugasan" })).toMatchObject({
            ok: false, error: expect.stringContaining("Pilih Penugasan"),
          });
          expect(await clockIn({ modeKerja: "wfh", catatan: "Batal", penugasanId: "c2-p-cancel" })).toMatchObject({
            ok: false, error: expect.stringContaining("dibatalkan"),
          });
          expect(await clockIn({ modeKerja: "wfh", catatan: "Milik orang lain", penugasanId: "c2-p-other" })).toMatchObject({
            ok: false, error: "Penugasan tidak ditemukan.",
          });
          expect(await clockIn({ modeKerja: "wfh", catatan: "Salah tanggal", penugasanId: "c2-p-date" })).toMatchObject({
            ok: false, error: expect.stringContaining("bukan 2026-12-13"),
          });
          expect(await arkaRow(db, "c1-user-5", "2026-12-13")).toBeUndefined();

          const offIn = await clockIn({ modeKerja: "wfh", catatan: "Kegiatan hari Minggu", penugasanId: "c2-p-valid" });
          expect(offIn).toMatchObject({
            ok: true,
            data: { workDate: "2026-12-13", status: "hadir", keterlambatanMenit: 0, outsideSchedule: true, penugasanId: "c2-p-valid" },
          });
          expect(await snapshotOf(db, "c1-user-5", "2026-12-13")).toMatchObject({ state: "off", startsAt: null });

          const openStatus = await getTodayClockStatus();
          expect(openStatus?.managed).toMatchObject({ outsideSchedule: true, canClockIn: false, canClockOut: true });
          expect(openStatus?.managed?.linkedPenugasan?.id).toBe("c2-p-valid");

          // Pembatalan Penugasan setelah clock tidak menghapus atau memblokir absensi.
          await db.update(schema.pengajuanPenugasan)
            .set({ status: "dibatalkan" })
            .where(eq(schema.pengajuanPenugasan.id, "c2-p-valid"));
          at("2026-12-13T07:00:00.000Z"); // 14:00 WIB
          expect(await clockOut({ catatan: "Selesai" })).toMatchObject({ ok: true });
          const offRow = await arkaRow(db, "c1-user-5", "2026-12-13");
          expect(offRow).toMatchObject({ penugasanId: "c2-p-valid", status: "hadir", keterlambatanMenit: 0 });
          expect(offRow?.jamMasuk?.toISOString()).toBe("2026-12-13T03:00:00.000Z");
          expect(offRow?.jamPulang?.toISOString()).toBe("2026-12-13T07:00:00.000Z");

          const effective = await resolveEffectiveAttendance("c1-user-5", "2026-12-13", { executor: db as never });
          expect(effective).toMatchObject({ outsideSchedule: true, penugasanId: "c2-p-valid", lateMinutes: 0, status: "hadir" });

          const audit = await db.select().from(schema.auditLog)
            .where(and(eq(schema.auditLog.aksi, "ABSENSI_CLOCK_IN"), eq(schema.auditLog.userId, "c1-user-5")));
          expect(audit).toHaveLength(1);
          expect(audit[0]?.detail).toMatchObject({ outsideSchedule: true, penugasanId: "c2-p-valid" });

          // Modul Penugasan menampilkan absensi terhubung.
          const listed = await listPengajuanPenugasan();
          const linkedRow = listed.rows.find((r) => r.id === "c2-p-valid");
          expect(linkedRow?.absensi).toMatchObject({ modeKerja: "wfh" });
          expect(linkedRow?.absensi?.jamPulang?.toISOString()).toBe("2026-12-13T07:00:00.000Z");
          expect(listed.rows.find((r) => r.id === "c2-p-date")?.absensi).toBeNull();

          // ── Alur 2b: sesi di luar jadwal melewati tengah malam ──
          await insertPenugasan(db, { id: "c2-p-night", userId: "c1-user-7", tanggal: "2026-12-13", jamMulai: "20:00", jamSelesai: "23:30" });
          as("c1-user-7");
          at("2026-12-13T13:00:00.000Z"); // 20:00 WIB
          expect(await clockIn({ modeKerja: "dinas_luar", catatan: "Jaga malam", penugasanId: "c2-p-night" })).toMatchObject({ ok: true });
          at("2026-12-13T17:30:00.000Z"); // 00:30 WIB 2026-12-14
          const nextDayStatus = await getTodayClockStatus();
          expect(nextDayStatus?.managed).toMatchObject({ workDate: "2026-12-13", calendarDate: "2026-12-14", canClockOut: true });
          expect(await clockOut({})).toMatchObject({ ok: true });
          const nightRow = await arkaRow(db, "c1-user-7", "2026-12-13");
          expect(nightRow?.jamPulang?.toISOString()).toBe("2026-12-13T17:30:00.000Z");
          expect(await arkaRow(db, "c1-user-7", "2026-12-14")).toBeUndefined();

          // ── Alur 2c: hari libur grup + Penugasan ──
          await db.insert(schema.attendanceGroupHolidays).values({
            groupId: "c1-group", workDate: "2026-12-15", kind: "off", label: "Libur Sintetis",
          });
          await insertPenugasan(db, { id: "c2-p-holiday", userId: "c1-user-6", tanggal: "2026-12-15", jamMulai: "09:00", jamSelesai: "12:00" });
          as("c1-user-6");
          at("2026-12-15T02:00:00.000Z"); // 09:00 WIB
          expect(await clockIn({ modeKerja: "wfh", catatan: "Libur" })).toMatchObject({
            ok: false, error: expect.stringContaining("Hari libur: Libur Sintetis."),
          });
          expect(await clockIn({ modeKerja: "wfh", catatan: "Libur", penugasanId: "c2-p-holiday" })).toMatchObject({
            ok: true, data: { workDate: "2026-12-15", outsideSchedule: true },
          });

          // ── Race: dua Clock In paralel di luar jadwal menghasilkan satu sesi ──
          await insertPenugasan(db, { id: "c2-p-race", userId: "c1-user-8", tanggal: "2026-12-13", jamMulai: "09:00", jamSelesai: "11:00" });
          as("c1-user-8");
          at("2026-12-13T02:00:00.000Z");
          const results = await Promise.all([
            clockIn({ modeKerja: "wfh", catatan: "Race A", penugasanId: "c2-p-race" }),
            clockIn({ modeKerja: "wfh", catatan: "Race B", penugasanId: "c2-p-race" }),
          ]);
          expect(results.filter((r) => r.ok)).toHaveLength(1);
          const raceRows = await db.select().from(schema.absensiKaryawan)
            .where(and(eq(schema.absensiKaryawan.userId, "c1-user-8"), eq(schema.absensiKaryawan.tanggal, "2026-12-13")));
          expect(raceRows).toHaveLength(1);
        } finally {
          await pool.end();
        }
      });
    },
    180000,
  );

  it(
    "keeps Penugasan sessions separate from the daily session and prefers them in the list",
    async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      at("2026-12-11T00:00:00.000Z");
      await withFixture(async (_client, config) => {
        const pool = new Pool({ ...(config as Record<string, never>), max: 6 });
        const db = drizzle(pool, { schema });
        holder.db = db;
        try {
          await setupFixedSchedule(db, ["c1-user-3", "c1-user-4", "c1-user-5"]);

          // ── Hari terjadwal Jumat 2026-12-11: shift 09–16, Penugasan 19–21 ──
          await insertPenugasan(db, {
            id: "c2-sep-eve", userId: "c1-user-3", tanggal: "2026-12-11",
            jamMulai: "19:00", jamSelesai: "21:00",
          });

          as("c1-user-3");
          at("2026-12-11T02:30:00.000Z"); // 09:30 WIB

          // Sebelum jendela Clock In Penugasan dibuka (18:00 WIB).
          expect(
            await clockInPenugasan({ penugasanId: "c2-sep-eve", modeKerja: "wfh", catatan: "Sesi sore" }),
          ).toMatchObject({ ok: false, error: expect.stringContaining("Clock In Penugasan dibuka pukul 18:00") });

          // Sesi harian reguler berjalan lebih dulu.
          expect(await clockIn({ modeKerja: "wfh", catatan: "Kerja rumah" })).toMatchObject({ ok: true });

          // Status harian terbuka memblokir mulai sesi Penugasan.
          at("2026-12-11T11:30:00.000Z"); // 18:30 WIB, jendela Penugasan sudah buka
          expect(
            await clockInPenugasan({ penugasanId: "c2-sep-eve", modeKerja: "wfh", catatan: "Sesi sore" }),
          ).toMatchObject({ ok: false, error: expect.stringContaining("Clock Out sesi absensi harian") });

          // Tutup sesi harian, lalu mulai sesi Penugasan terpisah.
          expect(await clockOut({})).toMatchObject({ ok: true });
          const sepIn = await clockInPenugasan({
            penugasanId: "c2-sep-eve", modeKerja: "wfh", catatan: "Sesi sore",
          });
          expect(sepIn).toMatchObject({
            ok: true,
            data: { penugasanId: "c2-sep-eve", workDate: "2026-12-11" },
          });

          // Sesi reguler di absensi_karyawan tidak terganggu.
          const dailyRow = await arkaRow(db, "c1-user-3", "2026-12-11");
          expect(dailyRow?.penugasanId).toBeNull();
          expect(dailyRow?.jamPulang?.toISOString()).toBe("2026-12-11T11:30:00.000Z");

          // Satu sesi terbuka memblokir Clock In harian hari berikutnya.
          at("2026-12-12T00:55:00.000Z"); // 07:55 WIB Sabtu
          expect(await clockIn({ modeKerja: "wfh", catatan: "Weekend" })).toMatchObject({
            ok: false, error: expect.stringContaining("Clock Out sesi Penugasan"),
          });
          const blockedStatus = await getTodayClockStatus();
          expect(blockedStatus?.managed?.canClockIn).toBe(false);

          // Clock Out Penugasan tanpa tenggat, meski sudah lewat hari.
          at("2026-12-12T01:30:00.000Z");
          expect(await clockOutPenugasan({ penugasanId: "c2-sep-eve", catatan: "Selesai" })).toMatchObject({
            ok: true, data: { penugasanId: "c2-sep-eve" },
          });
          const sessionRows = await penugasanSessionsOf(db, "c2-sep-eve");
          expect(sessionRows).toHaveLength(1);
          expect(sessionRows[0]?.modeKerja).toBe("wfh");
          expect(sessionRows[0]?.jamPulang?.toISOString()).toBe("2026-12-12T01:30:00.000Z");

          // Setelah Clock Out Penugasan, Clock In harian kembali bisa.
          expect(await clockIn({ modeKerja: "wfh", catatan: "Weekend" })).toMatchObject({ ok: true });

          // Clock Out ulang pada penugasan yang sudah ditutup ditolak.
          expect(await clockOutPenugasan({ penugasanId: "c2-sep-eve" })).toMatchObject({
            ok: false, error: expect.stringContaining("Tidak ada sesi Penugasan terbuka"),
          });

          // Daftar Penugasan menampilkan jam dari sesi terpisah, bukan absensi harian.
          const listed = await listPengajuanPenugasan();
          const sepRow = listed.rows.find((r) => r.id === "c2-sep-eve");
          expect(sepRow?.absensi).toMatchObject({ modeKerja: "wfh", sumber: "sesi_penugasan" });
          expect(sepRow?.absensi?.jamMasuk?.toISOString()).toBe("2026-12-11T11:30:00.000Z");
          expect(sepRow?.absensi?.jamPulang?.toISOString()).toBe("2026-12-12T01:30:00.000Z");

          // Alur kartu: shift reguler selesai, lalu Penugasan masuk dan pulang di hari yang sama.
          await insertPenugasan(db, {
            id: "c2-sep-same-day", userId: "c1-user-5", tanggal: "2026-12-11",
            jamMulai: "19:00", jamSelesai: "21:00",
          });
          as("c1-user-5");
          at("2026-12-11T02:00:00.000Z"); // 09:00 WIB
          expect(await clockIn({ modeKerja: "wfh", catatan: "Shift reguler" })).toMatchObject({ ok: true });
          at("2026-12-11T09:00:00.000Z"); // 16:00 WIB
          expect(await clockOut({})).toMatchObject({ ok: true });
          const regularBefore = await arkaRow(db, "c1-user-5", "2026-12-11");
          expect(regularBefore).toMatchObject({
            penugasanId: null,
            jamMasuk: new Date("2026-12-11T02:00:00.000Z"),
            jamPulang: new Date("2026-12-11T09:00:00.000Z"),
          });

          at("2026-12-11T12:00:00.000Z"); // 19:00 WIB
          const readSession = async () => {
            const status = await getTodayClockStatus();
            return status?.managed?.penugasanSessions.find(({ penugasan }) => penugasan.id === "c2-sep-same-day");
          };
          expect(await readSession()).toMatchObject({ canClockIn: true, canClockOut: false });
          expect(await clockInPenugasan({
            penugasanId: "c2-sep-same-day", modeKerja: "wfh", catatan: "Sesi malam",
          })).toMatchObject({ ok: true });
          expect(await readSession()).toMatchObject({ canClockIn: false, canClockOut: true });

          at("2026-12-11T14:00:00.000Z"); // 21:00 WIB
          expect(await clockOutPenugasan({ penugasanId: "c2-sep-same-day" })).toMatchObject({ ok: true });
          expect(await readSession()).toMatchObject({ canClockIn: false, canClockOut: false });
          expect(await arkaRow(db, "c1-user-5", "2026-12-11")).toEqual(regularBefore);
          expect(await penugasanSessionsOf(db, "c2-sep-same-day")).toMatchObject([{
            userId: "c1-user-5",
            workDate: "2026-12-11",
            jamMasuk: new Date("2026-12-11T12:00:00.000Z"),
            jamPulang: new Date("2026-12-11T14:00:00.000Z"),
          }]);

          // ── Guard: Penugasan dibatalkan dan milik orang lain ──
          await insertPenugasan(db, {
            id: "c2-sep-cancel", userId: "c1-user-4", tanggal: "2026-12-11",
            jamMulai: "19:00", jamSelesai: "21:00", status: "dibatalkan",
          });
          as("c1-user-4");
          at("2026-12-11T12:00:00.000Z"); // 19:00 WIB
          expect(
            await clockInPenugasan({ penugasanId: "c2-sep-cancel", modeKerja: "wfh", catatan: "Batal" }),
          ).toMatchObject({ ok: false, error: expect.stringContaining("dibatalkan") });
          as("c1-user-5");
          expect(
            await clockInPenugasan({ penugasanId: "c2-sep-eve", modeKerja: "wfh", catatan: "Milik orang lain" }),
          ).toMatchObject({ ok: false, error: "Penugasan tidak ditemukan." });

          // ── Race: dua Clock In Penugasan paralel menghasilkan satu sesi ──
          await insertPenugasan(db, {
            id: "c2-sep-race", userId: "c1-user-4", tanggal: "2026-12-11",
            jamMulai: "19:00", jamSelesai: "22:00",
          });
          as("c1-user-4");
          at("2026-12-11T12:30:00.000Z"); // 19:30 WIB
          const raceResults = await Promise.all([
            clockInPenugasan({ penugasanId: "c2-sep-race", modeKerja: "wfh", catatan: "Race A" }),
            clockInPenugasan({ penugasanId: "c2-sep-race", modeKerja: "wfh", catatan: "Race B" }),
          ]);
          expect(raceResults.filter((r) => r.ok)).toHaveLength(1);
          expect(await penugasanSessionsOf(db, "c2-sep-race")).toHaveLength(1);
        } finally {
          await pool.end();
        }
      });
    },
    180000,
  );
});
