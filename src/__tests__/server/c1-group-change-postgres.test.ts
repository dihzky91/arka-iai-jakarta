// @vitest-environment node

import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
vi.mock("@/server/lib/dashboard-revalidate", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({ revalidateDashboardTag: vi.fn() }));

import {
  commitAttendanceGroupChange,
  discardAttendanceGroupVersionDraft,
  previewAttendanceGroupChange,
  publishAttendanceGroupVersion,
  saveAttendanceGroupVersionDraft,
} from "@/server/actions/attendance-management";
import { ensureAttendanceDaySnapshot, resolveAttendanceSchedule } from "@/server/lib/attendance-schedule";
import { buildGroupVersionPublishPlan } from "@/server/lib/attendance-group-plans";
import { ScheduleChangeStaleError } from "@/server/lib/attendance-schedule-change";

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

async function saveTrialDraft() {
  const draft = await saveAttendanceGroupVersionDraft({
    groupId: "c1-group",
    effectiveFrom: EFFECTIVE,
    scheduleType: "fixed",
    allowedModes: ["wfh"],
    requireWfoGps: false,
    respectNationalHoliday: true,
    respectCollectiveLeave: true,
    locationIds: [],
    fixedWeekdays: [1, 2, 3, 4, 5, 6, 7].map((isoWeekday) => ({
      isoWeekday,
      shiftVersionId: "c1-we-v1",
    })),
    trial: true,
  });
  if (!draft.ok) throw new Error(draft.error);
  return draft.versionId;
}

async function publishedVersionIds(db: ReturnType<typeof makeDb>["db"]) {
  const rows = await db
    .select({ id: schema.attendanceGroupVersions.id })
    .from(schema.attendanceGroupVersions)
    .where(
      and(
        eq(schema.attendanceGroupVersions.groupId, "c1-group"),
        eq(schema.attendanceGroupVersions.effectiveFrom, EFFECTIVE),
        eq(schema.attendanceGroupVersions.state, "published"),
      ),
    );
  return rows.map((row) => row.id);
}

