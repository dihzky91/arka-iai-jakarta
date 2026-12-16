import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getTodayIsoInJakarta } from "@/lib/utils";
import { parsePaidDate } from "@/server/actions/jadwal-otomatis/honorarium-utils";
import { db, type DBTransaction } from "@/server/db";
import {
  honorariumAuditLogs,
  honorariumBatches,
  honorariumDeductions,
  honorariumItems,
  honorariumPaymentProofs,
  honorariumPayments,
} from "@/server/db/schema";

const paymentScale = 100;
const maxPaymentCents = 999_999_999_999;

function toCents(amount: string | number) {
  return Math.round(Number(amount) * paymentScale);
}

export function normalizeHonorariumPaymentAmount(amount: number) {
  const cents = toCents(amount);
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > maxPaymentCents) {
    throw new Error(
      "Nominal pembayaran harus antara 0,01 dan 9.999.999.999,99.",
    );
  }
  return cents;
}

export async function getHonorariumNetCents(
  tx: DBTransaction,
  batchId: string,
  instructorId?: string,
) {
  const [[gross], [deduction]] = await Promise.all([
    tx
      .select({
        amount: sql<string>`COALESCE(SUM(${honorariumItems.amount}), 0)::text`,
      })
      .from(honorariumItems)
      .where(
        and(
          eq(honorariumItems.batchId, batchId),
          instructorId
            ? eq(honorariumItems.paidInstructorId, instructorId)
            : undefined,
        ),
      ),
    tx
      .select({
        amount: sql<string>`COALESCE(SUM(${honorariumDeductions.amount}), 0)::text`,
      })
      .from(honorariumDeductions)
      .where(
        and(
          eq(honorariumDeductions.batchId, batchId),
          instructorId
            ? eq(honorariumDeductions.instructorId, instructorId)
            : undefined,
        ),
      ),
  ]);
  const grossCents = toCents(gross?.amount ?? 0);
  if (instructorId && grossCents <= 0) {
    throw new Error("Instruktur tidak memiliki item pada batch ini.");
  }
  return Math.max(0, grossCents - toCents(deduction?.amount ?? 0));
}

type PaymentInput = {
  batchId: string;
  amount: number;
  paymentReference: string;
  actorId: string;
  isSuperAdmin: boolean;
  instructorId?: string;
  paidDate?: string;
  proofId?: string;
  overrideReason?: string;
  fullBatch?: boolean;
  onBecamePaid?: (
    tx: DBTransaction,
    info: { paymentId: string; documentNumber: string },
  ) => Promise<void>;
};

