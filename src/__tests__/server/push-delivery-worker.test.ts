import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { redirectMock, getSessionMock, requireSessionMock, processPushMock, dbMock } =
  vi.hoisted(() => ({
    redirectMock: vi.fn((url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`);
    }),
    getSessionMock: vi.fn(),
    requireSessionMock: vi.fn(),
    processPushMock: vi.fn(),
    dbMock: {
      select: vi.fn(),
      update: vi.fn(),
      insert: vi.fn(),
      transaction: vi.fn(),
    },
  }));

vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("@/server/actions/auth", () => ({
  getSession: getSessionMock,
  requireSession: requireSessionMock,
}));
vi.mock("@/server/db", () => ({ db: dbMock }));
vi.mock("@/server/lib/push-delivery", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/lib/push-delivery")>();
  return {
    ...actual,
    processPushDeliveries: processPushMock,
  };
});

import { GET as pushCronGet } from "@/app/api/cron/push-deliveries/route";
import OpenNotificationEventPage from "@/app/(dashboard)/notifikasi/buka/[eventId]/page";
import {
  listMyPushDevices,
  registerMyPushDevice,
  revokeMyPushDevice,
} from "@/server/actions/pushSubscriptions";
import {
  attendanceNotificationRollouts,
  notificationEvents,
  notificationPushSettings,
  notificationPushSubscriptions,
  notificationPushTypePreferences,
  notifications,
  session as sessionTable,
} from "@/server/db/schema";

function makeValidKeys() {
  const p256dhBuf = Buffer.alloc(65, 3);
  p256dhBuf[0] = 0x04;
  const authBuf = Buffer.alloc(16, 7);
  return {
    p256dh: p256dhBuf.toString("base64url"),
    auth: authBuf.toString("base64url"),
  };
}

describe("Cron Auth, Push Device Ownership & Click Resolver (F1.3 & F1.4 — N-03, N-06, N-07)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret-123";
    process.env.WEB_PUSH_VAPID_PUBLIC_KEY = Buffer.alloc(65, 4).toString("base64url");
    process.env.WEB_PUSH_VAPID_PRIVATE_KEY = Buffer.alloc(32, 5).toString("base64url");
    process.env.WEB_PUSH_VAPID_SUBJECT = "mailto:admin@iai-jakarta.or.id";
    process.env.WEB_PUSH_VAPID_KEY_ID = "vapid-2026-q4";
    process.env.WEB_PUSH_ALLOWED_ORIGINS = "https://fcm.googleapis.com";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("N-07: cron route rejects missing/invalid bearer token with 401 and returns metrics on 200", async () => {
    const unauth = await pushCronGet(
      new Request("https://arka.local/api/cron/push-deliveries"),
    );
    expect(unauth.status).toBe(401);

    const wrong = await pushCronGet(
      new Request("https://arka.local/api/cron/push-deliveries", {
        headers: { authorization: "Bearer wrong-token" },
      }),
    );
    expect(wrong.status).toBe(401);

    processPushMock.mockResolvedValueOnce({
      claimed: 2,
      accepted: 2,
      retry: 0,
      expired: 0,
      suppressed: 0,
      invalidDevice: 0,
      failed: 0,
      unknown: 0,
      reclaimedLeased: 0,
      reclaimedSending: 0,
      maxDueLagMs: 120,
      activeSubscriptionCount: 3,
    });

    const ok = await pushCronGet(
      new Request("https://arka.local/api/cron/push-deliveries", {
        headers: { authorization: "Bearer test-cron-secret-123" },
      }),
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { ok: boolean; metrics: { accepted: number } };
    expect(body.ok).toBe(true);
    expect(body.metrics.accepted).toBe(2);

    processPushMock.mockRejectedValueOnce(new Error("DB offline"));
    const fail = await pushCronGet(
      new Request("https://arka.local/api/cron/push-deliveries", {
        headers: { authorization: "Bearer test-cron-secret-123" },
      }),
    );
    expect(fail.status).toBe(500);
  });

  it("N-07: listMyPushDevices never exposes endpoint, p256dh, auth, or private VAPID key", async () => {
    requireSessionMock.mockResolvedValue({
      user: { id: "user-a" },
      session: { id: "sess-a" },
    });

    dbMock.select.mockImplementation(() => ({
      from: (table: unknown) => {
        if (table === attendanceNotificationRollouts) {
          return {
            where: () => ({ limit: () => Promise.resolve([{ mode: "on" }]) }),
          };
        }
        if (table === notificationPushSettings) {
          return {
            where: () => ({ limit: () => Promise.resolve([{ enabled: true }]) }),
          };
        }
        if (table === notificationPushTypePreferences) {
          return { where: () => Promise.resolve([]) };
        }
        if (table === notificationPushSubscriptions) {
          return {
            where: () => ({
              orderBy: () => ({
                limit: () =>
                  Promise.resolve([
                    {
                      id: "push_1",
                      sessionId: "sess-a",
                      label: "Laptop Kantor",
                      state: "active",
                      stateReason: null,
                      vapidKeyId: "vapid-2026-q4",
                      registeredAt: new Date("2026-12-09T01:00:00.000Z"),
                      lastSeenAt: new Date("2026-12-09T02:00:00.000Z"),
                      revokedAt: null,
                    },
                  ]),
              }),
            }),
          };
        }
        if (table === sessionTable) {
          return { where: () => Promise.resolve([{ id: "sess-a" }]) };
        }
        return { where: () => Promise.resolve([]) };
      },
    }));

    const overview = await listMyPushDevices();
    const serialized = JSON.stringify(overview);
    expect(serialized).not.toContain(process.env.WEB_PUSH_VAPID_PRIVATE_KEY);
    expect(serialized).not.toContain("endpoint");
    expect(serialized).not.toContain("p256dh");
    expect(serialized).not.toContain("auth");
    expect(overview.devices[0]?.isCurrentSession).toBe(true);
    expect(overview.devices[0]?.label).toBe("Laptop Kantor");
  });

  it("N-03: rejects binding an endpoint already bound to another user and enforces revoke ownership", async () => {
    requireSessionMock.mockResolvedValue({
      user: { id: "user-b" },
      session: { id: "sess-b" },
    });

    dbMock.select.mockImplementation(() => ({
      from: (table: unknown) => {
        if (table === attendanceNotificationRollouts) {
          return {
            where: () => ({ limit: () => Promise.resolve([{ mode: "on" }]) }),
          };
        }
        return { where: () => ({ limit: () => Promise.resolve([]) }) };
      },
    }));

    dbMock.transaction.mockImplementation(
      async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          execute: vi.fn().mockResolvedValue([]),
          select: () => ({
            from: () => ({
              where: () => ({
                limit: () =>
                  Promise.resolve([
                    {
                      id: "push_user_a",
                      userId: "user-a",
                      sessionId: "sess-a",
                    },
                  ]),
              }),
            }),
          }),
        }),
    );

    const keys = makeValidKeys();
    const regResult = await registerMyPushDevice({
      endpoint: "https://fcm.googleapis.com/fcm/send/shared-browser-token",
      p256dh: keys.p256dh,
      auth: keys.auth,
    });
    expect(regResult.ok).toBe(false);
    if (!regResult.ok) {
      expect(regResult.code).toBe("ENDPOINT_BOUND_OTHER_USER");
    }

    // User B tries to revoke User A's device -> update returns 0 rows
    dbMock.update.mockImplementation(() => ({
      set: () => ({
        where: () => ({
          returning: () => Promise.resolve([]),
        }),
      }),
    }));

    const revokeResult = await revokeMyPushDevice({ bindingId: "push_user_a" });
    expect(revokeResult.ok).toBe(false);
  });

  it("N-06: click resolver redirects unauthenticated to /login?redirect=..., foreign events to /notifikasi, and push-only events directly to target without creating inbox", async () => {
    // 1. Unauthenticated -> /login?redirect=/notifikasi/buka/evt-99
    getSessionMock.mockResolvedValueOnce(null);
    await expect(
      OpenNotificationEventPage({ params: Promise.resolve({ eventId: "evt-99" }) }),
    ).rejects.toThrow("NEXT_REDIRECT:/login?redirect=%2Fnotifikasi%2Fbuka%2Fevt-99");

    // 2. Event not owned by user -> /notifikasi
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    dbMock.select.mockImplementationOnce(() => ({
      from: (table: unknown) => {
        expect(table).toBe(notificationEvents);
        return { where: () => ({ limit: () => Promise.resolve([]) }) };
      },
    }));
    await expect(
      OpenNotificationEventPage({ params: Promise.resolve({ eventId: "evt-other" }) }),
    ).rejects.toThrow("NEXT_REDIRECT:/notifikasi");

    // 3. Push-only event owned by user -> marks read if present, never inserts inbox, redirects to target
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    dbMock.select.mockImplementationOnce(() => ({
      from: () => ({
        where: () => ({
          limit: () =>
            Promise.resolve([
              {
                id: "evt-push-only",
                type: "cuti_approval",
                entityType: "pengajuan_cuti",
                entityId: "cuti-77",
              },
            ]),
        }),
      }),
    }));
    const updateWhereMock = vi.fn().mockResolvedValue([]);
    dbMock.update.mockImplementationOnce((table: unknown) => {
      expect(table).toBe(notifications);
      return { set: () => ({ where: updateWhereMock }) };
    });

    await expect(
      OpenNotificationEventPage({
        params: Promise.resolve({ eventId: "evt-push-only" }),
      }),
    ).rejects.toThrow("NEXT_REDIRECT:/cuti?tab=approval&highlight=cuti-77");
    expect(dbMock.insert).not.toHaveBeenCalled();
    expect(updateWhereMock).toHaveBeenCalledTimes(1);
  });
});
