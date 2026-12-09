import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOTIFICATION_TYPES, type NotificationType } from "@/lib/notifications";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/email/template-engine", () => ({ sendTemplatedEmail: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));

interface MockState {
  rolloutMode: "off" | "pilot" | "on";
  pilotUsers: Set<string>;
  users: Map<string, { id: string; isActive: boolean }>;
  inAppPrefs: Map<string, boolean>;
  pushMaster: Map<string, boolean>;
  pushTypeOverrides: Map<string, boolean>;
  subscriptions: Array<{
    id: string;
    userId: string;
    sessionId: string;
    endpoint: string | null;
    state: string;
  }>;
  sessions: Map<string, { id: string; userId: string; expiresAt: Date }>;
  events: Array<{
    id: string;
    userId: string;
    eventKey: string;
    type: NotificationType;
    entityType: string | null;
    entityId: string | null;
    emailState: string | null;
  }>;
  inbox: Array<{
    id: string;
    userId: string;
    type: NotificationType;
    eventId: string | null;
    isEmailSent: boolean;
  }>;
  deliveries: Array<{
    id: string;
    eventId: string;
    subscriptionId: string;
    state: string;
  }>;
}

const mockState: MockState = {
  rolloutMode: "on",
  pilotUsers: new Set(),
  users: new Map(),
  inAppPrefs: new Map(),
  pushMaster: new Map(),
  pushTypeOverrides: new Map(),
  subscriptions: [],
  sessions: new Map(),
  events: [],
  inbox: [],
  deliveries: [],
};

const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    transaction: vi.fn(),
    insert: vi.fn(),
    select: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("@/server/db", () => ({ db: dbMock }));

import {
  attendanceNotificationRollouts,
  attendanceNotificationRolloutUsers,
  notificationEvents,
  notificationPreferences,
  notificationPushDeliveries,
  notificationPushSettings,
  notificationPushSubscriptions,
  notificationPushTypePreferences,
  notifications,
  users,
} from "@/server/db/schema";
import {
  buildNotificationEventKey,
  dispatchNotificationEventEmail,
  emitNotification,
  emitNotificationBulk,
} from "@/server/lib/notifications";

