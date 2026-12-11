// @vitest-environment node

import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { and, desc, eq } from "drizzle-orm";
import { Pool } from "pg";
import * as schema from "@/server/db/schema";
import {
  acquireAttendanceDayLock,
  resolveAttendanceSchedule,
  resolveAttendanceScheduleBatch,
} from "@/server/lib/attendance-schedule";
import type { ScheduleExecutor } from "@/server/lib/attendance-schedule";
import {
  commitScheduleOverrideInTx,
  previewScheduleOverride,
  type ScheduleOverrideIntent,
} from "@/server/lib/attendance-schedule-override";
import { getIsoWeekdayForJakartaDate } from "@/lib/absensi-utils";
import { addDaysToIsoDate } from "@/lib/utils";
import {
  SEED_DEFAULT_TEMPLATE_CODES,
  SEED_DEFAULT_TEMPLATE_IDS,
  seedDefaultAttendanceTemplate,
} from "../../../scripts/seed-attendance-management";

const require = createRequire(import.meta.url);
const { withFixture } = require("../../../scripts/c1/fixture.cjs") as {
  withFixture: (
    run: (
      client: unknown,
      config: Record<string, unknown>,
    ) => Promise<void>,
  ) => Promise<void>;
};

const ACTOR = "c1-user-13";
const USERS = Array.from({ length: 13 }, (_, i) => `c1-user-${i + 1}`);
const START = "2030-01-01";
const DAY_COUNT = 60;
const NOW = new Date("2026-12-11T00:00:00.000Z");

// Fixture/CI harus menyediakan signing secret yang valid (≥16 karakter).
process.env.ATTENDANCE_PREVIEW_SECRET ??= "c1-test-secret-0123456789abcdef";

const hasFixture = Boolean(process.env.C1_PG_BIN);

function buildDates(): string[] {
  const dates: string[] = [];
  let cursor = START;
  for (let i = 0; i < DAY_COUNT; i += 1) {
    dates.push(cursor);
    cursor = addDaysToIsoDate(cursor, 1);
  }
  return dates;
}

function expectedSchedule(userId: string, workDate: string) {
  if (userId === "c1-user-1" && workDate === "2030-01-04") {
    return {
      state: "off" as const,
      scheduleSource: "override" as const,
      startTime: null,
      endTime: null,
      endDayOffset: null,
    };
  }
  if (userId === "c1-user-1" && workDate === "2030-01-05") {
    return {
      state: "scheduled" as const,
      scheduleSource: "override" as const,
      startTime: "22:00",
      endTime: "06:00",
      endDayOffset: 1 as const,
    };
  }
  const weekday = getIsoWeekdayForJakartaDate(workDate);
  return weekday <= 5
    ? {
        state: "scheduled" as const,
        scheduleSource: "fixed" as const,
        startTime: "09:00",
        endTime: "16:00",
        endDayOffset: 0 as const,
      }
    : {
        state: "scheduled" as const,
        scheduleSource: "fixed" as const,
        startTime: "08:00",
        endTime: "17:00",
        endDayOffset: 0 as const,
      };
}

function makeDb(config: Record<string, unknown>) {
  const pool = new Pool({ ...(config as Record<string, never>), max: 4 });
  const db = drizzle(pool, { schema });
  const executor = db as unknown as ScheduleExecutor;
  return { pool, db, executor };
}

type TestDb = ReturnType<typeof makeDb>["db"];

async function runCommit(
  db: TestDb,
  intent: ScheduleOverrideIntent,
  token: string,
  confirmed?: boolean,
) {
  return db.transaction((tx) =>
    commitScheduleOverrideInTx({
      tx: tx as never,
      actorUserId: ACTOR,
      token,
      intent,
      confirmed,
      now: NOW,
    }),
  );
}

