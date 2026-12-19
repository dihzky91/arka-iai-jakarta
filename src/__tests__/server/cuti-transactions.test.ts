import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import {
  cancelPengajuanCuti,
  processCutiApproval,
} from "@/server/actions/cuti";
import {
  absensiKaryawan,
  auditLog,
  cutiApprovalSteps,
  cutiBersama,
  nationalHolidays,
  pengajuanCuti,
  saldoCutiTahunan,
  users,
} from "@/server/db/schema";

const { transaction, requireSession, notify } = vi.hoisted(() => ({
  transaction: vi.fn(),
  requireSession: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("@/server/db", () => ({ db: { transaction } }));
vi.mock("@/server/actions/auth", () => ({
  requireSession,
  getCurrentUserAccess: vi
    .fn()
    .mockResolvedValue({ capabilities: ["cuti:approve"] }),
}));
vi.mock("@/server/lib/notifications", () => ({
  emitNotification: notify,
  revalidateNotificationPaths: vi.fn(),
  buildNotificationEventKey: (namespace: string, ...parts: unknown[]) =>
    `${namespace}:${parts.filter(Boolean).join(":")}`,
}));
vi.mock("@/server/lib/notification-preferences", () => ({
  checkNotificationPreference: vi.fn().mockResolvedValue({ inApp: true }),
}));
vi.mock("@/server/lib/dashboard-revalidate", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({
  revalidateDashboardTag: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const input = { id: "cuti", action: "disetujui", expectedStep: 1 };

function useRequest({ failAttendance = false, saldo = 3 } = {}) {
  const state = {
    cuti: {
      id: "cuti",
      userId: "staff",
      jenisCuti: "tahunan",
      tanggalMulai: "2026-12-08",
      tanggalSelesai: "2026-12-08",
      jumlahHari: 1,
      status: "diajukan",
      currentStep: 1,
      totalSteps: 2,
      delegasiUserId: null,
      namaPemohon: "Staff",
    },
    steps: [
      {
        id: "step-1",
        stepOrder: 1,
        approverId: "approver-1",
        status: "menunggu",
      },
      {
        id: "step-2",
        stepOrder: 2,
        approverId: "approver-2",
        status: "menunggu",
      },
    ],
    saldo,
    attendance: 0,
    audits: [] as string[],
  };
  let previous = Promise.resolve<unknown>(undefined);
  let inTransaction = false;
  const lock = vi.fn();
  const dialect = new PgDialect();
  notify.mockImplementation(() => {
    expect(inTransaction).toBe(true);
    return Promise.resolve({
      accepted: true,
      duplicate: false,
      eventId: "evt-mock",
      inboxId: "notif-mock",
      enqueuedPushCount: 0,
    });
  });

  transaction.mockImplementation((run: (tx: unknown) => Promise<unknown>) => {
    const current = previous.then(async () => {
      const draft = structuredClone(state);
      let locked = false;
      inTransaction = true;
      try {
        const result = await run({
          execute: vi.fn(),
          select: (fields?: Record<string, unknown>) => ({
            from: (table: unknown) => {
              function rows() {
                if (table === pengajuanCuti && fields?.status)
                  return [structuredClone(draft.cuti)];
                if (table === pengajuanCuti && fields?.last)
                  return [{ last: "4" }];
                if (table === pengajuanCuti || table === cutiBersama || table === nationalHolidays) return [];
                if (table === cutiApprovalSteps)
                  return structuredClone(draft.steps);
                if (table === users)
                  return [{ id: "staff", namaLengkap: "Approver" }];
                throw new Error("Unexpected query");
              }
              return {
                where: () => {
                  const result = rows();
                  return Object.assign(Promise.resolve(result), {
                    limit: () => result,
                    orderBy: () => result,
                    for: (mode: string) => {
                      if (table === pengajuanCuti) {
                        lock(mode);
                        locked = true;
                      }
                      return result;
                    },
                  });
                },
                leftJoin: () => ({
                  where: () => ({
                    for: (mode: string) => {
                      lock(mode);
                      locked = true;
                      return rows();
                    },
                  }),
                }),
              };
            },
          }),
          update: (table: unknown) => ({
            set: (values: Record<string, unknown>) => ({
              where: (filter: SQL) => {
                expect(locked).toBe(true);
                if (table === pengajuanCuti) Object.assign(draft.cuti, values);
                if (table === cutiApprovalSteps) {
                  const params = dialect.sqlToQuery(filter).params;
                  for (const step of draft.steps) {
                    if (
                      params.includes(step.id) ||
                      (params.includes("menunggu") &&
                        step.status === "menunggu")
                    ) {
                      Object.assign(step, values);
                    }
                  }
                }
                if (
                  table === saldoCutiTahunan &&
                  draft.cuti.status === "dibatalkan"
                )
                  draft.saldo++;
                return {
                  returning: () => {
                    if (draft.saldo === 0) return [];
                    draft.saldo--;
                    return [{ userId: "staff" }];
                  },
                };
              },
            }),
          }),
          insert: (table: unknown) => ({
            values: (values: { aksi: string }) => {
              if (table === auditLog) draft.audits.push(values.aksi);
              return {
                onConflictDoUpdate: () => {
                  expect(table).toBe(absensiKaryawan);
                  if (failAttendance) throw new Error("Attendance unavailable");
                  draft.attendance++;
                },
              };
            },
          }),
          delete: () => ({
            where: () => {
              draft.attendance = 0;
            },
          }),
        });
        Object.assign(state, draft);
        return result;
      } finally {
        inTransaction = false;
      }
    });
    previous = current.catch(() => undefined);
    return current;
  });
  return { state, lock, isInTransaction: () => inTransaction };
}

describe("Transaksi persetujuan dan pembatalan cuti", () => {
  beforeEach(() => vi.clearAllMocks());

  it("mempertahankan dua tahap serta mengurangi dan mengembalikan saldo satu kali", async () => {
    const { state, lock } = useRequest();
    requireSession.mockResolvedValue({ user: { id: "approver-1" } });
    expect(await processCutiApproval(input)).toMatchObject({
      ok: true,
      final: false,
    });
    expect(state).toMatchObject({
      saldo: 3,
      attendance: 0,
      cuti: { currentStep: 2, status: "diajukan" },
    });
    expect((await processCutiApproval(input)).ok).toBe(false);

    requireSession.mockResolvedValue({ user: { id: "approver-2" } });
    const approvals = await Promise.all(
      [1, 2].map(() => processCutiApproval({ ...input, expectedStep: 2 })),
    );
    expect(approvals.map(({ ok }) => ok)).toEqual([true, false]);
    expect(state).toMatchObject({
      saldo: 2,
      attendance: 1,
      cuti: {
        status: "disetujui",
        approvalCode: expect.stringMatching(/^APR-\d{4}-00005$/),
      },
    });

    const cancellations = await Promise.all(
      [1, 2].map(() => cancelPengajuanCuti({ id: input.id })),
    );
    expect(cancellations.map(({ ok }) => ok)).toEqual([true, false]);
    expect(state).toMatchObject({
      saldo: 3,
      attendance: 0,
      cuti: { status: "dibatalkan" },
    });
    expect(state.audits).toEqual([
      "CUTI_STEP_APPROVED",
      "CUTI_APPROVED",
      "CUTI_CANCELLED",
    ]);
    expect(lock).toHaveBeenCalledTimes(6);
  });

  it("membatalkan mutasi tahap, status, dan saldo jika sinkronisasi absensi gagal", async () => {
    const { state } = useRequest({ failAttendance: true });
    requireSession.mockResolvedValue({ user: { id: "approver-1" } });
    await processCutiApproval(input);
    notify.mockClear();
    requireSession.mockResolvedValue({ user: { id: "approver-2" } });

    await expect(
      processCutiApproval({ ...input, expectedStep: 2 }),
    ).rejects.toThrow("Attendance unavailable");
    expect(state).toMatchObject({
      saldo: 3,
      attendance: 0,
      cuti: { status: "diajukan", currentStep: 2 },
    });
    expect(state.steps[1]?.status).toBe("menunggu");
    expect(notify).not.toHaveBeenCalled();
  });

  it("membatalkan mutasi tahap, status, dan saldo jika emit notifikasi gagal di dalam transaksi", async () => {
    const { state, isInTransaction } = useRequest();
    requireSession.mockResolvedValue({ user: { id: "approver-1" } });
    await processCutiApproval(input);
    notify.mockImplementationOnce(() => {
      expect(isInTransaction()).toBe(true);
      return Promise.reject(new Error("Notification DB failure"));
    });
    requireSession.mockResolvedValue({ user: { id: "approver-2" } });

    await expect(
      processCutiApproval({ ...input, expectedStep: 2 }),
    ).rejects.toThrow("Notification DB failure");
    expect(state).toMatchObject({
      saldo: 3,
      attendance: 0,
      cuti: { status: "diajukan", currentStep: 2 },
    });
    expect(state.steps[1]?.status).toBe("menunggu");
  });

  it("mempertahankan tahap terakhir ketika saldo sudah tidak mencukupi", async () => {
    const { state } = useRequest({ saldo: 0 });
    requireSession.mockResolvedValue({ user: { id: "approver-1" } });
    await processCutiApproval(input);
    requireSession.mockResolvedValue({ user: { id: "approver-2" } });

    expect(
      await processCutiApproval({ ...input, expectedStep: 2 }),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("Saldo cuti tidak mencukupi"),
    });
    expect(state.steps[1]?.status).toBe("menunggu");
    expect(state).toMatchObject({
      saldo: 0,
      attendance: 0,
      cuti: { status: "diajukan", currentStep: 2 },
    });
  });
});
