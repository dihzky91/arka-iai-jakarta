import { afterAll, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { absensiConfig, auditLog, notificationEvents, users } from "@/server/db/schema";
import { emitNotification } from "@/server/lib/notifications";
import { updateAbsensiConfig } from "@/server/actions/absensi-clock";

const fixtureId = "b1-fixture-bootstrap";
const smokeLocation = "B1 Synthetic Concurrency Fixture";
const config = {
  namaLokasi: smokeLocation,
  officeLat: 0,
  officeLng: 0,
  radiusMeter: 250,
  wajibGpsWfo: true,
  weekdayJamMasuk: "09:00",
  weekdayJamPulang: "18:00",
  weekendJamMasuk: "09:00",
  weekendJamPulang: "17:00",
  toleransiTerlambatMenit: 0,
};

vi.mock("@/server/lib/geofence-access", () => ({
  requireGeofenceManagement: async () => ({ user: { id: "b1-fixture-bootstrap" } }),
}));
vi.mock("next/cache", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/cache")>(),
  revalidatePath: vi.fn(),
}));

const database = process.env.DATABASE_URL;
if (process.env.B1_STAGING_WRITE_SMOKE !== "authorized" || !database) {
  throw new Error("Run the authorized B1 application smoke through the rehearsal runner.");
}

async function requireFixture() {
  const [row] = await db.select({ id: users.id }).from(users)
    .where(and(eq(users.id, fixtureId), eq(users.isActive, false)));
  expect(row?.id).toBe(fixtureId);
  const modes = await db.execute(sql`select count(*)::int as off from attendance_notification_rollouts where mode = 'off'`);
  expect(modes.rows[0]?.off).toBe(4);
}

afterAll(() => db.$client.end());

it("uses the application producer for shared event types with zero committed deliveries", async () => {
  await requireFixture();
  const rollback = Symbol("rollback synthetic notification transaction");
  const types = ["cuti_status", "disposisi_baru", "project_update", "honorarium_status", "system", "mention"] as const;
  await expect(db.transaction(async (tx) => {
    for (const type of types) {
      const event = {
        userId: fixtureId, type, title: "B1 synthetic smoke", message: "Temporary rollback fixture",
        eventKey: "b1-staging-smoke:" + type,
      };
      const result = await emitNotification(event, tx);
      expect(result.accepted).toBe(true);
      expect(result.enqueuedPushCount).toBe(0);
      expect((await emitNotification(event, tx)).duplicate).toBe(true);
    }
    throw rollback;
  })).rejects.toBe(rollback);
  expect(await db.select({ id: notificationEvents.id }).from(notificationEvents)
    .where(sql`${notificationEvents.eventKey} like 'b1-staging-smoke:%'`)).toEqual([]);
}, 30000);

it("serializes two application bootstraps and removes only the smoke configuration and audits", async () => {
  await requireFixture();
  expect(await db.select({ id: absensiConfig.id }).from(absensiConfig)).toEqual([]);
  const auditFilter = and(
    eq(auditLog.userId, fixtureId),
    eq(auditLog.aksi, "ABSENSI_CONFIG_UPDATED"),
    eq(auditLog.entitasType, "absensi_config"),
  );
  expect(await db.select({ id: auditLog.id }).from(auditLog).where(auditFilter)).toEqual([]);
  const configFilter = and(eq(absensiConfig.updatedBy, fixtureId), eq(absensiConfig.namaLokasi, smokeLocation));
  try {
    let updates: Promise<PromiseSettledResult<Awaited<ReturnType<typeof updateAbsensiConfig>>>[]> | undefined;
    let waiters = 0;
    try {
      await db.transaction(async (blocker) => {
        await blocker.execute(sql`select pg_advisory_xact_lock(hashtext('arka-legacy-absensi-config'))`);
        updates = Promise.allSettled([
          updateAbsensiConfig(config),
          updateAbsensiConfig({ ...config, radiusMeter: 350 }),
        ]);
        const deadline = Date.now() + 5000;
        while (waiters < 2 && Date.now() < deadline) {
          const state = await db.execute(sql`select count(*)::int as waiting
            from pg_stat_activity where datname = current_database() and usename = current_user
              and wait_event = 'advisory'
              and query like '%pg_advisory_xact_lock(hashtext(''arka-legacy-absensi-config''))%'`);
          waiters = Number(state.rows[0]?.waiting);
          if (waiters < 2) await new Promise((resolve) => setTimeout(resolve, 50));
        }
      });
    } catch (error) {
      await updates;
      throw error;
    }
    const results = await updates;
    expect(waiters).toBe(2);
    expect(results).toEqual([
      { status: "fulfilled", value: { ok: true } },
      { status: "fulfilled", value: { ok: true } },
    ]);
    const rows = await db.select({ id: absensiConfig.id }).from(absensiConfig).where(configFilter);
    expect(rows).toHaveLength(1);
    const audit = await db.select({ id: auditLog.entitasId }).from(auditLog).where(auditFilter);
    expect(audit.map(({ id }) => id)).toEqual([String(rows[0]?.id), String(rows[0]?.id)]);
  } finally {
    await db.transaction(async (tx) => {
      await tx.delete(auditLog).where(auditFilter);
      await tx.delete(absensiConfig).where(configFilter);
    });
  }
  expect(await db.select({ id: absensiConfig.id }).from(absensiConfig).where(configFilter)).toEqual([]);
  expect(await db.select({ id: auditLog.id }).from(auditLog).where(auditFilter)).toEqual([]);
}, 30000);
