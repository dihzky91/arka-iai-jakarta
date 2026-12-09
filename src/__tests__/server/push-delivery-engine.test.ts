import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

interface DeliveryRec {
  id: string;
  eventId: string;
  subscriptionId: string;
  state: string;
  attemptCount: number;
  nextAttemptAt: Date;
  leaseUntil: Date | null;
  claimToken: string | null;
  lastErrorCode: string | null;
}

interface SubRec {
  id: string;
  userId: string;
  sessionId: string;
  endpoint: string | null;
  p256dh: string | null;
  auth: string | null;
  vapidKeyId: string;
  state: string;
  stateReason: string | null;
}

const state = {
  rolloutMode: "on" as "off" | "pilot" | "on",
  userActive: true,
  pushMaster: true,
  sessionValid: true,
  eventExpiresAt: new Date(Date.now() + 3600_000),
  fencedSendingSucceeds: true,
  deliveries: [] as DeliveryRec[],
  sub: null as SubRec | null,
};

const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    select: vi.fn(),
    update: vi.fn(),
    transaction: vi.fn(),
  },
}));

vi.mock("@/server/db", () => ({ db: dbMock }));

import {
  attendanceNotificationRollouts,
  notificationEvents,
  notificationPreferences,
  notificationPushDeliveries,
  notificationPushSettings,
  notificationPushSubscriptions,
  notificationPushTypePreferences,
  session as sessionTable,
  users,
} from "@/server/db/schema";
import { processPushDeliveries } from "@/server/lib/push-delivery";
import type { PushTransportSender } from "@/server/lib/web-push";

function makeValidKeys() {
  const p256dh = Buffer.alloc(65, 6);
  p256dh[0] = 0x04;
  const auth = Buffer.alloc(16, 9);
  return {
    p256dh: p256dh.toString("base64url"),
    auth: auth.toString("base64url"),
  };
}

