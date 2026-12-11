// @vitest-environment node

import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { and, eq } from "drizzle-orm";
import { Pool } from "pg";
import * as schema from "@/server/db/schema";

const holder = vi.hoisted(() => ({
  db: undefined as unknown,
  session: { user: { id: "c1-user-13" } },
}));

vi.mock("@/server/db", () => ({
  get db() {
    return holder.db;
  },
  schema,
}));
vi.mock("@/server/actions/auth", () => ({
  requireSession: async () => holder.session,
  requireExplicitCapability: async () => holder.session,
  getAttendanceAccess: async () => ({
    userId: holder.session.user.id,
    isSuperAdmin: true,
    isActive: true,
    canManageAttendanceGroups: true,
    canViewAllAttendanceReport: true,
    canManageLegacyAbsensiConfig: true,
  }),
  requirePermission: async () => holder.session,
  requireAnyCapability: async () => holder.session,
  requireGeofenceManagement: async () => holder.session,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({ revalidateDashboardTag: vi.fn() }));

import {
  commitAttendanceGroupChange,
  previewAttendanceGroupChange,
  publishAttendanceGroupVersion,
} from "@/server/actions/attendance-management";
import { resolveAttendanceSchedule } from "@/server/lib/attendance-schedule";

const require = createRequire(import.meta.url);
const { withFixture } = require("../../../scripts/c1/fixture.cjs") as {
  withFixture: (
    run: (client: unknown, config: Record<string, unknown>) => Promise<void>,
  ) => Promise<void>;
};

const USER = "c1-user-10";
const EFFECTIVE = "2026-12-11";
const hasFixture = Boolean(process.env.C1_PG_BIN);

process.env.ATTENDANCE_PREVIEW_SECRET ??= "c1-test-secret-0123456789abcdef";

function makeDb(config: Record<string, unknown>) {
  const pool = new Pool({ ...(config as Record<string, never>), max: 4 });
  const db = drizzle(pool, { schema });
  return { pool, db };
}

async function seedGroupFor2026(
  db: ReturnType<typeof makeDb>["db"],
  options?: { oldShiftVersionId?: string; newShiftVersionId?: string },
) {
  const oldShift = options?.oldShiftVersionId ?? "c1-wd-v1";
  const newShift = options?.newShiftVersionId ?? "c1-we-v1";
  await db
    .insert(schema.attendanceGroupMemberships)
    .values({
      id: "c1-mem-2025",
      userId: USER,
      groupId: "c1-group",
      effectiveFrom: "2025-01-01",
      effectiveTo: null,
    })
    .onConflictDoNothing();
  await db
    .insert(schema.attendanceGroupVersions)
    .values([
      {
        id: "c1-group-old",
        groupId: "c1-group",
        effectiveFrom: EFFECTIVE,
        state: "published",
        scheduleType: "fixed",
        allowedModes: ["wfo", "wfh", "dinas_luar"],
        requireWfoGps: false,
        respectNationalHoliday: true,
        respectCollectiveLeave: true,
        publishedAt: new Date("2026-12-01T00:00:00.000Z"),
      },
      {
        id: "c1-group-new",
        groupId: "c1-group",
        effectiveFrom: EFFECTIVE,
        state: "draft",
        scheduleType: "fixed",
        allowedModes: ["wfo", "wfh", "dinas_luar"],
        requireWfoGps: false,
        respectNationalHoliday: true,
        respectCollectiveLeave: true,
      },
    ])
    .onConflictDoNothing();
  await db
    .insert(schema.attendanceFixedWeekdays)
    .values([
      ...[1, 2, 3, 4, 5, 6, 7].map((isoWeekday) => ({
        groupVersionId: "c1-group-old",
        isoWeekday,
        shiftVersionId: oldShift,
      })),
      ...[1, 2, 3, 4, 5, 6, 7].map((isoWeekday) => ({
        groupVersionId: "c1-group-new",
        isoWeekday,
        shiftVersionId: newShift,
      })),
    ])
    .onConflictDoNothing();
}

describe.skipIf(!hasFixture)("C1-R01 group-level Smart Validation", () => {
  it(
    "publishes a same-date version effective today and supersedes the previous published version",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db } = makeDb(config);
        holder.db = db;
        try {
          await seedGroupFor2026(db);
          const result = await publishAttendanceGroupVersion({
            versionId: "c1-group-new",
            reason: "Publish sekarang (supersede)",
          });
          expect(result).toMatchObject({ ok: true });
          const rows = await db
            .select({ id: schema.attendanceGroupVersions.id, state: schema.attendanceGroupVersions.state })
            .from(schema.attendanceGroupVersions)
            .where(
              and(
                eq(schema.attendanceGroupVersions.groupId, "c1-group"),
                eq(schema.attendanceGroupVersions.effectiveFrom, EFFECTIVE),
              ),
            );
          const byId = new Map(rows.map((row) => [row.id, row.state]));
          expect(byId.get("c1-group-new")).toBe("published");
          expect(byId.get("c1-group-old")).toBe("draft");

          const live = await resolveAttendanceSchedule(USER, EFFECTIVE, {
            executor: db as never,
            purpose: "live",
          });
          expect(live.state).toBe("scheduled");
          expect(live.startTime).toBe("08:00");
          expect(live.endTime).toBe("17:00");
        } finally {
          await pool.end();
        }
      });
    },
    120000,
  );

  it(
    "requires explicit confirmation when a group change makes new checkout <= actual clock-in",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db } = makeDb(config);
        holder.db = db;
        try {
          await db
            .insert(schema.attendanceShifts)
            .values({ id: "c1-early", code: "C1_EARLY", name: "Early" })
            .onConflictDoNothing();
          await db
            .insert(schema.attendanceShiftVersions)
            .values({
              id: "c1-early-v1",
              shiftId: "c1-early",
              version: 1,
              startTime: "06:00",
              endTime: "08:00",
              endDayOffset: 0,
            })
            .onConflictDoNothing();
          await seedGroupFor2026(db, { newShiftVersionId: "c1-early-v1" });
          await db.insert(schema.absensiKaryawan).values({
            id: "c1-open-session",
            userId: USER,
            tanggal: EFFECTIVE,
            jamMasuk: new Date("2026-12-11T03:00:00.000Z"), // 10:00 WIB
            status: "hadir",
            sumber: "arka",
          });

          const auto = await publishAttendanceGroupVersion({
            versionId: "c1-group-new",
            reason: "Publish dengan sesi terbuka",
          });
          expect(auto).toMatchObject({ ok: false, code: "CONFIRMATION_REQUIRED" });
          const preview = (auto as { preview?: { token: string } }).preview;
          expect(preview?.token).toBeTruthy();

          const committed = await commitAttendanceGroupChange({
            kind: "group_version_publish",
            versionId: "c1-group-new",
            reason: "Publish dengan sesi terbuka dikonfirmasi",
            previewToken: preview!.token,
            confirmed: true,
          });
          expect(committed).toMatchObject({ ok: true });
        } finally {
          await pool.end();
        }
      });
    },
    120000,
  );

  it(
    "rejects a stale membership preview when attendance data changes before commit",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db } = makeDb(config);
        holder.db = db;
        try {
          await seedGroupFor2026(db);
          const preview = await previewAttendanceGroupChange({
            kind: "membership_assign",
            userId: "c1-user-12",
            groupId: "c1-group",
            effectiveFrom: "2026-12-14",
            effectiveTo: "2026-12-31",
            reason: "Assign anggota baru",
          });
          expect(preview).toMatchObject({ ok: true });
          if (!preview.ok) throw new Error("preview failed");

          await db.insert(schema.attendanceScheduleOverrides).values({
            userId: "c1-user-12",
            workDate: "2026-12-14",
            kind: "off",
          });

          const committed = await commitAttendanceGroupChange({
            kind: "membership_assign",
            userId: "c1-user-12",
            groupId: "c1-group",
            effectiveFrom: "2026-12-14",
            effectiveTo: "2026-12-31",
            reason: "Assign anggota baru",
            previewToken: preview.data.token,
          });
          expect(committed).toMatchObject({ ok: false, code: "PREVIEW_STALE" });
        } finally {
          await pool.end();
        }
      });
    },
    120000,
  );
});
