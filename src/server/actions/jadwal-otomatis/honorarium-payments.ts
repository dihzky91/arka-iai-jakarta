"use server";

import { and, asc, eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  getCurrentUserAccess,
  requireCapability,
  requirePermission,
} from "@/server/actions/auth";
import { db } from "@/server/db";
import {
  honorariumAuditLogs,
  honorariumBatches,
  honorariumDeductions,
  honorariumItems,
  honorariumPaymentProofs,
  honorariumPayments,
  instructorBankAccounts,
  instructors,
  users,
} from "@/server/db/schema";
import { dateSchema, toNumber } from "./honorarium-utils";

export type HonorariumPaymentRow = {
  id: string;
  batchId: string;
  instructorId: string | null;
  instructorName: string | null;
  amount: number;
  paymentReference: string;
  paidDate: string;
  proofId: string | null;
  proofFileName: string | null;
  proofUrl: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: Date;
};

const recordPaymentSchema = z.object({
  batchId: z.string().min(1),
  instructorId: z.string().min(1).optional(),
  amount: z.number().finite().positive("Nominal transfer harus lebih dari 0."),
  paymentReference: z.string().trim().min(1).max(200),
  paidDate: dateSchema,
  proofId: z.string().min(1).optional(),
  overrideReason: z.string().trim().max(500).optional(),
});

export async function listHonorariumPayments(
  batchId: string,
): Promise<HonorariumPaymentRow[]> {
  await requirePermission("honorarium", "view")
    .catch(() => requirePermission("jadwalPelatihan", "view"))
    .catch(() => requireCapability("keuangan:view"));

  const rows = await db
    .select({
      id: honorariumPayments.id,
      batchId: honorariumPayments.batchId,
      instructorId: honorariumPayments.instructorId,
      instructorName: instructors.name,
      amount: honorariumPayments.amount,
      paymentReference: honorariumPayments.paymentReference,
      paidDate: honorariumPayments.paidDate,
      proofId: honorariumPayments.proofId,
      proofFileName: honorariumPaymentProofs.fileName,
      proofUrl: honorariumPaymentProofs.fileUrl,
      createdBy: honorariumPayments.createdBy,
      createdByName: users.namaLengkap,
      createdAt: honorariumPayments.createdAt,
    })
    .from(honorariumPayments)
    .leftJoin(instructors, eq(honorariumPayments.instructorId, instructors.id))
    .leftJoin(
      honorariumPaymentProofs,
      eq(honorariumPayments.proofId, honorariumPaymentProofs.id),
    )
    .leftJoin(users, eq(honorariumPayments.createdBy, users.id))
    .where(eq(honorariumPayments.batchId, batchId))
    .orderBy(asc(honorariumPayments.createdAt));

  return rows.map((row) => ({
    ...row,
    amount: toNumber(row.amount),
  }));
}

async function getBatchPaymentContext(batchId: string) {
  const [batch] = await db
    .select({
      id: honorariumBatches.id,
      status: honorariumBatches.status,
      submittedBy: honorariumBatches.submittedBy,
      approvedBy: honorariumBatches.approvedBy,
      paidAt: honorariumBatches.paidAt,
    })
    .from(honorariumBatches)
    .where(eq(honorariumBatches.id, batchId))
    .limit(1);

  if (!batch) throw new Error("Batch honorarium tidak ditemukan.");

  const [grossRow, deductionRow] = await Promise.all([
    db
      .select({
        gross: sql<string>`COALESCE(SUM(${honorariumItems.amount}), 0)::text`,
      })
      .from(honorariumItems)
      .where(eq(honorariumItems.batchId, batchId)),
    db
      .select({
        total: sql<string>`COALESCE(SUM(${honorariumDeductions.amount}), 0)::text`,
      })
      .from(honorariumDeductions)
      .where(eq(honorariumDeductions.batchId, batchId)),
  ]);

  const gross = toNumber(grossRow[0]?.gross);
  const deduction = toNumber(deductionRow[0]?.total);
  const net = Math.max(0, gross - deduction);

  return { batch, net };
}

