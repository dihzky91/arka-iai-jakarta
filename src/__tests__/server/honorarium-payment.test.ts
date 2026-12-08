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

function useBatch({ gross = "100.00", failAudit = false } = {}) {
  const state = {
    payments: [] as Payment[],
    audits: [] as string[],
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
                        submittedBy: "staff",
                        approvedBy: "verifier",
                        approvedAt: new Date(),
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
          values: (row: Payment & { action: string }) => {
            if (table === honorariumPayments) draft.payments.push(row);
            else if (table === honorariumAuditLogs) {
              if (failAudit && row.action === "finance_paid")
                throw new Error("Audit unavailable");
              draft.audits.push(row.action);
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
      status: "diproses_keuangan",
    });
  });
});