describe("Push Delivery Worker (F1.3 — N-04)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.WEB_PUSH_VAPID_PUBLIC_KEY = Buffer.alloc(65, 4).toString("base64url");
    process.env.WEB_PUSH_VAPID_PRIVATE_KEY = Buffer.alloc(32, 5).toString("base64url");
    process.env.WEB_PUSH_VAPID_SUBJECT = "mailto:admin@iai-jakarta.or.id";
    process.env.WEB_PUSH_VAPID_KEY_ID = "vapid-2026-q4";
    process.env.WEB_PUSH_ALLOWED_ORIGINS = "https://fcm.googleapis.com";

    const keys = makeValidKeys();
    state.rolloutMode = "on";
    state.userActive = true;
    state.pushMaster = true;
    state.sessionValid = true;
    state.eventExpiresAt = new Date(Date.now() + 3600_000);
    state.fencedSendingSucceeds = true;
    state.sub = {
      id: "sub-1",
      userId: "user-1",
      sessionId: "sess-1",
      endpoint: "https://fcm.googleapis.com/fcm/send/dev-1",
      p256dh: keys.p256dh,
      auth: keys.auth,
      vapidKeyId: "vapid-2026-q4",
      state: "active",
      stateReason: null,
    };
    state.deliveries = [
      {
        id: "del-1",
        eventId: "evt-1",
        subscriptionId: "sub-1",
        state: "pending",
        attemptCount: 0,
        nextAttemptAt: new Date(Date.now() - 5_000),
        leaseUntil: null,
        claimToken: null,
        lastErrorCode: null,
      },
    ];

    dbMock.select.mockImplementation((fields?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        if (table === notificationPushSubscriptions && fields?.total) {
          return {
            where: () =>
              Promise.resolve([
                { total: state.sub?.state === "active" ? 1 : 0 },
              ]),
          };
        }
        if (table === notificationEvents) {
          return {
            where: () => ({
              limit: () =>
                Promise.resolve([
                  {
                    id: "evt-1",
                    userId: "user-1",
                    type: "disposisi_baru",
                    entityType: "disposisi",
                    entityId: "disp-1",
                    occurredAt: new Date(Date.now() - 10_000),
                    expiresAt: state.eventExpiresAt,
                  },
                ]),
            }),
          };
        }
        if (table === attendanceNotificationRollouts) {
          return {
            where: () => ({
              limit: () => Promise.resolve([{ mode: state.rolloutMode }]),
            }),
          };
        }
        if (table === users) {
          return {
            where: () => ({
              limit: () => Promise.resolve([{ isActive: state.userActive }]),
            }),
          };
        }
        if (table === notificationPreferences) {
          return { where: () => ({ limit: () => Promise.resolve([]) }) };
        }
        if (table === notificationPushSettings) {
          return {
            where: () => ({
              limit: () => Promise.resolve([{ enabled: state.pushMaster }]),
            }),
          };
        }
        if (table === notificationPushTypePreferences) {
          return { where: () => Promise.resolve([]) };
        }
        if (table === notificationPushSubscriptions) {
          return {
            where: () => ({
              limit: () => Promise.resolve(state.sub ? [state.sub] : []),
            }),
          };
        }
        if (table === sessionTable) {
          return {
            where: () => ({
              limit: () =>
                Promise.resolve(state.sessionValid ? [{ id: "sess-1" }] : []),
            }),
          };
        }
        return { where: () => ({ limit: () => Promise.resolve([]) }) };
      },
    }));

    dbMock.update.mockImplementation((table: unknown) => ({
      set: (patch: Record<string, unknown>) => ({
        where: () => {
          if (table === notificationPushDeliveries) {
            // Reclaim expired sending leases
            if (patch.lastErrorCode === "SENDING_LEASE_EXPIRED") {
              const expired = state.deliveries.filter(
                (d) =>
                  d.state === "sending" &&
                  d.leaseUntil &&
                  d.leaseUntil.getTime() < Date.now(),
              );
              for (const d of expired) {
                d.state = "unknown";
                d.lastErrorCode = "SENDING_LEASE_EXPIRED";
                d.claimToken = null;
                d.leaseUntil = null;
              }
              return {
                returning: () =>
                  Promise.resolve(expired.map((d) => ({ id: d.id }))),
              };
            }

            // Reclaim expired leased rows
            if (patch.state === "retry" && patch.claimToken === null && !patch.lastErrorCode) {
              const expired = state.deliveries.filter(
                (d) =>
                  d.state === "leased" &&
                  d.leaseUntil &&
                  d.leaseUntil.getTime() < Date.now(),
              );
              for (const d of expired) {
                d.state = "retry";
                d.claimToken = null;
                d.leaseUntil = null;
              }
              return {
                returning: () =>
                  Promise.resolve(expired.map((d) => ({ id: d.id }))),
              };
            }

            // Durable sending transition (fenced)
            if (patch.state === "sending") {
              if (!state.fencedSendingSucceeds) {
                return { returning: () => Promise.resolve([]) };
              }
              const target = state.deliveries[0]!;
              target.state = "sending";
              target.attemptCount = Number(patch.attemptCount);
              return { returning: () => Promise.resolve([{ id: target.id }]) };
            }

            // Finalization update
            const target = state.deliveries[0];
            if (target && typeof patch.state === "string") {
              target.state = patch.state;
              target.lastErrorCode =
                (patch.lastErrorCode as string | null) ?? null;
              target.claimToken = null;
              target.leaseUntil = null;
              if (patch.nextAttemptAt instanceof Date) {
                target.nextAttemptAt = patch.nextAttemptAt;
              }
              return { returning: () => Promise.resolve([{ id: target.id }]) };
            }
            return { returning: () => Promise.resolve([]) };
          }

          if (table === notificationPushSubscriptions && state.sub) {
            if (patch.state === "invalid") {
              state.sub.state = "invalid";
              state.sub.stateReason = String(patch.stateReason ?? "");
              state.sub.endpoint = null;
              state.sub.p256dh = null;
              state.sub.auth = null;
            }
            return Promise.resolve([]);
          }

          return Promise.resolve([]);
        },
      }),
    }));

    dbMock.transaction.mockImplementation(
      async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          select: () => ({
            from: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    for: () =>
                      Promise.resolve(
                        state.deliveries.filter(
                          (d) =>
                            (d.state === "pending" || d.state === "retry") &&
                            d.nextAttemptAt.getTime() <= Date.now(),
                        ),
                      ),
                  }),
                }),
              }),
            }),
          }),
          update: () => ({
            set: (patch: Record<string, unknown>) => ({
              where: () => {
                for (const d of state.deliveries) {
                  if (d.state === "pending" || d.state === "retry") {
                    d.state = "leased";
                    d.claimToken = String(patch.claimToken);
                    d.leaseUntil = new Date(Date.now() + 60_000);
                  }
                }
                return Promise.resolve([]);
              },
            }),
          }),
        }),
    );
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("delivers due item on 201 and records accepted metrics", async () => {
    const sender: PushTransportSender = {
      sendNotification: vi.fn().mockResolvedValue({ statusCode: 201 }),
    };
    const metrics = await processPushDeliveries({ sender });

    expect(metrics.claimed).toBe(1);
    expect(metrics.accepted).toBe(1);
    expect(state.deliveries[0]?.state).toBe("accepted");
    expect(sender.sendNotification).toHaveBeenCalledTimes(1);
  });

  it("reclaims expired sending lease as terminal unknown without retry", async () => {
    state.deliveries = [
      {
        id: "del-stuck",
        eventId: "evt-1",
        subscriptionId: "sub-1",
        state: "sending",
        attemptCount: 1,
        nextAttemptAt: new Date(Date.now() - 120_000),
        leaseUntil: new Date(Date.now() - 10_000),
        claimToken: "old-claim",
        lastErrorCode: null,
      },
    ];
    const sender: PushTransportSender = {
      sendNotification: vi.fn(),
    };
    const metrics = await processPushDeliveries({ sender });

    expect(metrics.reclaimedSending).toBe(1);
    expect(metrics.claimed).toBe(0);
    expect(state.deliveries[0]?.state).toBe("unknown");
    expect(state.deliveries[0]?.lastErrorCode).toBe("SENDING_LEASE_EXPIRED");
    expect(sender.sendNotification).not.toHaveBeenCalled();
  });

  it("invalidates only target subscription and strips endpoint/keys on 410", async () => {
    const sender: PushTransportSender = {
      sendNotification: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("Gone"), { statusCode: 410 })),
    };
    const metrics = await processPushDeliveries({ sender });

    expect(metrics.invalidDevice).toBe(1);
    expect(state.deliveries[0]?.state).toBe("invalid_device");
    expect(state.sub?.state).toBe("invalid");
    expect(state.sub?.endpoint).toBeNull();
    expect(state.sub?.p256dh).toBeNull();
    expect(state.sub?.auth).toBeNull();
  });

  it("suppresses when session is expired or pre-send guard denies without sending HTTP", async () => {
    state.sessionValid = false;
    const sender: PushTransportSender = { sendNotification: vi.fn() };
    const m1 = await processPushDeliveries({ sender });
    expect(m1.suppressed).toBe(1);
    expect(state.deliveries[0]?.lastErrorCode).toBe("SESSION_EXPIRED_OR_REVOKED");
    expect(sender.sendNotification).not.toHaveBeenCalled();

    // Reset and test preSendGuard
    state.sessionValid = true;
    state.deliveries[0]!.state = "pending";
    const m2 = await processPushDeliveries({
      sender,
      preSendGuard: async () => ({ allow: false, reason: "ALREADY_CLOCKED_IN" }),
    });
    expect(m2.suppressed).toBe(1);
    expect(state.deliveries[0]?.lastErrorCode).toBe("ALREADY_CLOCKED_IN");
    expect(sender.sendNotification).not.toHaveBeenCalled();
  });

  it("aborts send when claim fence fails and marks expired events without HTTP", async () => {
    state.fencedSendingSucceeds = false;
    const sender: PushTransportSender = { sendNotification: vi.fn() };
    await processPushDeliveries({ sender });
    expect(sender.sendNotification).not.toHaveBeenCalled();

    // Expired event
    state.fencedSendingSucceeds = true;
    state.deliveries[0]!.state = "pending";
    state.eventExpiresAt = new Date(Date.now() - 1000);
    const m = await processPushDeliveries({ sender });
    expect(m.expired).toBe(1);
    expect(state.deliveries[0]?.state).toBe("expired");
    expect(sender.sendNotification).not.toHaveBeenCalled();
  });
});