export async function recordHonorariumPayment(
  data: z.infer<typeof recordPaymentSchema>,
) {
  const session = await requirePermission("honorarium", "pay");
  const parsed = recordPaymentSchema.parse(data);
  const { batch, net } = await getBatchPaymentContext(parsed.batchId);

  if (
    batch.status !== "diproses_keuangan" &&
    batch.status !== "dibayar"
  ) {
    throw new Error(
      "Pembayaran hanya bisa dicatat saat batch berstatus Diproses atau Dibayar.",
    );
  }

  const access = await getCurrentUserAccess();
  const isSuperAdmin = access?.isSuperAdmin === true;
  const violatesMakerChecker =
    batch.approvedBy === session.user.id ||
    batch.submittedBy === session.user.id;
  if (violatesMakerChecker) {
    if (!isSuperAdmin || !parsed.overrideReason?.trim()) {
      throw new Error(
        "Maker-checker: pengaju/verifikator tidak boleh mencatat pembayaran batch yang sama. Super admin wajib mengisi alasan override.",
      );
    }
  }

  if (parsed.instructorId && parsed.instructorId !== "") {
    const instructorId = parsed.instructorId;
    const [grossRow, deductionRow, instructorPaidRow] = await Promise.all([
      db
        .select({
          gross: sql<string>`COALESCE(SUM(${honorariumItems.amount}), 0)::text`,
        })
        .from(honorariumItems)
        .where(
          and(
            eq(honorariumItems.batchId, parsed.batchId),
            eq(honorariumItems.paidInstructorId, instructorId),
          ),
        ),
      db
        .select({
          total: sql<string>`COALESCE(SUM(${honorariumDeductions.amount}), 0)::text`,
        })
        .from(honorariumDeductions)
        .where(
          and(
            eq(honorariumDeductions.batchId, parsed.batchId),
            eq(honorariumDeductions.instructorId, instructorId),
          ),
        ),
      db
        .select({
          total: sql<string>`COALESCE(SUM(${honorariumPayments.amount}), 0)::text`,
        })
        .from(honorariumPayments)
        .where(
          and(
            eq(honorariumPayments.batchId, parsed.batchId),
            eq(honorariumPayments.instructorId, instructorId),
          ),
        ),
    ]);

    const instructorGross = toNumber(grossRow[0]?.gross);
    if (instructorGross <= 0) {
      throw new Error("Instruktur tidak memiliki item pada batch ini.");
    }
    const instructorNet = Math.max(
      0,
      instructorGross - toNumber(deductionRow[0]?.total),
    );
    const alreadyPaidToInstructor = toNumber(instructorPaidRow[0]?.total);
    if (alreadyPaidToInstructor + parsed.amount > instructorNet + 0.01) {
      throw new Error(
        `Nominal transfer melebihi net instruktur (sisa ${Math.max(
          0,
          instructorNet - alreadyPaidToInstructor,
        ).toLocaleString("id-ID")}).`,
      );
    }
  }

  const [paidRow] = await db
    .select({
      total: sql<string>`COALESCE(SUM(${honorariumPayments.amount}), 0)::text`,
    })
    .from(honorariumPayments)
    .where(eq(honorariumPayments.batchId, parsed.batchId));
  const alreadyPaid = toNumber(paidRow?.total);

  if (alreadyPaid + parsed.amount > net + 0.01) {
    throw new Error(
      `Total pembayaran melebihi net batch (sisa ${Math.max(
        0,
        net - alreadyPaid,
      ).toLocaleString("id-ID")}).`,
    );
  }

  const paymentId = nanoid();
  await db.insert(honorariumPayments).values({
    id: paymentId,
    batchId: parsed.batchId,
    instructorId: parsed.instructorId ?? null,
    amount: parsed.amount.toFixed(2),
    paymentReference: parsed.paymentReference,
    paidDate: parsed.paidDate,
    proofId: parsed.proofId ?? null,
    createdBy: session.user.id,
  });

  await db.insert(honorariumAuditLogs).values({
    id: nanoid(),
    batchId: parsed.batchId,
    actorId: session.user.id,
    action: "payment_recorded",
    payload: {
      paymentId,
      instructorId: parsed.instructorId ?? null,
      amount: parsed.amount,
      paymentReference: parsed.paymentReference,
      paidDate: parsed.paidDate,
      makerCheckerOverrideReason: parsed.overrideReason ?? null,
    },
  });

  const totalPaid = alreadyPaid + parsed.amount;
  const fullyPaid = totalPaid + 0.01 >= net;

  if (fullyPaid && batch.status === "diproses_keuangan") {
    await db
      .update(honorariumBatches)
      .set({
        status: "dibayar",
        paidAt: new Date(`${parsed.paidDate}T00:00:00`),
        paidBy: session.user.id,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(honorariumBatches.id, parsed.batchId),
          eq(honorariumBatches.status, "diproses_keuangan"),
        ),
      );

    await db.insert(honorariumAuditLogs).values({
      id: nanoid(),
      batchId: parsed.batchId,
      actorId: session.user.id,
      action: "finance_paid",
      payload: {
        paymentReference: parsed.paymentReference,
        paymentAmount: totalPaid,
        paidDate: parsed.paidDate,
        paymentId,
        makerCheckerOverrideReason: parsed.overrideReason ?? null,
      },
    });
  }

  revalidatePath("/keuangan");
  revalidatePath("/keuangan/honorarium");
  revalidatePath(`/keuangan/honorarium/${parsed.batchId}`);
  revalidatePath(`/keuangan/honorarium/pengajuan/${parsed.batchId}`);

  return {
    ok: true as const,
    data: {
      paymentId,
      totalPaid,
      net,
      fullyPaid,
    },
  };
}

