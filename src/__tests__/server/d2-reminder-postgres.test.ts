// @vitest-environment node

import { createRequire } from "node:module";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import { describe, expect, it, vi } from "vitest";
import * as schema from "@/server/db/schema";

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db", () => ({ get db() { return holder.db; }, schema }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { GET } from "@/app/api/cron/attendance-reminders/route";
import {
  buildAttendanceReminderEventKey,
  evaluateAttendanceReminderPushGuard,
  processAttendanceReminderJobs,
} from "@/server/lib/attendance-reminders";
import { processPushDeliveries } from "@/server/lib/push-delivery";

const { withFixture } = createRequire(import.meta.url)("../../../scripts/c1/fixture.cjs") as {
  withFixture(run: (client: unknown, config: PoolConfig) => Promise<void>): Promise<void>;
};

describe.skipIf(!process.env.C1_PG_BIN)("D2 reminder cron (PostgreSQL)", () => {
  it("recovers a missed tick, deduplicates overlap, and rechecks both attendance sides", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.stubEnv("CRON_SECRET", "d2-fixture");
    vi.stubEnv("ATTENDANCE_REMINDER_MODE", "on-demand");
    try {
      await withFixture(async (_client, config) => {
        const pool = new Pool(config);
        const db = drizzle(pool, { schema });
        holder.db = db;
        // Push leasing uses the PostgreSQL clock, while cron evaluation uses the test clock.
        const workDate = "2025-01-02";
        const eligibleUser = "c1-user-3";
        const recordedUser = "c1-user-4";
        const wib = (time: string) => new Date(`${workDate}T${time}:00+07:00`);
        const tick = async () => {
          const response = await GET(new Request("http://localhost/api/cron/attendance-reminders", {
            headers: { authorization: "Bearer d2-fixture" },
          }));
          expect(response.status).toBe(200);
          return (await response.json()).metrics;
        };
        const events = () => db.select().from(schema.notificationEvents);
        const sender = { sendNotification: vi.fn() };
        const push = () => processPushDeliveries({
          sender,
          preSendGuard: ({ eventId }) => evaluateAttendanceReminderPushGuard({ eventId }),
        });
        try {
          await db.update(schema.attendanceGroupVersions).set({ effectiveFrom: workDate })
            .where(eq(schema.attendanceGroupVersions.id, "c1-group-v1"));
          await db.update(schema.attendanceGroupMemberships).set({ effectiveFrom: workDate });
          await db.update(schema.attendanceNotificationRollouts).set({ mode: "pilot" })
            .where(eq(schema.attendanceNotificationRollouts.feature, "attendance_reminders"));
          await db.insert(schema.attendanceNotificationRolloutUsers).values(
            [eligibleUser, recordedUser].map((userId) => ({ userId, feature: "attendance_reminders" })),
          );
          await db.update(schema.attendanceNotificationRollouts).set({ mode: "on" })
            .where(eq(schema.attendanceNotificationRollouts.feature, "notification_push"));
          await db.insert(schema.notificationPushSettings).values({ userId: eligibleUser, enabled: true });
          await db.insert(schema.session).values({
            id: "d2-session", token: "local-fixture-only", userId: eligibleUser, expiresAt: wib("23:00"),
          });
          await db.insert(schema.notificationPushSubscriptions).values({
            id: "d2-subscription", sessionId: "d2-session", userId: eligibleUser,
            endpoint: "https://fcm.googleapis.com/fcm/send/d2-synthetic",
            endpointHash: "d2-synthetic", p256dh: "synthetic", auth: "synthetic", vapidKeyId: "fixture",
          });
          await db.insert(schema.absensiKaryawan).values({
            id: "d2-recorded", userId: recordedUser, tanggal: workDate,
            sumber: "manual", jamMasuk: wib("08:30"), jamPulang: wib("16:00"),
          });

          vi.setSystemTime(wib("08:44"));
          expect(await tick()).toMatchObject({ claimed: 0, emitted: 0 });
          vi.setSystemTime(wib("08:46")); // skip the 08:45 tick
          const shadow = await processAttendanceReminderJobs({ mode: "shadow" });
          expect(shadow).toMatchObject({ dryRun: true, shadow: { dueCandidates: 2, missingProjection: 2 } });
          expect(await db.select().from(schema.attendanceReminderJobs)).toHaveLength(0);
          const overlap = await Promise.all([tick(), tick()]);
          expect(overlap.reduce((sum, result) => sum + result.emitted, 0)).toBe(1);
          expect(overlap.reduce((sum, result) => sum + result.suppressed, 0)).toBe(1);
          expect(await tick()).toMatchObject({ emitted: 0, claimed: 0 });

          const [inEvent] = await events();
          expect(inEvent).toMatchObject({
            userId: eligibleUser,
            eventKey: buildAttendanceReminderEventKey(workDate, "in_before"),
            expiresAt: wib("09:00"),
          });
          expect(await evaluateAttendanceReminderPushGuard({ eventId: inEvent!.id })).toMatchObject({ allow: true });
          await db.update(schema.attendanceShiftVersions).set({ startTime: "09:02" })
            .where(eq(schema.attendanceShiftVersions.id, "c1-wd-v1"));
          expect(await push()).toMatchObject({ retry: 1, accepted: 0 });
          const [deferred] = await db.select().from(schema.notificationPushDeliveries);
          expect(deferred).toMatchObject({ state: "pending", attemptCount: 0, nextAttemptAt: wib("08:47") });
          expect((await events())[0]?.expiresAt).toEqual(wib("09:02"));
          await db.update(schema.attendanceShiftVersions).set({ startTime: "09:00" })
            .where(eq(schema.attendanceShiftVersions.id, "c1-wd-v1"));
          await db.insert(schema.absensiKaryawan).values({
            id: "d2-after-enqueue", userId: eligibleUser, tanggal: workDate,
            sumber: "manual", jamMasuk: wib("08:46"),
          });
          expect(await evaluateAttendanceReminderPushGuard({ eventId: inEvent!.id }))
            .toEqual({ allow: false, reason: "SIDE_ALREADY_RECORDED" });
          vi.setSystemTime(wib("08:47"));
          expect(await push()).toMatchObject({ suppressed: 1, accepted: 0 });

          vi.setSystemTime(wib("09:30"));
          expect(await tick()).toMatchObject({ emitted: 0, suppressed: 2 });
          vi.setSystemTime(wib("16:05"));
          expect(await tick()).toMatchObject({ emitted: 1, suppressed: 1 });
          const [outEvent] = await db.select().from(schema.notificationEvents)
            .where(eq(schema.notificationEvents.eventKey, buildAttendanceReminderEventKey(workDate, "out_after")));
          expect(outEvent?.userId).toBe(eligibleUser);
          expect(await evaluateAttendanceReminderPushGuard({ eventId: outEvent!.id })).toMatchObject({ allow: true });
          await db.update(schema.absensiKaryawan).set({ jamPulang: wib("16:05") })
            .where(eq(schema.absensiKaryawan.id, "d2-after-enqueue"));
          expect(await evaluateAttendanceReminderPushGuard({ eventId: outEvent!.id }))
            .toEqual({ allow: false, reason: "SIDE_ALREADY_RECORDED" });
          expect(await push()).toMatchObject({ suppressed: 1, accepted: 0 });
          expect(sender.sendNotification).not.toHaveBeenCalled();

          vi.setSystemTime(wib("16:40"));
          expect(await tick()).toMatchObject({ emitted: 0, claimed: 0 });
          expect(await events()).toHaveLength(2);
          expect(await db.select().from(schema.attendanceDaySnapshots)).toHaveLength(0);
        } finally {
          await pool.end();
        }
      });
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    }
  }, 60000);
});
