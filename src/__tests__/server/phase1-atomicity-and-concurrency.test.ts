import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/lib/dashboard-revalidate", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/lib/storage", () => ({
  deleteObject: vi.fn(),
  getPresignedUrl: vi.fn(),
  getUploadKeyFromUrl: vi.fn(),
}));
vi.mock("@/server/lib/google-calendar", () => ({
  syncAnnouncementEvent: vi.fn(),
  deleteAnnouncementEvent: vi.fn(),
}));
vi.mock("@/lib/email/template-engine", () => ({
  sendTemplatedEmail: vi.fn().mockResolvedValue({ success: true }),
}));

const {
  dbMock,
  requireSessionMock,
  requirePermissionMock,
  emitNotificationMock,
  emitNotificationBulkMock,
  emitSuratKeluarApprovalInTxMock,
  emitSuratKeluarRevisiInTxMock,
} = vi.hoisted(() => ({
  dbMock: {
    transaction: vi.fn(),
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  requireSessionMock: vi.fn(),
  requirePermissionMock: vi.fn(),
  emitNotificationMock: vi.fn(),
  emitNotificationBulkMock: vi.fn(),
  emitSuratKeluarApprovalInTxMock: vi.fn(),
  emitSuratKeluarRevisiInTxMock: vi.fn(),
}));

vi.mock("@/server/db", () => ({ db: dbMock }));
vi.mock("@/server/actions/auth", () => ({
  requireSession: requireSessionMock,
  requirePermission: requirePermissionMock,
  getCurrentUserAccess: vi.fn().mockResolvedValue({
    role: "admin",
    capabilities: ["announcement:create", "announcement:update", "suratKeluar:update", "suratKeluar:approve"],
    isSuperAdmin: true,
  }),
}));
vi.mock("@/server/lib/notifications", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/lib/notifications")>();
  return {
    ...actual,
    emitNotification: emitNotificationMock,
    emitNotificationBulk: emitNotificationBulkMock,
    emitSuratKeluarApprovalInTx: emitSuratKeluarApprovalInTxMock,
    emitSuratKeluarRevisiInTx: emitSuratKeluarRevisiInTxMock,
    revalidateNotificationPaths: vi.fn(),
  };
});

import {
  announcements,
  auditLog,
  internalChatMessages,
  pejabatPenandatangan,
  suratKeluar,
  users,
} from "@/server/db/schema";
import { sendChatMessage } from "@/server/actions/internal-chat";
import { createAnnouncement, updateAnnouncement } from "@/server/actions/announcements";
import { ajukanPersetujuan, tolakSurat } from "@/server/actions/suratKeluar";