describe.skipIf(!hasFixture)("C1 attendance on PostgreSQL 18 fixture", () => {
  it(
    "golden parity 13 users x 60 dates against independent expectation, single vs batch, and constant query count",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db, executor } = makeDb(config);
        try {
          const dates = buildDates();

          let selectCount = 0;
          const countedExecutor = {
            select: (arg?: unknown) => {
              selectCount += 1;
              return (db.select as unknown as (a?: unknown) => unknown)(arg);
            },
          } as unknown as ScheduleExecutor;

          const batch = await resolveAttendanceScheduleBatch({
            userIds: USERS,
            dates,
            now: NOW,
            executor: countedExecutor,
          });

          expect(batch.size).toBe(USERS.length * dates.length);
          expect(selectCount).toBeLessThanOrEqual(18);

          let compared = 0;
          for (const userId of USERS) {
            for (const workDate of dates) {
              const expected = expectedSchedule(userId, workDate);
              const batched = batch.get(`${userId}:${workDate}`)!;
              expect(batched.state).toBe(expected.state);
              expect(batched.scheduleSource).toBe(expected.scheduleSource);
              expect(batched.startTime).toBe(expected.startTime);
              expect(batched.endTime).toBe(expected.endTime);
              expect(batched.endDayOffset).toBe(expected.endDayOffset);

              const single = await resolveAttendanceSchedule(userId, workDate, {
                executor,
                now: NOW,
              });
              expect(single.state).toBe(batched.state);
              expect(single.scheduleSource).toBe(batched.scheduleSource);
              expect(single.startTime).toBe(batched.startTime);
              expect(single.endTime).toBe(batched.endTime);
              expect(single.startsAt?.toISOString() ?? null).toBe(
                batched.startsAt?.toISOString() ?? null,
              );
              expect(single.endsAt?.toISOString() ?? null).toBe(
                batched.endsAt?.toISOString() ?? null,
              );
              compared += 1;
            }
          }
          expect(compared).toBe(780);
        } finally {
          await pool.end();
        }
      });
    },
    240000,
  );

  it(
    "previews and commits work/off/revert/replacement atomically, rejects stale previews, and requires explicit confirmation",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db, executor } = makeDb(config);
        try {
          // Off override on a scheduled weekday.
          const offIntent: ScheduleOverrideIntent = {
            mode: "off",
            userIds: ["c1-user-2"],
            workDate: "2030-01-07",
            reason: "Keperluan keluarga",
          };
          const offPreview = await previewScheduleOverride({
            actorUserId: ACTOR,
            intent: offIntent,
            executor,
            now: NOW,
          });
          expect(offPreview.ok).toBe(true);
          if (!offPreview.ok) return;
          expect(offPreview.data.affected[0]!.before.state).toBe("scheduled");
          expect(offPreview.data.affected[0]!.after.state).toBe("off");
          expect(offPreview.data.requiresConfirmation).toBe(false);
          const offCommit = await runCommit(
            db,
            offIntent,
            offPreview.data.token,
          );
          expect(offCommit.ok).toBe(true);
          const offRows = await db
            .select()
            .from(schema.attendanceScheduleOverrides)
            .where(
              and(
                eq(schema.attendanceScheduleOverrides.userId, "c1-user-2"),
                eq(schema.attendanceScheduleOverrides.workDate, "2030-01-07"),
              ),
            );
          expect(offRows).toHaveLength(1);
          expect(offRows[0]!.kind).toBe("off");

          // Revert removes the override again.
          const revertIntent: ScheduleOverrideIntent = {
            mode: "revert",
            userIds: ["c1-user-2"],
            workDate: "2030-01-07",
            reason: "Batal override",
          };
          const revertPreview = await previewScheduleOverride({
            actorUserId: ACTOR,
            intent: revertIntent,
            executor,
            now: NOW,
          });
          if (!revertPreview.ok) throw new Error(revertPreview.error);
          expect(revertPreview.data.affected[0]!.after.state).toBe("scheduled");
          const revertCommit = await runCommit(
            db,
            revertIntent,
            revertPreview.data.token,
          );
          expect(revertCommit.ok).toBe(true);
          const afterRevert = await db
            .select()
            .from(schema.attendanceScheduleOverrides)
            .where(
              and(
                eq(schema.attendanceScheduleOverrides.userId, "c1-user-2"),
                eq(schema.attendanceScheduleOverrides.workDate, "2030-01-07"),
              ),
            );
          expect(afterRevert).toHaveLength(0);

          // Replacement day is a single atomic pair of off + work rows.
          const replacementIntent: ScheduleOverrideIntent = {
            mode: "replacement",
            userIds: ["c1-user-4"],
            workDate: "2030-01-12",
            replacementWorkDate: "2030-01-13",
            replacementShiftVersionId: "c1-wd-v1",
            reason: "Hari pengganti akhir pekan",
          };
          const replacementPreview = await previewScheduleOverride({
            actorUserId: ACTOR,
            intent: replacementIntent,
            executor,
            now: NOW,
          });
          if (!replacementPreview.ok) throw new Error(replacementPreview.error);
          expect(replacementPreview.data.affected).toHaveLength(2);
          const replacementCommit = await runCommit(
            db,
            replacementIntent,
            replacementPreview.data.token,
          );
          expect(replacementCommit.ok).toBe(true);
          const replacementRows = await db
            .select()
            .from(schema.attendanceScheduleOverrides)
            .where(eq(schema.attendanceScheduleOverrides.userId, "c1-user-4"));
          expect(
            replacementRows
              .map((r) => `${r.workDate}:${r.kind}`)
              .sort(),
          ).toEqual(["2030-01-12:off", "2030-01-13:work"]);

          // Stale preview: a new clock fact after preview invalidates the token.
          const staleIntent: ScheduleOverrideIntent = {
            mode: "off",
            userIds: ["c1-user-2"],
            workDate: "2030-01-08",
            reason: "Uji stale preview",
          };
          const stalePreview = await previewScheduleOverride({
            actorUserId: ACTOR,
            intent: staleIntent,
            executor,
            now: NOW,
          });
          if (!stalePreview.ok) throw new Error(stalePreview.error);
          await db.insert(schema.absensiKaryawan).values({
            id: "c1-fact-stale",
            userId: "c1-user-2",
            tanggal: "2030-01-08",
            jamMasuk: new Date("2030-01-08T02:00:00.000Z"),
            status: "hadir",
            sumber: "arka",
          });
          const staleCommit = await runCommit(
            db,
            staleIntent,
            stalePreview.data.token,
          );
          expect(staleCommit.ok).toBe(false);
          if (!staleCommit.ok) expect(staleCommit.code).toBe("PREVIEW_STALE");

          // Confirmation required when new checkout <= actual clock-in.
          await db.insert(schema.absensiKaryawan).values({
            id: "c1-fact-confirm",
            userId: "c1-user-3",
            tanggal: "2030-01-09",
            jamMasuk: new Date("2030-01-09T03:00:00.000Z"),
            status: "hadir",
            sumber: "arka",
          });
          const confirmIntent: ScheduleOverrideIntent = {
            mode: "off",
            userIds: ["c1-user-3"],
            workDate: "2030-01-09",
            reason: "Sakit setengah hari",
          };
          const confirmPreview = await previewScheduleOverride({
            actorUserId: ACTOR,
            intent: confirmIntent,
            executor,
            now: NOW,
          });
          if (!confirmPreview.ok) throw new Error(confirmPreview.error);
          expect(confirmPreview.data.requiresConfirmation).toBe(true);
          const blocked = await runCommit(
            db,
            confirmIntent,
            confirmPreview.data.token,
          );
          expect(blocked.ok).toBe(false);
          if (!blocked.ok) expect(blocked.code).toBe("CONFIRMATION_REQUIRED");
          const confirmed = await runCommit(
            db,
            confirmIntent,
            confirmPreview.data.token,
            true,
          );
          expect(confirmed.ok).toBe(true);
          const [audit] = await db
            .select()
            .from(schema.auditLog)
            .orderBy(desc(schema.auditLog.id))
            .limit(1);
          expect(audit?.aksi).toBe("ATTENDANCE_SCHEDULE_OVERRIDE_CHANGED");
          const detail = audit?.detail as Record<string, unknown>;
          expect(detail.confirmed).toBe(true);
          expect(detail.confirmationReason).toBe("Sakit setengah hari");
        } finally {
          await pool.end();
        }
      });
    },
    180000,
  );

  it(
    "rolls back the override mutation when audit insertion fails, then succeeds on retry",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db, executor } = makeDb(config);
        try {
          const intent: ScheduleOverrideIntent = {
            mode: "off",
            userIds: ["c1-user-6"],
            workDate: "2030-01-10",
            reason: "Uji rollback audit",
          };
          const preview = await previewScheduleOverride({
            actorUserId: ACTOR,
            intent,
            executor,
            now: NOW,
          });
          if (!preview.ok) throw new Error(preview.error);

          await pool.query(
            "alter table audit_log add constraint fixture_reject_audit check (false)",
          );
          try {
            await expect(
              runCommit(db, intent, preview.data.token, true),
            ).rejects.toBeInstanceOf(Error);
            const rows = await db
              .select()
              .from(schema.attendanceScheduleOverrides)
              .where(eq(schema.attendanceScheduleOverrides.userId, "c1-user-6"));
            expect(rows).toHaveLength(0);
          } finally {
            await pool.query(
              "alter table audit_log drop constraint fixture_reject_audit",
            );
          }

          const retry = await runCommit(db, intent, preview.data.token, true);
          expect(retry.ok).toBe(true);
        } finally {
          await pool.end();
        }
      });
    },
    180000,
  );

  it(
    "serializes clock/edit both orders and blocks a concurrent writer on the day lock",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db, executor } = makeDb(config);
        try {
          // Order A: clock fact first, then schedule edit sees the clock-in.
          await db.insert(schema.absensiKaryawan).values({
            id: "c1-fact-order-a",
            userId: "c1-user-7",
            tanggal: "2030-01-11",
            jamMasuk: new Date("2030-01-11T03:00:00.000Z"),
            status: "hadir",
            sumber: "arka",
          });
          const orderA: ScheduleOverrideIntent = {
            mode: "off",
            userIds: ["c1-user-7"],
            workDate: "2030-01-11",
            reason: "Edit setelah clock",
          };
          const previewA = await previewScheduleOverride({
            actorUserId: ACTOR,
            intent: orderA,
            executor,
            now: NOW,
          });
          if (!previewA.ok) throw new Error(previewA.error);
          expect(previewA.data.affected[0]!.checkInAt).not.toBeNull();
          expect(previewA.data.requiresConfirmation).toBe(true);
          const commitA = await runCommit(db, orderA, previewA.data.token, true);
          expect(commitA.ok).toBe(true);

          // Order B: schedule edit first, then clock fact coexists with override.
          const orderB: ScheduleOverrideIntent = {
            mode: "off",
            userIds: ["c1-user-8"],
            workDate: "2030-01-14",
            reason: "Edit sebelum clock",
          };
          const previewB = await previewScheduleOverride({
            actorUserId: ACTOR,
            intent: orderB,
            executor,
            now: NOW,
          });
          if (!previewB.ok) throw new Error(previewB.error);
          const commitB = await runCommit(db, orderB, previewB.data.token);
          expect(commitB.ok).toBe(true);
          await db.insert(schema.absensiKaryawan).values({
            id: "c1-fact-order-b",
            userId: "c1-user-8",
            tanggal: "2030-01-14",
            jamMasuk: new Date("2030-01-14T03:00:00.000Z"),
            status: "hadir",
            sumber: "arka",
          });
          const live = await resolveAttendanceSchedule(
            "c1-user-8",
            "2030-01-14",
            { executor, now: NOW, purpose: "live" },
          );
          expect(live.scheduleSource).toBe("override");
          expect(live.state).toBe("off");

          // Day lock serialization: tx1 holds the lock, tx2 must wait.
          const lockUser = "c1-user-9";
          const lockDate = "2030-01-15";
          const lockIntent: ScheduleOverrideIntent = {
            mode: "off",
            userIds: [lockUser],
            workDate: lockDate,
            reason: "Uji serialisasi lock",
          };
          const lockPreview = await previewScheduleOverride({
            actorUserId: ACTOR,
            intent: lockIntent,
            executor,
            now: NOW,
          });
          if (!lockPreview.ok) throw new Error(lockPreview.error);

          let release!: () => void;
          const gate = new Promise<void>((resolve) => {
            release = resolve;
          });
          const holder = db.transaction(async (tx) => {
            await acquireAttendanceDayLock(tx as never, lockUser, lockDate);
            await gate;
          });
          await new Promise((resolve) => setTimeout(resolve, 250));

          const contender = runCommit(db, lockIntent, lockPreview.data.token);
          let settled = false;
          void contender.finally(() => {
            settled = true;
          });
          await new Promise((resolve) => setTimeout(resolve, 300));
          expect(settled).toBe(false);

          release();
          await holder;
          const contenderResult = await contender;
          expect(contenderResult.ok).toBe(true);
        } finally {
          await pool.end();
        }
      });
    },
    180000,
  );

  it(
    "seeds the BR-01 default template idempotently with distinct IDs and no auto-enrollment",
    async () => {
      await withFixture(async (_client, config) => {
        const { pool, db } = makeDb(config);
        try {
          const run1 = await seedDefaultAttendanceTemplate(db as never, {
            now: NOW,
            effectiveFrom: "2030-02-01",
          });
          const run2 = await seedDefaultAttendanceTemplate(db as never, {
            now: NOW,
            effectiveFrom: "2030-02-01",
          });
          expect(run2).toEqual(run1);

          const versions = await db
            .select()
            .from(schema.attendanceShiftVersions)
            .where(
              eq(
                schema.attendanceShiftVersions.id,
                SEED_DEFAULT_TEMPLATE_IDS.shiftWeekdayV1,
              ),
            );
          expect(versions[0]?.startTime.slice(0, 5)).toBe("09:00");
          expect(versions[0]?.endTime.slice(0, 5)).toBe("16:00");

          const weekend = await db
            .select()
            .from(schema.attendanceShiftVersions)
            .where(
              eq(
                schema.attendanceShiftVersions.id,
                SEED_DEFAULT_TEMPLATE_IDS.shiftWeekendV1,
              ),
            );
          expect(weekend[0]?.startTime.slice(0, 5)).toBe("08:00");
          expect(weekend[0]?.endTime.slice(0, 5)).toBe("17:00");

          const fixed = await db
            .select()
            .from(schema.attendanceFixedWeekdays)
            .where(
              eq(
                schema.attendanceFixedWeekdays.groupVersionId,
                SEED_DEFAULT_TEMPLATE_IDS.groupVersion,
              ),
            );
          expect(fixed).toHaveLength(7);
          for (const row of fixed) {
            expect(row.shiftVersionId).toBe(
              row.isoWeekday <= 5
                ? SEED_DEFAULT_TEMPLATE_IDS.shiftWeekdayV1
                : SEED_DEFAULT_TEMPLATE_IDS.shiftWeekendV1,
            );
          }

          const group = await db
            .select()
            .from(schema.attendanceGroups)
            .where(eq(schema.attendanceGroups.id, SEED_DEFAULT_TEMPLATE_IDS.group));
          expect(group[0]?.code).toBe(SEED_DEFAULT_TEMPLATE_CODES.group);

          const memberships = await db
            .select()
            .from(schema.attendanceGroupMemberships)
            .where(
              eq(
                schema.attendanceGroupMemberships.groupId,
                SEED_DEFAULT_TEMPLATE_IDS.group,
              ),
            );
          expect(memberships).toHaveLength(0);
          expect(run1.enrolledCount).toBe(0);
        } finally {
          await pool.end();
        }
      });
    },
    120000,
  );
});