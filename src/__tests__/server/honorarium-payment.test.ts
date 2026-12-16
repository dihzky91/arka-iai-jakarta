import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  honorariumAuditLogs,
  honorariumBatches,
  honorariumDeductions,
  honorariumItems,
  honorariumPayments,
} from "@/server/db/schema";
import { saveHonorariumPayment } from "@/server/lib/honorarium-payment";

const transaction = vi.hoisted(() => vi.fn());
vi.mock("@/server/db", () => ({ db: { transaction } }));

type Payment = typeof honorariumPayments.$inferSelect;
const input = {
  batchId: "batch",
  actorId: "finance",
  isSuperAdmin: false,
  paymentReference: "TRANSFER-1",
  paidDate: "2026-12-08",
  amount: 60,
};

function useBatch({
  gross = "100.00",
  failAudit = false,
  submittedBy = "staff",
  approvedBy = "verifier" as string | null,
} = {}) {
  const state = {
    payments: [] as Payment[],
    audits: [] as string[],
    auditDetails: [] as { actorId: string; payload: unknown }[],
    status: "diproses_keuangan",
  };
  let previous = Promise.resolve<unknown>(undefined);
  const lock = vi.fn();

  transaction.mockImplementation((run: (tx: unknown) => Promise<unknown>) => {
    const current = previous.then(async () => {
      const draft = structuredClone(state);
      let locked = false;
      const result = await run({
        select: () => ({
          from: (table: unknown) => ({
            where: () => {
              if (table === honorariumBatches)
                return {
                  for: (mode: string) => {
                    lock(mode);
                    locked = true;
                    return [
                      {
                        status: draft.status,
                        documentNumber: "HON-1",
                        submittedBy,
                        approvedBy,
                        approvedAt: approvedBy ? new Date() : null,
                      },
                    ];
                  },
                };
              expect(locked).toBe(true);
              if (table === honorariumPayments) return draft.payments;
              if (table === honorariumItems) return [{ amount: gross }];
              if (table === honorariumDeductions) return [{ amount: "0.00" }];
              throw new Error("Unexpected query");
            },
          }),
        }),
        insert: (table: unknown) => ({
          values: (row: Payment & { action: string; actorId: string; payload: unknown }) => {
            if (table === honorariumPayments) draft.payments.push(row);
            else if (table === honorariumAuditLogs) {
              if (failAudit && row.action === "finance_paid")
                throw new Error("Audit unavailable");
              draft.audits.push(row.action);
              draft.auditDetails.push({ actorId: row.actorId, payload: row.payload });
            }
          },
        }),
        update: () => ({
          set: ({ status }: { status: string }) => ({
            where: () => {
              draft.status = status;
            },
          }),
        }),
      });
      Object.assign(state, draft);
      return result;
    });
    previous = current.catch(() => undefined);
    return current;
  });
  return { state, lock };
}

