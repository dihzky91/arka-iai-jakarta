// @vitest-environment node

import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/server/db/schema";

const holder = vi.hoisted(() => ({
  db: undefined as unknown,
  session: { user: { id: "c1-user-2" } },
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
    isEmployee: true,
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
vi.mock("@/server/lib/dashboard-revalidate", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({ revalidateDashboardTag: vi.fn() }));

import { clockIn, clockOut } from "@/server/actions/absensi-clock";
import {
  commitScheduleOverrideInTx,
  previewScheduleOverride,
  type ScheduleOverrideIntent,
} from "@/server/lib/attendance-schedule-override";

const require = createRequire(import.meta.url);
const { withFixture } = require("../../../scripts/c1/fixture.cjs") as {
  withFixture: (
    run: (client: unknown, config: Record<string, unknown>) => Promise<void>,
  ) => Promise<void>;
};

const ACTOR = "c1-user-13";
const USER = "c1-user-2";
const WORK_DATE = "2026-12-11";
const NOW = new Date("2026-12-11T01:00:00.000Z");

process.env.ATTENDANCE_PREVIEW_SECRET ??= "c1-test-secret-0123456789abcdef";

const hasFixture = Boolean(process.env.C1_PG_BIN);

afterEach(() => {
  vi.useRealTimers();
});

function makeDb(config: Record<string, unknown>) {
  const pool = new Pool({ ...(config as Record<string, never>), max: 6 });
  const db = drizzle(pool, { schema });
  return { pool, db };
}

async function setupEarlierSchedule(db: ReturnType<typeof makeDb>["db"], userId: string) {
  await db
    .insert(schema.attendanceGroupVersions)
    .values({
      id: "c1-group-v0",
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
        groupVersionId: "c1-group-v0",
        isoWeekday,
        shiftVersionId: isoWeekday <= 5 ? "c1-wd-v1" : "c1-we-v1",
      })),
    )
    .onConflictDoNothing();
  await db
    .insert(schema.attendanceGroupMemberships)
    .values({
      id: "c1-mem-2025",
      userId,
      groupId: "c1-group",
      effectiveFrom: "2025-01-01",
      effectiveTo: null,
    })
    .onConflictDoNothing();
}

function makeEditRun(
  db: ReturnType<typeof makeDb>["db"],
  intent: ScheduleOverrideIntent,
  token: string,
) {
  return db.transaction((tx) =>
    commitScheduleOverrideInTx({
      tx: tx as never,
      actorUserId: ACTOR,
      token,
      intent,
      confirmed: true,
      now: NOW,
    }),
  );
}

function assertNoDeadlock(
  clockSettled: PromiseSettledResult<unknown>,
  editSettled: PromiseSettledResult<unknown>,
) {
  // Tidak boleh ada rejection generik akibat 40P01/deadlock.
  expect(clockSettled.status).toBe("fulfilled");
  expect(editSettled.status).toBe("fulfilled");
  if (editSettled.status === "fulfilled" && !(editSettled.value as { ok?: boolean }).ok) {
    expect(["PREVIEW_STALE", "CONFIRMATION_REQUIRED", "SCHEDULE_CONFLICT"]).toContain(
      (editSettled.value as { code?: string }).code,
    );
  }
  const clockOk =
    clockSettled.status === "fulfilled" &&
    (clockSettled.value as { ok?: boolean }).ok === true;
  const editOk =
    editSettled.status === "fulfilled" &&
    (editSettled.value as { ok?: boolean }).ok === true;
  expect(clockOk || editOk).toBe(true);
}

describe.skipIf(!hasFixture)("C1-R03 actual writer concurrency", () => {
  it(
    "serializes clock-in and schedule edit without 40P01 using real action writers",
    async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-11T01:00:00.000Z"));
      await withFixture(async (_client, config) => {
        const { pool, db } = makeDb(config);
        holder.db = db;
        holder.session = { user: { id: USER } };
        const control = await pool.connect();
        try {
          await setupEarlierSchedule(db, USER);
          const intent: ScheduleOverrideIntent = {
            mode: "off",
            userIds: [USER],
            workDate: WORK_DATE,
            reason: "Edit bersamaan clock-in",
          };
          const preview = await previewScheduleOverride({
            actorUserId: ACTOR,
            intent,
            executor: db as never,
            now: NOW,
          });
          if (!preview.ok) throw new Error(preview.error);

          // Barrier deterministik pada row user: kedua writer aplikasi nyata
          // (clock-in action + override commit) memblokir sebelum day lock.
          await control.query("begin");
          await control.query("select 1 from users where id = $1 for update", [USER]);
          const clockPromise = clockIn({ modeKerja: "wfh", catatan: "Uji konkurensi" });
          const editPromise = makeEditRun(db, intent, preview.data.token);
          await new Promise((resolve) => setTimeout(resolve, 300));
          await control.query("commit");

          const [clockSettled, editSettled] = await Promise.allSettled([
            clockPromise,
            editPromise,
          ]);
          assertNoDeadlock(clockSettled, editSettled);
        } finally {
          control.release();
          await pool.end();
        }
      });
    },
    120000,
  );

  it(
    "serializes clock-out and schedule edit without 40P01 using real action writers",
    async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-11T01:00:00.000Z"));
      await withFixture(async (_client, config) => {
        const { pool, db } = makeDb(config);
        holder.db = db;
        holder.session = { user: { id: USER } };
        const control = await pool.connect();
        try {
          await setupEarlierSchedule(db, USER);
          const clockInResult = await clockIn({
            modeKerja: "wfh",
            catatan: "Persiapan clock-out konkurensi",
          });
          expect(clockInResult).toMatchObject({ ok: true });

          const intent: ScheduleOverrideIntent = {
            mode: "off",
            userIds: [USER],
            workDate: WORK_DATE,
            reason: "Edit bersamaan clock-out",
          };
          const preview = await previewScheduleOverride({
            actorUserId: ACTOR,
            intent,
            executor: db as never,
            now: NOW,
          });
          if (!preview.ok) throw new Error(preview.error);

          await control.query("begin");
          await control.query("select 1 from users where id = $1 for update", [USER]);
          const clockPromise = clockOut({});
          const editPromise = makeEditRun(db, intent, preview.data.token);
          await new Promise((resolve) => setTimeout(resolve, 300));
          await control.query("commit");

          const [clockSettled, editSettled] = await Promise.allSettled([
            clockPromise,
            editPromise,
          ]);
          assertNoDeadlock(clockSettled, editSettled);
        } finally {
          control.release();
          await pool.end();
        }
      });
    },
    120000,
  );
});
