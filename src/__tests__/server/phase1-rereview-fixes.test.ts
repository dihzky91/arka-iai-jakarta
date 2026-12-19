import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/lib/dashboard-revalidate", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/lib/calendar-sync", () => ({
  syncUjianEvent: vi.fn().mockResolvedValue(undefined),
  syncPenugasanPengawasEvent: vi.fn().mockResolvedValue(undefined),
  syncAdminJagaEvent: vi.fn().mockResolvedValue(undefined),
  removePenugasanPengawasEvent: vi.fn().mockResolvedValue(undefined),
  removeAdminJagaEvent: vi.fn().mockResolvedValue(undefined),
  syncJadwalAdminJagaEvent: vi.fn().mockResolvedValue(undefined),
  removeJadwalAdminJagaEvent: vi.fn().mockResolvedValue(undefined),
}));

const {
  dbMock,
  requirePermissionMock,
  emitPenugasanPengawasInTxMock,
} = vi.hoisted(() => ({
  dbMock: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    transaction: vi.fn(),
  },
  requirePermissionMock: vi.fn(),
  emitPenugasanPengawasInTxMock: vi.fn(),
}));

vi.mock("@/server/db", () => ({ db: dbMock }));
vi.mock("@/server/actions/auth", () => ({
  requirePermission: requirePermissionMock,
}));
vi.mock("@/server/lib/notifications", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/lib/notifications")>();
  return {
    ...actual,
    emitPenugasanPengawasInTx: emitPenugasanPengawasInTxMock,
    revalidateNotificationPaths: vi.fn(),
  };
});

import {
  adminJaga,
  auditLog,
  jadwalAdminJaga,
  jadwalUjian,
  kelasUjian,
  materiUjian,
  pengawas,
  penugasanPengawas,
} from "@/server/db/schema";
import { updateUjian } from "@/server/actions/jadwal-ujian/ujian";
import { updateJadwalAdminJaga } from "@/server/actions/jadwal-ujian/jadwalAdminJaga";