function makeFullPrefRow(userId: string, inAppValue: boolean) {
  return {
    id: 1,
    userId,
    inAppDisposisiBaru: inAppValue,
    inAppDisposisiDeadline: inAppValue,
    inAppSuratKeluarApproval: inAppValue,
    inAppSuratKeluarRevisi: inAppValue,
    inAppSuratKeluarSelesai: inAppValue,
    inAppSuratMasukBaru: inAppValue,
    inAppProjectInvitation: inAppValue,
    inAppProjectMention: inAppValue,
    inAppProjectUpdate: inAppValue,
    inAppHonorariumStatus: inAppValue,
    inAppCutiApproval: inAppValue,
    inAppCutiStatus: inAppValue,
    inAppAbsensiCorrectionRequested: inAppValue,
    inAppAbsensiCorrectionStatus: inAppValue,
    inAppSystem: inAppValue,
    emailDisposisiBaru: true,
    emailDisposisiDeadline: true,
    emailSuratKeluarApproval: false,
    emailSuratKeluarRevisi: false,
    emailSuratKeluarSelesai: false,
    emailSuratMasukBaru: false,
    emailProjectInvitation: false,
    emailProjectMention: false,
    emailProjectUpdate: false,
    emailHonorariumStatus: false,
    emailCutiApproval: false,
    emailCutiStatus: false,
    emailSystem: false,
    deadlineReminderDays: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function createFakeExecutor() {
  const exec = {
    select: () => ({
      from: (table: unknown) => {
        const resolveRows = () => {
          if (table === attendanceNotificationRollouts) {
            return [{ mode: mockState.rolloutMode }];
          }
          if (table === attendanceNotificationRolloutUsers) {
            return Array.from(mockState.pilotUsers).map((userId) => ({ userId }));
          }
          if (table === users) {
            return Array.from(mockState.users.values());
          }
          if (table === notificationPreferences) {
            return Array.from(mockState.inAppPrefs.entries()).map(([uid, val]) =>
              makeFullPrefRow(uid, val),
            );
          }
          if (table === notificationPushSettings) {
            return Array.from(mockState.pushMaster.entries()).map(
              ([userId, enabled]) => ({ userId, enabled }),
            );
          }
          if (table === notificationPushTypePreferences) {
            return Array.from(mockState.pushTypeOverrides.entries()).map(
              ([composite, enabled]) => {
                const [userId, type] = composite.split(":");
                return { userId, type, enabled };
              },
            );
          }
          if (table === notificationPushSubscriptions) {
            const now = Date.now();
            return mockState.subscriptions
              .filter((sub) => {
                if (sub.state !== "active" || !sub.endpoint) return false;
                const sess = mockState.sessions.get(sub.sessionId);
                return Boolean(sess && sess.expiresAt.getTime() > now);
              })
              .map((sub) => ({ id: sub.id, userId: sub.userId }));
          }
          if (table === notificationEvents) {
            return mockState.events.map((e) => ({ id: e.id }));
          }
          return [];
        };

        const chainable = {
          where: () => {
            const rows = resolveRows();
            return Object.assign(Promise.resolve(rows), {
              limit: () => Promise.resolve(rows.slice(0, 1)),
            });
          },
          innerJoin: () => ({
            where: () => Promise.resolve(resolveRows()),
          }),
        };
        return chainable;
      },
    }),

    insert: (table: unknown) => ({
      values: (rawValues: unknown) => {
        const list = Array.isArray(rawValues) ? rawValues : [rawValues];
        const inserted: Array<Record<string, unknown>> = [];

        if (table === notificationEvents) {
          for (const item of list as Array<Record<string, unknown>>) {
            const dup = mockState.events.find(
              (e) => e.userId === item.userId && e.eventKey === item.eventKey,
            );
            if (!dup) {
              const row = {
                id: String(item.id),
                userId: String(item.userId),
                eventKey: String(item.eventKey),
                type: item.type as NotificationType,
                entityType: (item.entityType as string | null) ?? null,
                entityId: (item.entityId as string | null) ?? null,
                emailState: null,
              };
              mockState.events.push(row);
              inserted.push(row);
            }
          }
        } else if (table === notifications) {
          for (const item of list as Array<Record<string, unknown>>) {
            const dup =
              item.eventId &&
              mockState.inbox.find((n) => n.eventId === item.eventId);
            if (!dup) {
              const row = {
                id: String(item.id),
                userId: String(item.userId),
                type: item.type as NotificationType,
                eventId: (item.eventId as string | null) ?? null,
                isEmailSent: false,
              };
              mockState.inbox.push(row);
              inserted.push(row);
            }
          }
        } else if (table === notificationPushDeliveries) {
          for (const item of list as Array<Record<string, unknown>>) {
            const dup = mockState.deliveries.find(
              (d) =>
                d.eventId === item.eventId &&
                d.subscriptionId === item.subscriptionId,
            );
            if (!dup) {
              const row = {
                id: String(item.id),
                eventId: String(item.eventId),
                subscriptionId: String(item.subscriptionId),
                state: String(item.state),
              };
              mockState.deliveries.push(row);
              inserted.push(row);
            }
          }
        }

        const resultObj = {
          onConflictDoNothing: () => ({
            returning: () => Promise.resolve(inserted),
          }),
          returning: () => Promise.resolve(inserted),
        };
        return resultObj;
      },
    }),

    update: (table: unknown) => ({
      set: (patch: Record<string, unknown>) => ({
        where: () => {
          if (table === notificationEvents) {
            const target = mockState.events[mockState.events.length - 1];
            if (patch.emailState === "claimed") {
              if (!target || target.emailState !== null) {
                return { returning: () => Promise.resolve([]) };
              }
              target.emailState = "claimed";
              return { returning: () => Promise.resolve([{ id: target.id }]) };
            }
            if (target && typeof patch.emailState === "string") {
              target.emailState = patch.emailState;
            }
            return Promise.resolve([]);
          }
          if (table === notifications && patch.isEmailSent === true) {
            for (const row of mockState.inbox) {
              row.isEmailSent = true;
            }
          }
          return Promise.resolve([]);
        },
      }),
    }),
  };

  return exec;
}

describe("Notification Engine (F1.1 & F1.2 — N-01, N-02)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.rolloutMode = "on";
    mockState.pilotUsers = new Set();
    mockState.users = new Map([
      ["user-1", { id: "user-1", isActive: true }],
      ["user-2", { id: "user-2", isActive: true }],
    ]);
    mockState.inAppPrefs = new Map([["user-1", true]]);
    mockState.pushMaster = new Map([["user-1", true]]);
    mockState.pushTypeOverrides = new Map();
    mockState.subscriptions = [
      {
        id: "sub-1",
        userId: "user-1",
        sessionId: "sess-1",
        endpoint: "https://fcm.googleapis.com/fcm/send/token-1",
        state: "active",
      },
    ];
    mockState.sessions = new Map([
      [
        "sess-1",
        {
          id: "sess-1",
          userId: "user-1",
          expiresAt: new Date(Date.now() + 3600_000),
        },
      ],
    ]);
    mockState.events = [];
    mockState.inbox = [];
    mockState.deliveries = [];

    const exec = createFakeExecutor();
    dbMock.transaction.mockImplementation(
      async (cb: (tx: unknown) => Promise<unknown>) => cb(exec),
    );
    dbMock.select.mockImplementation(exec.select);
    dbMock.insert.mockImplementation(exec.insert);
    dbMock.update.mockImplementation(exec.update);
  });

  it("N-01: supports all 15 notification types and delivers push even when in-app is OFF", async () => {
    mockState.inAppPrefs.set("user-1", false);
    mockState.pushMaster.set("user-1", true);

    for (const type of NOTIFICATION_TYPES) {
      const result = await emitNotification({
        userId: "user-1",
        type,
        title: `Judul ${type}`,
        message: `Pesan ${type}`,
        entitasType: "disposisi",
        entitasId: `ent-${type}`,
        eventKey: buildNotificationEventKey("test", type, "v1"),
      });

      expect(result.accepted).toBe(true);
      expect(result.duplicate).toBe(false);
      expect(result.inboxId).toBeNull();
      expect(result.enqueuedPushCount).toBe(1);
    }

    expect(mockState.events).toHaveLength(15);
    expect(mockState.inbox).toHaveLength(0);
    expect(mockState.deliveries).toHaveLength(15);
  });

  it("N-01: respects push master off, per-type override off, and rollout off/pilot", async () => {
    // Master OFF -> inbox created, push = 0
    mockState.inAppPrefs.set("user-1", true);
    mockState.pushMaster.set("user-1", false);

    const r1 = await emitNotification({
      userId: "user-1",
      type: "system",
      title: "Info",
      message: "Master off",
      eventKey: "test:master-off",
    });
    expect(r1.inboxId).not.toBeNull();
    expect(r1.enqueuedPushCount).toBe(0);

    // Master ON, type override OFF -> push = 0
    mockState.pushMaster.set("user-1", true);
    mockState.pushTypeOverrides.set("user-1:system", false);
    const r2 = await emitNotification({
      userId: "user-1",
      type: "system",
      title: "Info",
      message: "Type off",
      eventKey: "test:type-off",
    });
    expect(r2.enqueuedPushCount).toBe(0);

    // Rollout pilot without user-1 -> push = 0
    mockState.pushTypeOverrides.clear();
    mockState.rolloutMode = "pilot";
    const r3 = await emitNotification({
      userId: "user-1",
      type: "cuti_approval",
      title: "Cuti",
      message: "Pilot excluded",
      eventKey: "test:pilot-excluded",
    });
    expect(r3.enqueuedPushCount).toBe(0);

    // Add user-1 to pilot -> push = 1
    mockState.pilotUsers.add("user-1");
    const r4 = await emitNotification({
      userId: "user-1",
      type: "cuti_approval",
      title: "Cuti",
      message: "Pilot included",
      eventKey: "test:pilot-included",
    });
    expect(r4.enqueuedPushCount).toBe(1);
  });

  it("N-02: deduplicates replay by (userId, eventKey) even after inbox deletion", async () => {
    const first = await emitNotification({
      userId: "user-1",
      type: "disposisi_baru",
      title: "Disposisi Baru",
      message: "Detail",
      entitasType: "disposisi",
      entitasId: "disp-1",
      eventKey: buildNotificationEventKey("disposisi-baru", "disp-1"),
    });
    expect(first.accepted).toBe(true);
    expect(mockState.inbox).toHaveLength(1);
    expect(mockState.deliveries).toHaveLength(1);

    // Hapus baris inbox (simulasi delete/prune inbox)
    mockState.inbox.length = 0;

    // Replay dengan key yang sama -> tetap terdeduplikasi
    const replay = await emitNotification({
      userId: "user-1",
      type: "disposisi_baru",
      title: "Disposisi Baru",
      message: "Detail",
      entitasType: "disposisi",
      entitasId: "disp-1",
      eventKey: buildNotificationEventKey("disposisi-baru", "disp-1"),
    });
    expect(replay.accepted).toBe(false);
    expect(replay.duplicate).toBe(true);
    expect(mockState.inbox).toHaveLength(0);
    expect(mockState.deliveries).toHaveLength(1);
  });

  it("N-01/N-02: emitNotificationBulk deduplicates in-memory and delivers to push-only recipients", async () => {
    mockState.inAppPrefs.set("user-1", false);
    mockState.inAppPrefs.set("user-2", true);
    mockState.pushMaster.set("user-1", true);
    mockState.pushMaster.set("user-2", false);

    const bulk = await emitNotificationBulk([
      {
        userId: "user-1",
        type: "system",
        title: "Pengumuman",
        message: "A",
        entitasType: "announcement",
        entitasId: "ann-1",
        eventKey: "announcement-publish:ann-1:v1",
      },
      // Duplicate in same batch
      {
        userId: "user-1",
        type: "system",
        title: "Pengumuman",
        message: "A",
        entitasType: "announcement",
        entitasId: "ann-1",
        eventKey: "announcement-publish:ann-1:v1",
      },
      {
        userId: "user-2",
        type: "system",
        title: "Pengumuman",
        message: "A",
        entitasType: "announcement",
        entitasId: "ann-1",
        eventKey: "announcement-publish:ann-1:v1",
      },
    ]);

    expect(bulk.acceptedCount).toBe(2);
    expect(bulk.duplicateCount).toBe(1);
    expect(bulk.inboxInsertedCount).toBe(1); // hanya user-2
    expect(bulk.enqueuedPushCount).toBe(1); // hanya user-1
  });

  it("N-02: email atomic claim runs transport once and records unknown on transport error", async () => {
    const emitted = await emitNotification({
      userId: "user-1",
      type: "surat_keluar_approval",
      title: "Approval",
      message: "Mohon review",
      eventKey: "surat-keluar-approval:sk-1:t1",
    });

    const sendOk = vi.fn().mockResolvedValue(undefined);
    const first = await dispatchNotificationEventEmail(emitted.eventId, sendOk);
    const replay = await dispatchNotificationEventEmail(emitted.eventId, sendOk);

    expect(first).toBe("accepted");
    expect(replay).toBe("skipped");
    expect(sendOk).toHaveBeenCalledTimes(1);
    expect(mockState.events[0]?.emailState).toBe("accepted");

    // Event kedua dengan error transport -> terminal unknown, tidak dikirim ulang
    const emitted2 = await emitNotification({
      userId: "user-1",
      type: "surat_keluar_revisi",
      title: "Revisi",
      message: "Catatan",
      eventKey: "surat-keluar-revisi:sk-1:t2",
    });
    const sendFail = vi.fn().mockRejectedValue(new Error("SMTP timeout"));
    const failedOutcome = await dispatchNotificationEventEmail(
      emitted2.eventId,
      sendFail,
    );
    const replayAfterFail = await dispatchNotificationEventEmail(
      emitted2.eventId,
      sendFail,
    );
    expect(failedOutcome).toBe("unknown");
    expect(replayAfterFail).toBe("skipped");
    expect(sendFail).toHaveBeenCalledTimes(1);
    expect(mockState.events[1]?.emailState).toBe("unknown");
  });

  it("F1-REV-03: preserves baseline inbox for legacy direct producers when rollout is off and inAppSystem is off, until D-02 flag is enabled", async () => {
    const prevFlag = process.env.NOTIFICATION_ENFORCE_DIRECT_INAPP_PREF;
    try {
      delete process.env.NOTIFICATION_ENFORCE_DIRECT_INAPP_PREF;
      mockState.rolloutMode = "off";
      mockState.inAppPrefs.set("user-1", false);
      mockState.pushMaster.set("user-1", true);

      // Legacy direct producer (Chat/Pengumuman) -> inbox tetap masuk meski inAppSystem=false & rollout=off
      const legacyOff = await emitNotification({
        userId: "user-1",
        type: "system",
        title: "Pesan Chat",
        message: "Halo",
        entitasType: "internal_chat",
        entitasId: "msg-1",
        eventKey: buildNotificationEventKey("internal-chat", "msg-1"),
        legacyAlwaysInApp: true,
      });
      expect(legacyOff.accepted).toBe(true);
      expect(legacyOff.inboxId).not.toBeNull();
      expect(legacyOff.enqueuedPushCount).toBe(0);

      // Bulk legacy direct producer (Pengumuman) -> inbox tetap masuk meski inAppSystem=false & rollout=off
      const bulkLegacy = await emitNotificationBulk([
        {
          userId: "user-1",
          type: "system",
          title: "Pengumuman",
          message: "Isi",
          entitasType: "announcement",
          entitasId: "ann-rev-03",
          eventKey: buildNotificationEventKey("announcement-publish", "ann-rev-03", "1"),
          legacyAlwaysInApp: true,
        },
      ]);
      expect(bulkLegacy.inboxInsertedCount).toBe(1);
      expect(bulkLegacy.enqueuedPushCount).toBe(0);

      // Saat rollout ON dan user eligible push, inbox tetap masuk (D-02 belum aktif) DAN push juga diantrekan
      mockState.rolloutMode = "on";
      const legacyWithPush = await emitNotification({
        userId: "user-1",
        type: "system",
        title: "Pesan Chat 2",
        message: "Halo 2",
        entitasType: "internal_chat",
        entitasId: "msg-2",
        eventKey: buildNotificationEventKey("internal-chat", "msg-2"),
        legacyAlwaysInApp: true,
      });
      expect(legacyWithPush.inboxId).not.toBeNull();
      expect(legacyWithPush.enqueuedPushCount).toBe(1);

      // Setelah D-02 disetujui dan flag diaktifkan -> push-only tanpa inbox saat inAppSystem=false
      process.env.NOTIFICATION_ENFORCE_DIRECT_INAPP_PREF = "true";
      const enforcedPushOnly = await emitNotification({
        userId: "user-1",
        type: "system",
        title: "Pesan Chat 3",
        message: "Halo 3",
        entitasType: "internal_chat",
        entitasId: "msg-3",
        eventKey: buildNotificationEventKey("internal-chat", "msg-3"),
        legacyAlwaysInApp: true,
      });
      expect(enforcedPushOnly.inboxId).toBeNull();
      expect(enforcedPushOnly.enqueuedPushCount).toBe(1);
    } finally {
      if (prevFlag === undefined) {
        delete process.env.NOTIFICATION_ENFORCE_DIRECT_INAPP_PREF;
      } else {
        process.env.NOTIFICATION_ENFORCE_DIRECT_INAPP_PREF = prevFlag;
      }
    }
  });

  it("rejects invalid empty event keys", () => {
    expect(() => buildNotificationEventKey("", "id-1")).toThrow();
    expect(() => buildNotificationEventKey("ns", null, undefined, "")).toThrow();
    expect(buildNotificationEventKey("cuti", "c1", "step-1", "approved")).toBe(
      "cuti:c1:step-1:approved",
    );
  });
});