describe.skipIf(!hasFixture)("C1-R01 group-level Smart Validation", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T03:00:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  it(
    "publishes a same-date version effective today and supersedes the previous published version",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db } = makeDb(config);
        holder.db = db;
        try {
          await seedGroupFor2026(db);
          await db.transaction((tx) => ensureAttendanceDaySnapshot(USER, EFFECTIVE, tx as never, new Date()));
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
          expect(byId.get("c1-group-old")).toBe("superseded");
          expect(await publishAttendanceGroupVersion({ versionId: "c1-group-old" }))
            .toMatchObject({ ok: false, code: "SCHEDULE_CONFLICT" });
          expect(await resolveAttendanceSchedule(USER, EFFECTIVE, { executor: db as never }))
            .toMatchObject({ fromSnapshot: true, groupVersionId: "c1-group-old", endTime: "16:00" });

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
    "keeps an existing draft publishable after a separate trial preview is cancelled",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db } = makeDb(config);
        holder.db = db;
        try {
          await seedGroupFor2026(db);
          const trial = await saveAttendanceGroupVersionDraft({
            groupId: "c1-group",
            effectiveFrom: "2026-12-20",
            scheduleType: "fixed",
            allowedModes: ["wfh"],
            requireWfoGps: false,
            respectNationalHoliday: true,
            respectCollectiveLeave: true,
            locationIds: [],
            fixedWeekdays: [1, 2, 3, 4, 5, 6, 7].map((isoWeekday) => ({
              isoWeekday,
              shiftVersionId: null,
            })),
            trial: true,
          });
          if (!trial.ok) throw new Error(trial.error);
          expect(trial.versionId).not.toBe("c1-group-new");
          // Pratinjau lalu dibatalkan: tidak ada commit.
          expect(
            await previewAttendanceGroupChange({
              kind: "group_version_publish",
              versionId: trial.versionId,
              reason: "Percobaan edit",
            }),
          ).toMatchObject({ ok: true });

          // Draf biasa tidak boleh terbuang, sekalipun milik pemanggil.
          await db
            .update(schema.attendanceGroupVersions)
            .set({ createdBy: holder.session.user.id })
            .where(eq(schema.attendanceGroupVersions.id, "c1-group-new"));
          expect(
            await discardAttendanceGroupVersionDraft("c1-group-new"),
          ).toMatchObject({ ok: false });
          expect(
            await discardAttendanceGroupVersionDraft(trial.versionId),
          ).toEqual({ ok: true });
          expect(
            await db
              .select()
              .from(schema.attendanceFixedWeekdays)
              .where(
                eq(schema.attendanceFixedWeekdays.groupVersionId, trial.versionId),
              ),
          ).toEqual([]);

          expect(
            await publishAttendanceGroupVersion({
              versionId: "c1-group-new",
              reason: "Terbitkan draf lama",
            }),
          ).toMatchObject({ ok: true });
          expect(
            await discardAttendanceGroupVersionDraft("c1-group-new"),
          ).toMatchObject({ ok: false });
          const [old] = await db
            .select()
            .from(schema.attendanceGroupVersions)
            .where(eq(schema.attendanceGroupVersions.id, "c1-group-new"));
          expect(old).toMatchObject({
            state: "published",
            effectiveFrom: EFFECTIVE,
            allowedModes: ["wfo", "wfh", "dinas_luar"],
          });
          const days = await db
            .select()
            .from(schema.attendanceFixedWeekdays)
            .where(eq(schema.attendanceFixedWeekdays.groupVersionId, "c1-group-new"));
          expect(days.map((day) => day.shiftVersionId)).toEqual(
            Array(7).fill("c1-we-v1"),
          );
        } finally {
          await pool.end();
        }
      });
    },
    120000,
  );

  it.each(["publish", "discard"] as const)(
    "serializes discard and publish of one trial draft when %s locks first",
    async (first) => {
      await withFixture(async (_client, config) => {
        const { pool, db } = makeDb(config);
        holder.db = db;
        const blocker = await pool.connect();
        try {
          await seedGroupFor2026(db);
          const versionId = await saveTrialDraft();
          const preview = await previewAttendanceGroupChange({
            kind: "group_version_publish",
            versionId,
            reason: "Uji konkurensi",
          });
          if (!preview.ok) throw new Error(preview.error);
          const publish = () =>
            commitAttendanceGroupChange({
              kind: "group_version_publish",
              versionId,
              reason: "Uji konkurensi",
              previewToken: preview.data.token,
              confirmed: true,
            });
          const discard = () => discardAttendanceGroupVersionDraft(versionId);
          const lockWaiters = async (count: number) => {
            await vi.waitFor(
              async () => {
                const { rows } = await blocker.query(
                  "select count(*)::int as count from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
                );
                expect(rows[0].count).toBe(count);
              },
              { timeout: 15000, interval: 50 },
            );
          };

          // Tahan pemegang lock grup di langkah sesudahnya: penerbitan pada lock
          // hari kerja, penghapusan pada penulisan audit.
          await blocker.query("begin");
          await blocker.query(
            first === "publish"
              ? `select pg_advisory_xact_lock(hashtext('arka-attendance-day'), hashtext('${USER}:${EFFECTIVE}'))`
              : "lock table audit_log in share mode",
          );
          const winner = first === "publish" ? publish() : discard();
          await lockWaiters(1);
          const loser = first === "publish" ? discard() : publish();
          await lockWaiters(2);
          await blocker.query("commit");

          expect(await winner).toMatchObject({ ok: true });
          expect(await loser).toMatchObject(
            first === "publish"
              ? { ok: false }
              : { ok: false, code: "PREVIEW_STALE" },
          );
          expect(await publishedVersionIds(db)).toEqual([
            first === "publish" ? versionId : "c1-group-old",
          ]);
        } finally {
          blocker.release();
          await pool.end();
        }
      });
    },
    120000,
  );

  it(
    "rolls back the supersede when the draft vanishes before it is published",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db } = makeDb(config);
        holder.db = db;
        try {
          await seedGroupFor2026(db);
          const versionId = await saveTrialDraft();
          const built = await buildGroupVersionPublishPlan(db as never, {
            versionId,
            now: new Date(),
          });
          if (!built.ok) throw new Error(built.error);
          await discardAttendanceGroupVersionDraft(versionId);

          await expect(
            db.transaction((tx) =>
              built.plan.apply(tx, holder.session.user.id, new Date()),
            ),
          ).rejects.toBeInstanceOf(ScheduleChangeStaleError);
          expect(await publishedVersionIds(db)).toEqual(["c1-group-old"]);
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

          expect(await publishAttendanceGroupVersion({
            versionId: "c1-group-new", reason: "Konfirmasi dengan token salah",
            previewToken: "invalid", confirmed: true,
          })).toMatchObject({ ok: false, code: "PREVIEW_STALE" });
          const committed = await publishAttendanceGroupVersion({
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
    "rejects a stale fixed group preview when a member joins while commit waits for the group lock",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db } = makeDb(config);
        holder.db = db;
        const control = await pool.connect();
        let committing: ReturnType<typeof commitAttendanceGroupChange> | undefined;
        try {
          await seedGroupFor2026(db);
          const preview = await previewAttendanceGroupChange({
            kind: "group_version_publish",
            versionId: "c1-group-new",
            reason: "Perubahan jadwal tetap",
          });
          expect(preview).toMatchObject({ ok: true });
          if (!preview.ok) throw new Error("preview failed");

          await control.query("BEGIN");
          await control.query("SELECT id FROM attendance_groups WHERE id = 'c1-group' FOR NO KEY UPDATE");
          await control.query(
            "INSERT INTO attendance_group_memberships (id, user_id, group_id, effective_from, effective_to) VALUES ('c1-member-joined-after-preview', 'c1-user-12', 'c1-group', $1, '2026-12-31')",
            [EFFECTIVE],
          );
          committing = commitAttendanceGroupChange({
            kind: "group_version_publish",
            versionId: "c1-group-new",
            reason: "Perubahan jadwal tetap",
            previewToken: preview.data.token,
          });
          void committing.catch(() => {});
          await expect.poll(async () => {
            const { rows } = await pool.query("SELECT count(*)::int AS waiting FROM pg_locks WHERE NOT granted AND locktype IN ('tuple', 'transactionid')");
            return rows[0].waiting;
          }, { timeout: 2000 }).toBeGreaterThan(0);
          await control.query("COMMIT");
          expect(await committing).toMatchObject({ ok: false, code: "PREVIEW_STALE" });
          const [draft] = await db.select({ state: schema.attendanceGroupVersions.state })
            .from(schema.attendanceGroupVersions)
            .where(eq(schema.attendanceGroupVersions.id, "c1-group-new"));
          expect(draft?.state).toBe("draft");
        } finally {
          await control.query("ROLLBACK").catch(() => {});
          control.release();
          await committing?.catch(() => {});
          await pool.end();
        }
      });
    },
    120000,
  );
});