describe("Fase 1 Re-review Fixes — F1-REV-07 (Pool Exhaustion) & F1-REV-08 (Admin Jaga Parallel Lock)", () => {
  const dialect = new PgDialect();

  beforeEach(() => {
    vi.clearAllMocks();
    requirePermissionMock.mockResolvedValue({
      user: { id: "admin-1", name: "Admin Jadwal" },
    });
  });

  it("F1-REV-07: 5 parallel updateUjian transactions with non-empty pengawas & adminJaga never call global db inside tx and never exhaust a 5-connection pool", async () => {
    const POOL_CAPACITY = 5;
    let activeConnections = 0;
    let maxObservedConnections = 0;
    let globalSelectWhileAllSlotsHeld = 0;
    let txPengawasLookupCount = 0;
    let auditSeq = 1000;

    // Barrier: tahan ke-5 transaksi agar benar-benar berada di dalam transaksi secara bersamaan
    // sebelum memanggil getEffectivePengawasInfoMap(..., tx).
    let barrierArrived = 0;
    let releaseBarrier!: () => void;
    const allFiveInsideTx = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });

    const acquirePoolSlot = () => {
      if (activeConnections >= POOL_CAPACITY) {
        globalSelectWhileAllSlotsHeld++;
        throw new Error(
          `POOL_EXHAUSTED: requested slot while ${activeConnections}/${POOL_CAPACITY} connections are held`,
        );
      }
      activeConnections++;
      maxObservedConnections = Math.max(maxObservedConnections, activeConnections);
    };
    const releasePoolSlot = () => {
      activeConnections--;
    };

    const emittedKeys: string[] = [];
    emitPenugasanPengawasInTxMock.mockImplementation(
      async (params: { eventKey: string }, txExecutor: unknown) => {
        expect(txExecutor).toBeDefined();
        emittedKeys.push(params.eventKey);
        return async () => {};
      },
    );

    // State per jadwal ujian (5 jadwal berbeda)
    const ujianIds = ["ujian-1", "ujian-2", "ujian-3", "ujian-4", "ujian-5"];
    const penugasanState = new Map<string, Array<{ id: string; pengawasId: string }>>(
      ujianIds.map((id) => [id, [{ id: `pp-old-${id}`, pengawasId: "pg-old" }]]),
    );
    const adminJagaState = new Map<string, Array<{ id: string; pengawasId: string }>>(
      ujianIds.map((id) => [id, [{ id: `aj-old-${id}`, pengawasId: "aj-old" }]]),
    );

    // Global db.select (hanya dipakai sebelum tx untuk pre-validation & konflik)
    dbMock.select.mockImplementation((fields?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        const execGlobalQuery = async () => {
          acquirePoolSlot();
          try {
            if (table === jadwalUjian) {
              if (fields && "mataPelajaran" in fields) {
                return [];
              }
              return [{ kelasId: "kelas-1" }];
            }
            if (table === kelasUjian) {
              return [{ program: "Brevet AB", namaKelas: "Kelas A" }];
            }
            if (table === materiUjian) {
              return [{ nama: "Kode Etik" }];
            }
            return [];
          } finally {
            releasePoolSlot();
          }
        };

        return {
          where: () => execGlobalQuery(),
          leftJoin: () => ({
            where: () => execGlobalQuery(),
          }),
        };
      },
    }));

    dbMock.transaction.mockImplementation(
      async (cb: (tx: unknown) => Promise<unknown>) => {
        acquirePoolSlot();
        let currentUjianId = "";
        try {
          const tx = {
            select: () => ({
              from: (table: unknown) => {
                const resolveTxRows = async (filter?: SQL) => {
                  const params = filter ? dialect.sqlToQuery(filter).params : [];
                  if (table === jadwalUjian) {
                    currentUjianId = String(params[0] ?? currentUjianId);
                    return [{ id: currentUjianId }];
                  }
                  if (table === penugasanPengawas) {
                    const uid = String(params[0] ?? currentUjianId);
                    return [...(penugasanState.get(uid) ?? [])];
                  }
                  if (table === adminJaga) {
                    const uid = String(params[0] ?? currentUjianId);
                    return [...(adminJagaState.get(uid) ?? [])];
                  }
                  if (table === pengawas) {
                    // Bukti bahwa getEffectivePengawasInfoMap dijalankan melalui tx, bukan db global!
                    txPengawasLookupCount++;
                    return [
                      { id: "pg-old", nama: "Pengawas Lama", userId: "user-pg-old" },
                      { id: "pg-new", nama: "Pengawas Baru", userId: "user-pg-new" },
                      { id: "aj-old", nama: "Admin Lama", userId: "user-aj-old" },
                      { id: "aj-new", nama: "Admin Baru", userId: "user-aj-new" },
                    ];
                  }
                  return [];
                };

                return {
                  where: (filter: SQL) => {
                    const promise = resolveTxRows(filter);
                    return Object.assign(promise, {
                      for: async () => {
                        const rows = await promise;
                        barrierArrived++;
                        if (barrierArrived === POOL_CAPACITY) {
                          releaseBarrier();
                        }
                        await allFiveInsideTx;
                        return rows;
                      },
                    });
                  },
                  leftJoin: () => ({
                    where: (filter: SQL) => resolveTxRows(filter),
                  }),
                };
              },
            }),
            update: (table: unknown) => ({
              set: () => ({
                where: () => ({
                  returning: () =>
                    table === jadwalUjian
                      ? Promise.resolve([{ id: currentUjianId, updatedAt: new Date() }])
                      : Promise.resolve([]),
                }),
              }),
            }),
            delete: (table: unknown) => ({
              where: () => {
                if (table === penugasanPengawas) penugasanState.set(currentUjianId, []);
                if (table === adminJaga) adminJagaState.set(currentUjianId, []);
                return Promise.resolve([]);
              },
            }),
            insert: (table: unknown) => ({
              values: (vals: unknown) => {
                const list = Array.isArray(vals) ? vals : [vals];
                if (table === penugasanPengawas) {
                  penugasanState.set(
                    currentUjianId,
                    (list as Array<{ id: string; pengawasId: string }>).map((v) => ({
                      id: v.id,
                      pengawasId: v.pengawasId,
                    })),
                  );
                }
                if (table === adminJaga) {
                  adminJagaState.set(
                    currentUjianId,
                    (list as Array<{ id: string; pengawasId: string }>).map((v) => ({
                      id: v.id,
                      pengawasId: v.pengawasId,
                    })),
                  );
                }
                return {
                  returning: () =>
                    table === auditLog
                      ? Promise.resolve([{ id: auditSeq++ }])
                      : Promise.resolve([]),
                };
              },
            }),
          };

          return await cb(tx);
        } finally {
          releasePoolSlot();
        }
      },
    );

    const results = await Promise.all(
      ujianIds.map((id) =>
        updateUjian({
          id,
          kelasId: "kelas-1",
          mataPelajaran: ["Kode Etik"],
          tanggalUjian: "2026-12-20",
          jamMulai: "09:00",
          jamSelesai: "11:00",
          pengawasIds: ["pg-new"],
          adminJagaIds: ["aj-new"],
        }),
      ),
    );

    expect(results.every((r) => r.ok)).toBe(true);
    expect(maxObservedConnections).toBe(POOL_CAPACITY);
    expect(globalSelectWhileAllSlotsHeld).toBe(0);
    // 5 transaksi x 2 lookup (ppInfoMap + ajInfoMap) = 10 lookup melalui tx
    expect(txPengawasLookupCount).toBe(10);
    // 5 jadwal x 4 notifikasi (added/removed pengawas + added/removed admin jaga) = 20
    expect(emittedKeys).toHaveLength(20);
  });

  it("F1-REV-08: updateJadwalAdminJaga locks row via tx so two parallel identical A->B updates emit once, and valid A->B then B->A emit distinct persisted keys", async () => {
    const state = {
      row: {
        id: "jaj-1",
        kelasId: "kelas-1",
        pengawasId: "pg-A",
        tanggal: "2026-12-21",
        jamMulai: "08:00",
        jamSelesai: "12:00",
        materi: "Brevet A",
      },
      auditSeq: 2000,
    };

    const emitted: Array<{
      userId: string;
      action: string;
      eventKey: string;
    }> = [];
    let lockCalls = 0;
    let globalDbCalls = 0;
    let txQueue = Promise.resolve<unknown>(undefined);

    emitPenugasanPengawasInTxMock.mockImplementation(
      async (
        params: { userId: string; action: string; eventKey: string },
        txExecutor: unknown,
      ) => {
        expect(txExecutor).toBeDefined();
        emitted.push({
          userId: params.userId,
          action: params.action,
          eventKey: params.eventKey,
        });
        return async () => {};
      },
    );

    // Pastikan updateJadwalAdminJaga TIDAK membaca dari db global sama sekali
    dbMock.select.mockImplementation(() => {
      globalDbCalls++;
      throw new Error("Global db.select should not be called by updateJadwalAdminJaga");
    });

    dbMock.transaction.mockImplementation(
      (cb: (tx: unknown) => Promise<unknown>) => {
        const current = txQueue.then(async () => {
          const draft = structuredClone(state);
          let locked = false;

          const tx = {
            select: () => ({
              from: (table: unknown) => ({
                where: () => {
                  if (table === jadwalAdminJaga) {
                    return {
                      for: (mode: string) => {
                        expect(mode).toBe("update");
                        lockCalls++;
                        locked = true;
                        return Promise.resolve([structuredClone(draft.row)]);
                      },
                    };
                  }
                  if (table === kelasUjian) {
                    return Promise.resolve([{ id: "kelas-1", namaKelas: "Kelas Brevet A" }]);
                  }
                  return Promise.resolve([]);
                },
                leftJoin: () => ({
                  where: () => {
                    if (table === pengawas) {
                      return Promise.resolve([
                        { id: "pg-A", nama: "Admin A", userId: "user-A" },
                        { id: "pg-B", nama: "Admin B", userId: "user-B" },
                      ]);
                    }
                    return Promise.resolve([]);
                  },
                }),
              }),
            }),
            update: (table: unknown) => ({
              set: (patch: Record<string, unknown>) => ({
                where: () => {
                  expect(locked).toBe(true);
                  if (table === jadwalAdminJaga) {
                    draft.row.pengawasId = String(patch.pengawasId);
                    draft.row.materi = String(patch.materi);
                  }
                  return Promise.resolve([]);
                },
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

    const payloadToB = {
      id: "jaj-1",
      kelasId: "kelas-1",
      tanggal: "2026-12-21",
      jamMulai: "08:00",
      jamSelesai: "12:00",
      materi: "Brevet A",
      pengawasId: "pg-B",
    };

    // 1. Dua request paralel identik memindahkan tugas A -> B
    const [r1, r2] = await Promise.all([
      updateJadwalAdminJaga(payloadToB),
      updateJadwalAdminJaga(payloadToB),
    ]);

    expect(r1).toEqual({ ok: true });
    expect(r2).toEqual({ ok: true });
    expect(globalDbCalls).toBe(0);
    expect(lockCalls).toBe(2);
    expect(state.row.pengawasId).toBe("pg-B");
    // Hanya transaksi pertama yang melihat perubahan pg-A -> pg-B (1 unassigned + 1 assigned)
    expect(emitted).toHaveLength(2);
    expect(emitted[0]).toEqual({
      userId: "user-A",
      action: "unassigned",
      eventKey: "jadwal-admin-jaga:jaj-1:reassigned-out:2000",
    });
    expect(emitted[1]).toEqual({
      userId: "user-B",
      action: "assigned",
      eventKey: "jadwal-admin-jaga:jaj-1:reassigned-in:2000",
    });

    // 2. Perpindahan sah berikutnya B -> A menghasilkan pasangan event baru dengan auditLog.id berbeda
    const backToA = await updateJadwalAdminJaga({
      ...payloadToB,
      pengawasId: "pg-A",
    });
    expect(backToA).toEqual({ ok: true });
    expect(state.row.pengawasId).toBe("pg-A");
    expect(emitted).toHaveLength(4);
    expect(emitted[2]).toEqual({
      userId: "user-B",
      action: "unassigned",
      eventKey: "jadwal-admin-jaga:jaj-1:reassigned-out:2002",
    });
    expect(emitted[3]).toEqual({
      userId: "user-A",
      action: "assigned",
      eventKey: "jadwal-admin-jaga:jaj-1:reassigned-in:2002",
    });
    expect(emitted[0]?.eventKey).not.toBe(emitted[2]?.eventKey);
    expect(emitted[1]?.eventKey).not.toBe(emitted[3]?.eventKey);
  });
});