describe("Fase 1 Review Fixes — F1-REV-01 (Atomicity) & F1-REV-02 (Parallel Transitions)", () => {
  const dialect = new PgDialect();

  beforeEach(() => {
    vi.clearAllMocks();
    requireSessionMock.mockResolvedValue({
      user: { id: "user-sender", name: "Pengirim Satu", namaLengkap: "Pengirim Satu" },
    });
    requirePermissionMock.mockResolvedValue({
      user: { id: "user-sender", name: "Pengirim Satu", namaLengkap: "Pengirim Satu" },
    });
  });

  it("F1-REV-01 (Chat): rollback message insert when emitNotification throws, then clean retry inserts exactly 1 message & 1 event", async () => {
    const committedMessages: Array<{ id: string; body: string }> = [];
    const committedEvents: Array<{ eventKey: string }> = [];
    let nextId = 1;

    dbMock.transaction.mockImplementation(
      async (cb: (tx: unknown) => Promise<unknown>) => {
        const draftMessages = [...committedMessages];
        const draftEvents = [...committedEvents];
        const tx = {
          insert: (table: unknown) => ({
            values: (val: Record<string, unknown>) => ({
              returning: () => {
                if (table === internalChatMessages) {
                  const row = {
                    id: `chat-${nextId++}`,
                    senderId: String(val.senderId),
                    receiverId: String(val.receiverId),
                    body: String(val.body),
                    attachmentUrl: null,
                    attachmentName: null,
                    attachmentType: null,
                    replyToId: null,
                    replyToPreview: null,
                    reactions: {},
                    isRead: false,
                    isEdited: false,
                    isDeleted: false,
                    createdAt: new Date(),
                  };
                  draftMessages.push({ id: row.id, body: row.body });
                  return Promise.resolve([row]);
                }
                return Promise.resolve([]);
              },
            }),
          }),
          select: () => ({
            from: (table: unknown) => ({
              where: () => ({
                limit: () => {
                  if (table === users) {
                    return Promise.resolve([{ namaLengkap: "Pengirim Satu" }]);
                  }
                  return Promise.resolve([]);
                },
              }),
            }),
          }),
          __draftEvents: draftEvents,
        };

        const result = await cb(tx);
        committedMessages.splice(0, committedMessages.length, ...draftMessages);
        committedEvents.splice(0, committedEvents.length, ...draftEvents);
        return result;
      },
    );

    // Percobaan pertama: emitNotification gagal di dalam transaksi -> harus rollback pesan
    emitNotificationMock.mockRejectedValueOnce(new Error("Emit DB failure"));
    await expect(
      sendChatMessage({ receiverId: "user-receiver", body: "Halo penting" }),
    ).rejects.toThrow("Emit DB failure");
    expect(committedMessages).toHaveLength(0);
    expect(committedEvents).toHaveLength(0);

    // Percobaan ulang (retry dari UI): berhasil penuh dengan tepat 1 pesan dan 1 event
    emitNotificationMock.mockImplementationOnce(
      async (input: { eventKey: string }, executor: { __draftEvents?: Array<{ eventKey: string }> }) => {
        expect(executor).toBeDefined();
        executor.__draftEvents?.push({ eventKey: input.eventKey });
        return {
          accepted: true,
          duplicate: false,
          eventId: "evt-chat-1",
          inboxId: "notif-1",
          enqueuedPushCount: 0,
        };
      },
    );

    const retry = await sendChatMessage({
      receiverId: "user-receiver",
      body: "Halo penting",
    });
    expect(retry.ok).toBe(true);
    expect(committedMessages).toHaveLength(1);
    expect(committedEvents).toHaveLength(1);
    expect(committedEvents[0]?.eventKey).toBe(
      `internal-chat:${committedMessages[0]?.id}`,
    );
  });

  it("F1-REV-01 (Pengumuman): rollback announcement insert when emitNotificationBulk fails (never swallowed), then clean retry succeeds once", async () => {
    const committedAnnouncements: Array<{ id: string; title: string; status: string }> = [];
    const committedBatches: Array<Array<{ eventKey: string }>> = [];
    let auditSeq = 100;

    dbMock.transaction.mockImplementation(
      async (cb: (tx: unknown) => Promise<unknown>) => {
        const draftAnnouncements = [...committedAnnouncements];
        const draftBatches = [...committedBatches];
        const tx = {
          insert: (table: unknown) => ({
            values: (val: Record<string, unknown>) => ({
              returning: () => {
                if (table === announcements) {
                  const row = {
                    id: String(val.id),
                    title: String(val.title),
                    status: String(val.status),
                  };
                  draftAnnouncements.push(row);
                  return Promise.resolve([row]);
                }
                if (table === auditLog) {
                  return Promise.resolve([{ id: auditSeq++ }]);
                }
                return Promise.resolve([]);
              },
            }),
          }),
          select: () => ({
            from: (table: unknown) => ({
              where: () => {
                if (table === users) {
                  return Promise.resolve([{ id: "user-target-1", role: "staff" }]);
                }
                return Promise.resolve([]);
              },
            }),
          }),
          __draftBatches: draftBatches,
        };

        const result = await cb(tx);
        committedAnnouncements.splice(0, committedAnnouncements.length, ...draftAnnouncements);
        committedBatches.splice(0, committedBatches.length, ...draftBatches);
        return result;
      },
    );

    const payload = {
      title: "Rapat Bulanan",
      description: "<p>Agenda rapat</p>",
      startDate: "2026-12-10",
      endDate: "2026-12-15",
      audience: { all: true, roles: [], divisiIds: [] },
      attachments: [],
      isPinned: false,
      requiresAck: false,
      status: "published" as const,
    };

    // Percobaan pertama gagal saat emitNotificationBulk -> tidak ditelan, rollback penuh
    emitNotificationBulkMock.mockRejectedValueOnce(new Error("Bulk emit failed"));
    await expect(createAnnouncement(payload)).rejects.toThrow("Bulk emit failed");
    expect(committedAnnouncements).toHaveLength(0);
    expect(committedBatches).toHaveLength(0);

    // Retry berhasil -> 1 pengumuman & 1 batch notifikasi
    emitNotificationBulkMock.mockImplementationOnce(
      async (
        items: Array<{ eventKey: string }>,
        executor: { __draftBatches?: Array<Array<{ eventKey: string }>> },
      ) => {
        expect(executor).toBeDefined();
        executor.__draftBatches?.push(items);
        return {
          acceptedCount: items.length,
          duplicateCount: 0,
          inboxInsertedCount: items.length,
          enqueuedPushCount: 0,
          results: [],
        };
      },
    );

    const retry = await createAnnouncement(payload);
    expect(retry.ok).toBe(true);
    expect(committedAnnouncements).toHaveLength(1);
    expect(committedBatches).toHaveLength(1);
    expect(committedBatches[0]?.[0]?.eventKey).toMatch(
      new RegExp(`^announcement-publish:${committedAnnouncements[0]?.id}:\\d+$`),
    );
  });

  it("F1-REV-02 (Surat Keluar): two parallel ajukanPersetujuan calls emit only ONCE, while repeated valid transitions produce distinct persisted transition IDs", async () => {
    const suratId = "11111111-1111-4111-8111-111111111111";
    const state = {
      surat: {
        id: suratId,
        status: "draft",
        perihal: "Undangan Rapat",
        tujuan: "Anggota IAI",
        dibuatOleh: "user-sender",
        pejabatId: "pejabat-1",
        prosesViaSimpeg: false,
      },
      auditSeq: 500,
    };
    const emittedApprovalKeys: string[] = [];
    const emittedRevisiKeys: string[] = [];
    let txQueue = Promise.resolve<unknown>(undefined);

    emitSuratKeluarApprovalInTxMock.mockImplementation(
      async (params: { suratId: string; transitionId: string }) => {
        emittedApprovalKeys.push(`${params.suratId}:${params.transitionId}`);
        return async () => {};
      },
    );
    emitSuratKeluarRevisiInTxMock.mockImplementation(
      async (params: { suratId: string; transitionId: string }) => {
        emittedRevisiKeys.push(`${params.suratId}:${params.transitionId}`);
        return async () => {};
      },
    );

    dbMock.transaction.mockImplementation(
      (cb: (tx: unknown) => Promise<unknown>) => {
        const current = txQueue.then(async () => {
          const draft = structuredClone(state);
          let locked = false;
          const tx = {
            select: () => ({
              from: (table: unknown) => ({
                where: () => {
                  const rows =
                    table === suratKeluar
                      ? [structuredClone(draft.surat)]
                      : table === pejabatPenandatangan
                        ? [{ userId: "user-pejabat" }]
                        : [];
                  return Object.assign(Promise.resolve(rows), {
                    limit: () => Promise.resolve(rows.slice(0, 1)),
                    for: () => {
                      if (table === suratKeluar) locked = true;
                      return Promise.resolve(rows);
                    },
                  });
                },
              }),
            }),
            update: (table: unknown) => ({
              set: (patch: Record<string, unknown>) => ({
                where: (filter: SQL) => ({
                  returning: () => {
                    if (table !== suratKeluar) return Promise.resolve([]);
                    expect(locked).toBe(true);
                    const params = dialect.sqlToQuery(filter).params;
                    // Pastikan filter status bersyarat cocok dengan status saat ini
                    if (params.includes(draft.surat.status)) {
                      draft.surat.status = String(patch.status);
                      return Promise.resolve([{ id: draft.surat.id }]);
                    }
                    return Promise.resolve([]);
                  },
                }),
              }),
            }),
            insert: (table: unknown) => ({
              values: () => ({
                returning: () => {
                  if (table === auditLog) {
                    const id = draft.auditSeq++;
                    return Promise.resolve([{ id }]);
                  }
                  return Promise.resolve([]);
                },
              }),
            }),
          };

          const result = await cb(tx);
          Object.assign(state, draft);
          return result;
        });
        txQueue = current.catch(() => undefined);
        return current;
      },
    );

    // Dua panggilan paralel untuk transisi draft -> permohonan_persetujuan
    const [first, second] = await Promise.all([
      ajukanPersetujuan({ id: suratId }),
      ajukanPersetujuan({ id: suratId }),
    ]);

    expect([first.ok, second.ok].sort()).toEqual([false, true]);
    expect(state.surat.status).toBe("permohonan_persetujuan");
    expect(emittedApprovalKeys).toHaveLength(1);

    // Transisi sah berikutnya: tolak (kembali ke draft) -> ajukan ulang
    const rejected = await tolakSurat({
      id: suratId,
      catatanReviu: "Perbaiki tanggal",
    });
    expect(rejected.ok).toBe(true);
    expect(state.surat.status).toBe("draft");
    expect(emittedRevisiKeys).toHaveLength(1);

    const secondSubmission = await ajukanPersetujuan({ id: suratId });
    expect(secondSubmission.ok).toBe(true);
    expect(emittedApprovalKeys).toHaveLength(2);
    // Kedua pengajuan sah memakai identitas transisi persisten berbeda (auditLog.id)
    expect(emittedApprovalKeys[0]).not.toBe(emittedApprovalKeys[1]);
  });

  it("F1-REV-02 (Pengumuman): two parallel draft->published updates emit publish notification only ONCE", async () => {
    const annId = "22222222-2222-4222-8222-222222222222";
    const state = {
      ann: {
        id: annId,
        status: "draft" as "draft" | "published",
        attachments: [],
      },
      auditSeq: 700,
    };
    const emitCalls: string[] = [];
    let txQueue = Promise.resolve<unknown>(undefined);

    emitNotificationBulkMock.mockImplementation(async (items: Array<{ eventKey: string }>) => {
      for (const item of items) emitCalls.push(item.eventKey);
      return {
        acceptedCount: items.length,
        duplicateCount: 0,
        inboxInsertedCount: items.length,
        enqueuedPushCount: 0,
        results: [],
      };
    });

    dbMock.transaction.mockImplementation(
      (cb: (tx: unknown) => Promise<unknown>) => {
        const current = txQueue.then(async () => {
          const draft = structuredClone(state);
          const tx = {
            select: () => ({
              from: (table: unknown) => ({
                where: () => {
                  if (table === announcements) {
                    return {
                      for: () => Promise.resolve([structuredClone(draft.ann)]),
                    };
                  }
                  if (table === users) {
                    return Promise.resolve([{ id: "user-target-1", role: "staff" }]);
                  }
                  return Promise.resolve([]);
                },
              }),
            }),
            update: (table: unknown) => ({
              set: (patch: Record<string, unknown>) => ({
                where: () => ({
                  returning: () => {
                    if (table === announcements) {
                      draft.ann.status = patch.status as "draft" | "published";
                      return Promise.resolve([{ id: draft.ann.id, status: draft.ann.status }]);
                    }
                    return Promise.resolve([]);
                  },
                }),
              }),
            }),
            insert: (table: unknown) => ({
              values: () => ({
                returning: () =>
                  table === auditLog
                    ? Promise.resolve([{ id: draft.auditSeq++ }])
                    : Promise.resolve([]),
              }),
            }),
          };

          const result = await cb(tx);
          Object.assign(state, draft);
          return result;
        });
        txQueue = current.catch(() => undefined);
        return current;
      },
    );

    const updateInput = {
      id: annId,
      title: "Pengumuman Resmi",
      description: "<p>Isi</p>",
      startDate: "2026-12-10",
      endDate: "2026-12-20",
      audience: { all: true, roles: [], divisiIds: [] },
      attachments: [],
      isPinned: false,
      requiresAck: false,
      status: "published" as const,
    };

    const [r1, r2] = await Promise.all([
      updateAnnouncement(updateInput),
      updateAnnouncement(updateInput),
    ]);

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    // Hanya transaksi pertama yang melihat status draft -> tepat satu kali emit publish!
    expect(emitCalls).toHaveLength(1);
  });
});