export async function exportHonorariumTransferInstructions(batchId: string) {
  await requirePermission("honorarium", "view")
    .catch(() => requireCapability("keuangan:view"));

  const rows = await db
    .select({
      instructorId: honorariumItems.paidInstructorId,
      instructorName: honorariumItems.paidInstructorName,
      gross: sql<string>`COALESCE(SUM(${honorariumItems.amount}), 0)::text`,
      bankName: instructorBankAccounts.bankName,
      accountNumber: instructorBankAccounts.accountNumber,
      accountHolder: instructorBankAccounts.accountHolder,
    })
    .from(honorariumItems)
    .leftJoin(
      instructorBankAccounts,
      and(
        eq(instructorBankAccounts.instructorId, honorariumItems.paidInstructorId),
        eq(instructorBankAccounts.isPrimary, true),
      ),
    )
    .where(eq(honorariumItems.batchId, batchId))
    .groupBy(
      honorariumItems.paidInstructorId,
      honorariumItems.paidInstructorName,
      instructorBankAccounts.bankName,
      instructorBankAccounts.accountNumber,
      instructorBankAccounts.accountHolder,
    )
    .orderBy(asc(honorariumItems.paidInstructorName));

  const deductionRows = await db
    .select({
      instructorId: honorariumDeductions.instructorId,
      total: sql<string>`COALESCE(SUM(${honorariumDeductions.amount}), 0)::text`,
    })
    .from(honorariumDeductions)
    .where(eq(honorariumDeductions.batchId, batchId))
    .groupBy(honorariumDeductions.instructorId);
  const deductionByInstructor = new Map(
    deductionRows.map((row) => [row.instructorId, toNumber(row.total)]),
  );

  const escape = (value: string | null | undefined) => {
    const text = value ?? "";
    return /[",\n\r]/.test(text)
      ? `"${text.replace(/"/g, '""')}"`
      : text;
  };

  const header = [
    "Nama Instruktur",
    "Bank",
    "Nomor Rekening",
    "Nama Pemilik Rekening",
    "Gross",
    "Potongan",
    "Net",
  ];
  const lines = [header.map(escape).join(",")];
  for (const row of rows) {
    const gross = toNumber(row.gross);
    const deduction = deductionByInstructor.get(row.instructorId) ?? 0;
    lines.push(
      [
        row.instructorName,
        row.bankName,
        row.accountNumber,
        row.accountHolder,
        gross.toFixed(2),
        deduction.toFixed(2),
        Math.max(0, gross - deduction).toFixed(2),
      ]
        .map(escape)
        .join(","),
    );
  }

  return {
    ok: true as const,
    data: {
      fileName: `instruksi-transfer-${batchId}.csv`,
      csv: lines.join("\n") + "\n",
    },
  };
}