export async function saveHonorariumPayment(input: PaymentInput) {
  const amountCents = normalizeHonorariumPaymentAmount(input.amount);
  const instructorId = input.instructorId ?? null;
  const paidDate = input.paidDate ?? getTodayIsoInJakarta();

  return db.transaction(async (tx) => {
    // Semua penulis pembayaran mengambil lock baris batch sebelum membaca saldo transfer.
    const [batch] = await tx
      .select({
        documentNumber: honorariumBatches.documentNumber,
        status: honorariumBatches.status,
        submittedBy: honorariumBatches.submittedBy,
        approvedBy: honorariumBatches.approvedBy,
        approvedAt: honorariumBatches.approvedAt,
      })
      .from(honorariumBatches)
      .where(eq(honorariumBatches.id, input.batchId))
      .for("update");
    if (!batch) throw new Error("Batch honorarium tidak ditemukan.");
    // Maker-checker dua pihak: pengaju harus berbeda dari pembayar.
    // Verifikator keuangan boleh membayar jika sudah memiliki izin pay di server action.
    const isMaker = batch.submittedBy === input.actorId;
    const overrideReason = input.overrideReason?.trim();
    if (isMaker && (!input.isSuperAdmin || !overrideReason)) {
      throw new Error(
        "Maker-checker: pengaju tidak boleh mencatat pembayaran batch yang dia ajukan sendiri. Super admin wajib mengisi alasan override.",
      );
    }

    const payments = await tx
      .select({
        id: honorariumPayments.id,
        instructorId: honorariumPayments.instructorId,
        paymentReference: honorariumPayments.paymentReference,
        amount: honorariumPayments.amount,
        paidDate: honorariumPayments.paidDate,
        proofId: honorariumPayments.proofId,
      })
      .from(honorariumPayments)
      .where(eq(honorariumPayments.batchId, input.batchId));
    const alreadyPaid = payments.reduce(
      (total, payment) => total + toCents(payment.amount),
      0,
    );
    const net = await getHonorariumNetCents(tx, input.batchId);
    const matching = payments.filter(
      (payment) =>
        payment.instructorId === instructorId &&
        payment.paymentReference === input.paymentReference,
    );
    const existing = matching.find(
      (payment) =>
        toCents(payment.amount) === amountCents &&
        (!input.paidDate || payment.paidDate === paidDate) &&
        (!input.proofId || payment.proofId === input.proofId),
    );
    if (existing) {
      return {
        paymentId: existing.id,
        totalPaid: alreadyPaid / paymentScale,
        net: net / paymentScale,
        fullyPaid: alreadyPaid === net,
        becamePaid: false,
        documentNumber: batch.documentNumber,
      };
    }
    if (matching.length > 0) {
      throw new Error(
        "Referensi transfer sudah tercatat untuk penerima ini dengan rincian berbeda.",
      );
    }
    if (batch.status !== "diproses_keuangan" && batch.status !== "dibayar") {
      throw new Error(
        "Pembayaran hanya bisa dicatat saat batch berstatus Diproses atau Dibayar.",
      );
    }
    if (input.fullBatch) {
      if (!batch.approvedBy || !batch.approvedAt)
        throw new Error("Batch belum diverifikasi keuangan.");
      if (payments.length || batch.status !== "diproses_keuangan") {
        throw new Error(
          "Batch sudah memiliki transfer tercatat atau berstatus Dibayar. Gunakan Catat Transfer untuk pembayaran berikutnya.",
        );
      }
      if (amountCents !== net)
        throw new Error(
          "Nominal pembayaran harus sama dengan total net batch.",
        );
    }
    if (input.proofId) {
      const [proof] = await tx
        .select({ id: honorariumPaymentProofs.id })
        .from(honorariumPaymentProofs)
        .where(
          and(
            eq(honorariumPaymentProofs.id, input.proofId),
            eq(honorariumPaymentProofs.batchId, input.batchId),
          ),
        );
      if (!proof)
        throw new Error("Bukti transfer tidak ditemukan pada batch ini.");
    }
    if (input.instructorId) {
      const instructorNet = await getHonorariumNetCents(
        tx,
        input.batchId,
        input.instructorId,
      );
      const instructorPaid = payments.reduce(
        (total, payment) =>
          payment.instructorId === instructorId
            ? total + toCents(payment.amount)
            : total,
        0,
      );
      if (instructorPaid + amountCents > instructorNet) {
        throw new Error(
          `Nominal transfer melebihi net instruktur (sisa ${Math.max(0, instructorNet - instructorPaid) / paymentScale}).`,
        );
      }
    }

    const totalPaid = alreadyPaid + amountCents;
    if (totalPaid > net) {
      throw new Error(
        `Total pembayaran melebihi net batch (sisa ${Math.max(0, net - alreadyPaid) / paymentScale}).`,
      );
    }

    const paymentId = nanoid();
    const amount = amountCents / paymentScale;
    await tx.insert(honorariumPayments).values({
      id: paymentId,
      batchId: input.batchId,
      instructorId,
      amount: amount.toFixed(2),
      paymentReference: input.paymentReference,
      paidDate,
      proofId: input.proofId ?? null,
      createdBy: input.actorId,
    });
    const auditData = {
      paymentId,
      paymentReference: input.paymentReference,
      paidDate,
      makerCheckerOverrideReason: isMaker ? overrideReason ?? null : null,
    };
    await tx.insert(honorariumAuditLogs).values({
      id: nanoid(),
      batchId: input.batchId,
      actorId: input.actorId,
      action: "payment_recorded",
      payload: { ...auditData, instructorId, amount },
    });

    const fullyPaid = totalPaid === net;
    const becamePaid = fullyPaid && batch.status === "diproses_keuangan";
    if (becamePaid) {
      await tx
        .update(honorariumBatches)
        .set({
          status: "dibayar",
          paidAt: parsePaidDate(paidDate),
          paidBy: input.actorId,
          updatedAt: new Date(),
        })
        .where(eq(honorariumBatches.id, input.batchId));
      await tx.insert(honorariumAuditLogs).values({
        id: nanoid(),
        batchId: input.batchId,
        actorId: input.actorId,
        action: "finance_paid",
        payload: {
          ...auditData,
          from: batch.status,
          to: "dibayar",
          paymentAmount: totalPaid / paymentScale,
        },
      });
      if (input.onBecamePaid) {
        await input.onBecamePaid(tx, {
          paymentId,
          documentNumber: batch.documentNumber,
        });
      }
    }

    return {
      paymentId,
      totalPaid: totalPaid / paymentScale,
      net: net / paymentScale,
      fullyPaid,
      becamePaid,
      documentNumber: batch.documentNumber,
    };
  });
}
