import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.mock("@/server/lib/performance/account-protection", () => ({
  isPerformanceAccount: async () => false,
  PROTECTED_ACCOUNT_MESSAGE: "terkunci",
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/lib/audit", () => ({ writeAuditLog: vi.fn() }));

class RedirectSignal extends Error {
  constructor(public readonly url: string) {
    super(`NEXT_REDIRECT:${url}`);
  }
}

const {
  redirectMock,
  headersMock,
  dbMock,
  getSessionMock,
  requireSessionMock,
  requirePermissionMock,
  getCurrentUserAccessMock,
  isFeatureEnabledForUserMock,
} = vi.hoisted(() => ({
  redirectMock: vi.fn((url: string) => {
    throw new RedirectSignal(url);
  }),
  headersMock: vi.fn(),
  dbMock: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    transaction: vi.fn(),
  },
  getSessionMock: vi.fn(),
  requireSessionMock: vi.fn(),
  requirePermissionMock: vi.fn(),
  getCurrentUserAccessMock: vi.fn(),
  isFeatureEnabledForUserMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("next/headers", () => ({ headers: headersMock }));
vi.mock("@/server/db", () => ({ db: dbMock }));
vi.mock("@/server/actions/auth", () => ({
  getSession: getSessionMock,
  requireSession: requireSessionMock,
  requirePermission: requirePermissionMock,
  getCurrentUserAccess: getCurrentUserAccessMock,
}));
vi.mock("@/server/lib/attendance-notification-rollout", () => ({
  isFeatureEnabledForUser: isFeatureEnabledForUserMock,
}));
vi.mock("@/server/actions/announcements", () => ({
  countUnreadAnnouncements: vi.fn().mockResolvedValue(0),
}));
vi.mock("@/server/actions/disposisi", () => ({
  countUnreadDisposisi: vi.fn().mockResolvedValue(0),
}));
vi.mock("@/server/actions/internal-chat", () => ({
  countUnreadChatMessages: vi.fn().mockResolvedValue(0),
}));
vi.mock("@/server/actions/systemSettings", () => ({
  getSystemSettings: vi
    .fn()
    .mockResolvedValue({ namaSistem: "ARKA", logoUrl: null }),
}));
vi.mock("@/server/actions/color-theme", () => ({
  getUserColorTheme: vi.fn().mockResolvedValue("default"),
}));
vi.mock("@/server/actions/profile", () => ({
  getMyAvatarUrl: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/components/layout/DashboardShell", () => ({
  DashboardShell: () => null,
}));
vi.mock("@/components/announcements/AnnouncementToastNotifier", () => ({
  AnnouncementToastNotifier: () => null,
}));
vi.mock("@/components/dashboard/DashboardContext", () => ({
  DashboardProvider: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/app/(auth)/login/LoginPageClient", () => ({
  LoginPageClient: (props: unknown) => props,
}));

import {
  attendanceNotificationRollouts,
  disposisi,
  notificationEvents,
  notificationPushDeliveries,
  notificationPushSettings,
  notificationPushSubscriptions,
  notifications,
  pejabatPenandatangan,
  suratKeluar,
  users,
} from "@/server/db/schema";
import { deletePegawai } from "@/server/actions/pegawai";
import { registerMyPushDevice } from "@/server/actions/pushSubscriptions";
import { proxy } from "@/proxy";
import DashboardLayout from "@/app/(dashboard)/layout";
import LoginPage from "@/app/(auth)/login/page";
import OpenNotificationEventPage from "@/app/(dashboard)/notifikasi/buka/[eventId]/page";

function makeValidPushKeys() {
  const p256dh = Buffer.alloc(65, 3);
  p256dh[0] = 0x04;
  const auth = Buffer.alloc(16, 7);
  return {
    p256dh: p256dh.toString("base64url"),
    auth: auth.toString("base64url"),
  };
}

describe("Fase 1 Review Fixes — F1-REV-04, F1-REV-05, F1-REV-06", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.WEB_PUSH_VAPID_PUBLIC_KEY = Buffer.alloc(65, 4).toString("base64url");
    process.env.WEB_PUSH_VAPID_PRIVATE_KEY = Buffer.alloc(32, 5).toString("base64url");
    process.env.WEB_PUSH_VAPID_SUBJECT = "mailto:admin@iai-jakarta.or.id";
    process.env.WEB_PUSH_VAPID_KEY_ID = "vapid-2026-q4";
    process.env.WEB_PUSH_ALLOWED_ORIGINS = "https://fcm.googleapis.com";
    isFeatureEnabledForUserMock.mockResolvedValue(true);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("F1-REV-04: deletePegawai succeeds when an eligible user still has tombstone notification_events, revoked push bindings, deliveries, and rollout updated_by", async () => {
    requirePermissionMock.mockResolvedValue({
      user: { id: "admin-1", name: "SuperAdmin" },
    });

    const dbState = {
      targetUser: {
        id: "user-clean-1",
        email: "clean@iai.test",
        namaLengkap: "Pegawai Baru",
      },
      events: [{ id: "evt-tombstone-1", userId: "user-clean-1" }],
      subscriptions: [{ id: "sub-revoked-1", userId: "user-clean-1", state: "revoked" }],
      deliveries: [{ id: "del-1", eventId: "evt-tombstone-1", subscriptionId: "sub-revoked-1" }],
      inbox: [{ id: "notif-1", userId: "user-clean-1" }],
      rolloutUpdatedBy: "user-clean-1" as string | null,
      userDeleted: false,
    };

    dbMock.select.mockImplementation(() => ({
      from: (table: unknown) => ({
        where: () => {
          if (table === users) {
            return Object.assign(Promise.resolve([dbState.targetUser]), {
              limit: () => Promise.resolve([dbState.targetUser]),
            });
          }
          if (table === pejabatPenandatangan) {
            return { limit: () => Promise.resolve([]) };
          }
          if (table === disposisi || table === suratKeluar) {
            return Promise.resolve([{ count: 0 }]);
          }
          return Promise.resolve([]);
        },
      }),
    }));

    dbMock.transaction.mockImplementation(
      async (cb: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          select: () => ({
            from: (table: unknown) => ({
              where: () => {
                if (table === notificationEvents) {
                  return Promise.resolve(dbState.events.map((e) => ({ id: e.id })));
                }
                if (table === notificationPushSubscriptions) {
                  return Promise.resolve(dbState.subscriptions.map((s) => ({ id: s.id })));
                }
                const empty = Promise.resolve([]);
                return Object.assign(empty, {
                  limit: () => empty,
                  for: () => empty,
                });
              },
            }),
          }),
          delete: (table: unknown) => ({
            where: () => {
              if (table === notificationPushDeliveries) {
                dbState.deliveries = [];
              } else if (table === notifications) {
                dbState.inbox = [];
              } else if (table === notificationPushSubscriptions) {
                dbState.subscriptions = [];
              } else if (table === notificationEvents) {
                dbState.events = [];
              } else if (table === users) {
                // Simulasikan penegakan FK: jika masih ada relasi, gagal!
                if (
                  dbState.events.length > 0 ||
                  dbState.subscriptions.length > 0 ||
                  dbState.deliveries.length > 0 ||
                  dbState.rolloutUpdatedBy === "user-clean-1"
                ) {
                  throw new Error("FK violation: user still referenced");
                }
                dbState.userDeleted = true;
              }
              return Promise.resolve([]);
            },
          }),
          update: (table: unknown) => ({
            set: (patch: Record<string, unknown>) => ({
              where: () => {
                if (table === attendanceNotificationRollouts) {
                  dbState.rolloutUpdatedBy = (patch.updatedBy as string | null) ?? null;
                }
                return Promise.resolve([]);
              },
            }),
          }),
        };
        return cb(tx);
      },
    );

    const result = await deletePegawai({ id: "user-clean-1" });
    expect(result).toEqual({ ok: true });
    expect(dbState.events).toHaveLength(0);
    expect(dbState.subscriptions).toHaveLength(0);
    expect(dbState.deliveries).toHaveLength(0);
    expect(dbState.inbox).toHaveLength(0);
    expect(dbState.rolloutUpdatedBy).toBeNull();
    expect(dbState.userDeleted).toBe(true);
  });

  it("F1-REV-05: stale session cookie preserves /notifikasi/buka/[eventId] across proxy -> DashboardLayout -> LoginPage -> OpenNotificationEventPage (owner & foreign)", async () => {
    // 1. Proxy menerima request dengan cookie stale (cookie ada tetapi sesi DB sudah expired)
    const request = new NextRequest(
      "https://arka.iai-jakarta.or.id/notifikasi/buka/evt-42?src=push",
      {
        headers: {
          cookie: "better-auth.session_token=stale-expired-token",
        },
      },
    );
    const proxyResponse = proxy(request);
    expect(proxyResponse.status).toBe(200);
    // NextResponse.next({ request: { headers } }) meneruskan header dengan prefix x-middleware-request-*
    const forwardedPathname = proxyResponse.headers.get(
      "x-middleware-request-x-pathname",
    );
    const forwardedReturnPath = proxyResponse.headers.get(
      "x-middleware-request-x-return-path",
    );
    expect(forwardedPathname).toBe("/notifikasi/buka/evt-42");
    expect(forwardedReturnPath).toBe("/notifikasi/buka/evt-42?src=push");

    // 2. DashboardLayout mengecek sesi DB (null karena stale) -> redirect ke /login?redirect=...
    headersMock.mockResolvedValue(
      new Headers({
        "x-pathname": forwardedPathname ?? "",
        "x-return-path": forwardedReturnPath ?? "",
      }),
    );
    getSessionMock.mockResolvedValueOnce(null);

    await expect(
      DashboardLayout({ children: null }),
    ).rejects.toThrowError(
      new RedirectSignal(
        "/login?redirect=%2Fnotifikasi%2Fbuka%2Fevt-42%3Fsrc%3Dpush",
      ),
    );

    // 3a. LoginPage sebelum login: mempertahankan redirectTo aman dan menolak protocol-relative
    getSessionMock.mockResolvedValueOnce(null);
    const loginElement = (await LoginPage({
      searchParams: Promise.resolve({ redirect: "/notifikasi/buka/evt-42?src=push" }),
    })) as { props: { redirectTo: string } };
    expect(loginElement.props.redirectTo).toBe("/notifikasi/buka/evt-42?src=push");

    getSessionMock.mockResolvedValueOnce(null);
    const evilElement = (await LoginPage({
      searchParams: Promise.resolve({ redirect: "//evil.example/phish" }),
    })) as { props: { redirectTo: string } };
    expect(evilElement.props.redirectTo).toBe("/dashboard");

    // F1-REV-09: repeated query (?redirect=/a&redirect=/b), dot-segment traversal ke //evil,
    // control char, backslash, dan loop /login semuanya fallback aman ke /dashboard
    for (const invalidRedirect of [
      ["/notifikasi/buka/evt-42", "/dashboard"],
      "/a/..//evil.example/phish",
      "/\\evil.example/phish",
      "/notifikasi\n//evil.example",
      "/login?redirect=/dashboard",
    ]) {
      getSessionMock.mockResolvedValueOnce(null);
      const rendered = (await LoginPage({
        searchParams: Promise.resolve({ redirect: invalidRedirect }),
      })) as { props: { redirectTo: string } };
      expect(rendered.props.redirectTo).toBe("/dashboard");

      // Dengan sesi aktif -> server redirect tetap fallback aman ke /dashboard
      getSessionMock.mockResolvedValueOnce({ user: { id: "user-owner" } });
      await expect(
        LoginPage({
          searchParams: Promise.resolve({ redirect: invalidRedirect }),
        }),
      ).rejects.toThrowError(new RedirectSignal("/dashboard"));
    }

    // 3b. LoginPage setelah sesi aktif -> redirect langsung ke path ternormalisasi + query
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-owner" } });
    await expect(
      LoginPage({
        searchParams: Promise.resolve({
          redirect: "/notifikasi/buka/../buka/evt-42?src=push",
        }),
      }),
    ).rejects.toThrowError(
      new RedirectSignal("/notifikasi/buka/evt-42?src=push"),
    );

    // 4a. Resolver /notifikasi/buka/evt-42 untuk pemilik sah (event push-only tanpa baris inbox)
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-owner" } });
    dbMock.select.mockImplementationOnce(() => ({
      from: (table: unknown) => ({
        where: () => ({
          limit: () => {
            expect(table).toBe(notificationEvents);
            return Promise.resolve([
              {
                id: "evt-42",
                userId: "user-owner",
                entityType: "disposisi",
                entityId: "disp-99",
              },
            ]);
          },
        }),
      }),
    }));
    dbMock.update.mockImplementationOnce(() => ({
      set: () => ({
        where: () => Promise.resolve([]),
      }),
    }));

    await expect(
      OpenNotificationEventPage({
        params: Promise.resolve({ eventId: "evt-42" }),
      }),
    ).rejects.toThrowError(new RedirectSignal("/disposisi?highlight=disp-99"));

    // 4b. Resolver /notifikasi/buka/evt-42 untuk user lain (bukan pemilik event) -> fallback aman /notifikasi
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-other" } });
    dbMock.select.mockImplementationOnce(() => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve([]),
        }),
      }),
    }));

    await expect(
      OpenNotificationEventPage({
        params: Promise.resolve({ eventId: "evt-42" }),
      }),
    ).rejects.toThrowError(new RedirectSignal("/notifikasi"));
  });

  it("F1-REV-06: registerMyPushDevice serializes concurrent two-tab registration, parallel new-session reconnect, and competing user without DB error", async () => {
    type SubRow = {
      id: string;
      userId: string;
      sessionId: string;
      endpointHash: string;
      state: "active" | "revoked";
      stateReason: string | null;
    };

    const subs: SubRow[] = [];
    let advisoryLockCalls = 0;
    let txQueue = Promise.resolve<unknown>(undefined);

    dbMock.transaction.mockImplementation(
      (cb: (tx: unknown) => Promise<unknown>) => {
        // Simulasikan serialisasi pg_advisory_xact_lock per endpoint_hash
        const run = txQueue.then(async () => {
          let heldLock = false;
          const tx = {
            execute: vi.fn(async () => {
              advisoryLockCalls++;
              heldLock = true;
              return [];
            }),
            select: () => ({
              from: (table: unknown) => ({
                where: () => ({
                  limit: () => {
                    if (table === notificationPushSubscriptions) {
                      const active = subs.find((s) => s.state === "active");
                      return Promise.resolve(active ? [active] : []);
                    }
                    return Promise.resolve([]);
                  },
                }),
              }),
            }),
            insert: (table: unknown) => ({
              values: (val: Record<string, unknown>) => {
                if (table === notificationPushSubscriptions) {
                  return {
                    onConflictDoNothing: () => ({
                      returning: () => {
                        expect(heldLock).toBe(true);
                        const existingActive = subs.find(
                          (s) =>
                            s.endpointHash === String(val.endpointHash) &&
                            s.state === "active",
                        );
                        if (existingActive) {
                          return Promise.resolve([]);
                        }
                        const row: SubRow = {
                          id: String(val.id),
                          userId: String(val.userId),
                          sessionId: String(val.sessionId),
                          endpointHash: String(val.endpointHash),
                          state: "active",
                          stateReason: null,
                        };
                        subs.push(row);
                        return Promise.resolve([{ id: row.id }]);
                      },
                    }),
                  };
                }
                if (table === notificationPushSettings) {
                  return {
                    onConflictDoUpdate: () => Promise.resolve([]),
                  };
                }
                return Promise.resolve([]);
              },
            }),
            update: (table: unknown) => ({
              set: (patch: Record<string, unknown>) => ({
                where: () => {
                  if (table === notificationPushSubscriptions && patch.state === "revoked") {
                    for (const row of subs) {
                      if (row.state === "active") {
                        row.state = "revoked";
                        row.stateReason = String(patch.stateReason ?? "");
                      }
                    }
                  }
                  return Promise.resolve([]);
                },
              }),
            }),
          };

          return cb(tx);
        });
        txQueue = run.catch(() => undefined);
        return run;
      },
    );

    const keys = makeValidPushKeys();
    const payload = {
      endpoint: "https://fcm.googleapis.com/fcm/send/shared-device-token",
      p256dh: keys.p256dh,
      auth: keys.auth,
      label: "Chrome Desktop",
    };

    // Skenario 1: Dua tab user sama & sesi sama registrasi paralel untuk pertama kali
    requireSessionMock.mockResolvedValue({
      user: { id: "user-A" },
      session: { id: "sess-A-1" },
    });

    const [tab1, tab2] = await Promise.all([
      registerMyPushDevice(payload),
      registerMyPushDevice(payload),
    ]);

    expect(tab1.ok).toBe(true);
    expect(tab2.ok).toBe(true);
    if (tab1.ok && tab2.ok) {
      expect(tab1.bindingId).toBe(tab2.bindingId);
    }
    expect(subs.filter((s) => s.state === "active")).toHaveLength(1);
    expect(advisoryLockCalls).toBe(2);

    // Skenario 2: Dua tab user sama reconnect paralel pada sesi BARU (sess-A-2)
    requireSessionMock.mockResolvedValue({
      user: { id: "user-A" },
      session: { id: "sess-A-2" },
    });

    const [reconn1, reconn2] = await Promise.all([
      registerMyPushDevice(payload),
      registerMyPushDevice(payload),
    ]);

    expect(reconn1.ok).toBe(true);
    expect(reconn2.ok).toBe(true);
    if (reconn1.ok && reconn2.ok) {
      expect(reconn1.bindingId).toBe(reconn2.bindingId);
      expect(reconn1.sessionId).toBe("sess-A-2");
    }
    expect(subs.filter((s) => s.state === "active")).toHaveLength(1);
    expect(subs.filter((s) => s.state === "revoked")).toHaveLength(1);

    // Skenario 3: User berbeda mencoba mengambil endpoint aktif yang sama -> ditolak bersih
    requireSessionMock.mockResolvedValue({
      user: { id: "user-B" },
      session: { id: "sess-B-1" },
    });

    const hijackAttempt = await registerMyPushDevice(payload);
    expect(hijackAttempt).toMatchObject({
      ok: false,
      code: "ENDPOINT_BOUND_OTHER_USER",
    });
  });
});