describe("Pencatatan pembayaran honorarium", () => {
  beforeEach(() => vi.resetAllMocks());

  it("mengizinkan verifikator non-superadmin dengan izin pay menandai batch dibayar", async () => {
    const { state } = useBatch({ approvedBy: input.actorId });
    const result = await saveHonorariumPayment({ ...input, fullBatch: true, amount: 100 });
    expect(result).toMatchObject({ fullyPaid: true, becamePaid: true, totalPaid: 100 });
    expect(state.status).toBe("dibayar");
    expect(state.payments[0]?.createdBy).toBe(input.actorId);
    expect(state.audits).toEqual(["payment_recorded", "finance_paid"]);
    expect(state.auditDetails[0]).toMatchObject({
      actorId: input.actorId,
      payload: { makerCheckerOverrideReason: null },
    });
  });

  it("mengizinkan verifikator mencatat transfer parsial tanpa override", async () => {
    const { state } = useBatch({ approvedBy: input.actorId });
    await saveHonorariumPayment({ ...input, overrideReason: "tidak diperlukan" });
    expect(state.payments).toHaveLength(1);
    expect(state.status).toBe("diproses_keuangan");
    expect(state.auditDetails[0]?.payload).toMatchObject({ makerCheckerOverrideReason: null });
  });

  it.each([false, true])("tetap memblokir pengaju non-superadmin (fullBatch=%s)", async (fullBatch) => {
    const { state } = useBatch({ submittedBy: input.actorId });
    await expect(saveHonorariumPayment({
      ...input, fullBatch, amount: fullBatch ? 100 : 60, overrideReason: "tidak sah",
    })).rejects.toThrow("pengaju tidak boleh");
    expect(state.payments).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
    expect(state.status).toBe("diproses_keuangan");
  });

  it.each([undefined, "", "   "])("menolak pengaju superadmin tanpa alasan override yang sah (%s)", async (overrideReason) => {
    const { state } = useBatch({ submittedBy: input.actorId });
    await expect(saveHonorariumPayment({
      ...input, isSuperAdmin: true, overrideReason, amount: 100, fullBatch: true,
    })).rejects.toThrow("wajib mengisi alasan override");
    expect(state.payments).toHaveLength(0);
  });

  it("mengizinkan pengaju superadmin dengan override yang tercatat", async () => {
    const { state } = useBatch({ submittedBy: input.actorId });
    await saveHonorariumPayment({
      ...input, isSuperAdmin: true, fullBatch: true, amount: 100,
      overrideReason: "  Alasan fixture override  ",
    });
    expect(state.status).toBe("dibayar");
    expect(state.auditDetails).toEqual([
      expect.objectContaining({ actorId: input.actorId, payload: expect.objectContaining({ makerCheckerOverrideReason: "Alasan fixture override" }) }),
      expect.objectContaining({ actorId: input.actorId, payload: expect.objectContaining({ makerCheckerOverrideReason: "Alasan fixture override" }) }),
    ]);
  });

  it("tetap menolak Tandai Dibayar jika belum diverifikasi", async () => {
    const { state } = useBatch({ approvedBy: null });
    await expect(saveHonorariumPayment({ ...input, fullBatch: true, amount: 100 }))
      .rejects.toThrow("belum diverifikasi");
    expect(state.payments).toHaveLength(0);
  });

  it("mencatat sekali saat transfer identik dikirim ulang", async () => {
    const { state, lock } = useBatch();
    const results = await Promise.all([
      saveHonorariumPayment(input),
      saveHonorariumPayment(input),
    ]);
    expect(results.map((result) => result.paymentId)).toEqual([
      state.payments[0]?.id,
      state.payments[0]?.id,
    ]);
    expect(state.payments).toHaveLength(1);
    expect(state.audits).toEqual(["payment_recorded"]);
    expect(lock.mock.calls).toEqual([["update"], ["update"]]);
    expect(state.status).toBe("diproses_keuangan");
  });

  it("menerima pembayaran parsial yang berbeda hanya sampai batas net", async () => {
    const { state } = useBatch();
    await saveHonorariumPayment(input);
    const over = saveHonorariumPayment({
      ...input,
      amount: 40.01,
      paymentReference: "OVER",
    });
    const remaining = saveHonorariumPayment({
      ...input,
      amount: 40,
      paymentReference: "TRANSFER-2",
    });
    const [failed, paid] = await Promise.allSettled([over, remaining]);
    expect(failed).toMatchObject({
      status: "rejected",
      reason: expect.objectContaining({
        message: expect.stringContaining("melebihi net batch"),
      }),
    });
    expect(paid).toMatchObject({
      status: "fulfilled",
      value: { totalPaid: 100, fullyPaid: true },
    });
    expect(state.payments.map((payment) => payment.amount)).toEqual([
      "60.00",
      "40.00",
    ]);
    expect(state.status).toBe("dibayar");
  });

  it("menerima satu dari dua transfer bersamaan yang masing-masing melebihi separuh saldo", async () => {
    const { state } = useBatch();
    const results = await Promise.allSettled([
      saveHonorariumPayment(input),
      saveHonorariumPayment({ ...input, paymentReference: "TRANSFER-2" }),
    ]);
    expect(results.map(({ status }) => status)).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(state.payments).toHaveLength(1);
    expect(state.status).toBe("diproses_keuangan");
  });

  it("memakai aturan yang sama untuk Tandai Dibayar dan menolak referensi dengan nominal berbeda", async () => {
    const { state } = useBatch();
    await expect(
      saveHonorariumPayment({ ...input, fullBatch: true }),
    ).rejects.toThrow("sama dengan total net");
    await saveHonorariumPayment({ ...input, amount: 100, fullBatch: true });
    await expect(
      saveHonorariumPayment({ ...input, amount: 99 }),
    ).rejects.toThrow("rincian berbeda");
    expect(state.payments).toHaveLength(1);
    expect(state.audits).toEqual(["payment_recorded", "finance_paid"]);
  });

  it("membiarkan pembayaran dan status sebelumnya saat audit final gagal", async () => {
    const { state } = useBatch({ failAudit: true });
    await expect(
      saveHonorariumPayment({ ...input, amount: 100 }),
    ).rejects.toThrow("Audit unavailable");
    expect(state).toEqual({
      payments: [],
      audits: [],
      auditDetails: [],
      status: "diproses_keuangan",
    });
  });
});
