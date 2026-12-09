"use server";

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import {
  getCurrentUserAccess,
  requirePermission,
} from "@/server/actions/auth";
import { db, type DBTransaction } from "@/server/db";
import { getHonorariumNetCents, normalizeHonorariumPaymentAmount, saveHonorariumPayment } from "@/server/lib/honorarium-payment";
import { getTodayIsoInJakarta } from "@/lib/utils";
import {
  honorariumAuditLogs,
  honorariumBatches,
  honorariumDeductions,
  honorariumItems,
  honorariumPayments,
  instructors,
  users,
} from "@/server/db/schema";
import {
  type HonorariumBatchStatus,
  type ExistingAssignmentRow,
  type ExpertiseLevel,
  batchIdSchema,
  batchIdsSchema,
  batchStatusLabelLoose,
  correctBatchPaymentSchema,
  formatCurrency,
  generateBatchSchema,
  generateFromSelectionSchema,
  getEligibleRows,
  markBatchPaidSchema,
  mergeNotes,
  nextHonorariumDocumentNumber,
  parsePaidDate,
  readObject,
  reopenBatchSchema,
  toNumber,
  isUniqueViolationOnHonorariumAssignment,
} from "./honorarium-utils";
import {
  getHonorariumNotificationRecipientIds,
  notifyHonorariumStatusTransition,
} from "@/server/lib/honorarium-notifications";
import { revalidateNotificationPaths } from "@/server/lib/notifications";
import { revalidateHonorariumPaths } from "./honorarium-revalidate";
import {
  getHonorariumReport,
  getOutstandingHonorariumSessions,
} from "./honorarium-report";

// ─── INTERNAL HELPERS ─────────────────────────────────────────────────────────

async function findExistingHonorariumAssignments(
  assignmentIds: string[],
): Promise<ExistingAssignmentRow[]> {
  if (assignmentIds.length === 0) return [];

  return db
    .select({
      assignmentId: honorariumItems.assignmentId,
      batchId: honorariumBatches.id,
      documentNumber: honorariumBatches.documentNumber,
      status: honorariumBatches.status,
    })
    .from(honorariumItems)
    .innerJoin(
      honorariumBatches,
      eq(honorariumItems.batchId, honorariumBatches.id),
    )
    .where(inArray(honorariumItems.assignmentId, assignmentIds));
}

function summarizeConflictBatches(existingRows: ExistingAssignmentRow[]) {
  const byBatch = new Map<
    string,
    {
      batchId: string;
      documentNumber: string;
      status: string;
      statusLabel: string;
    }
  >();

  for (const row of existingRows) {
    if (byBatch.has(row.batchId)) continue;
    byBatch.set(row.batchId, {
      batchId: row.batchId,
      documentNumber: row.documentNumber,
      status: row.status,
      statusLabel: batchStatusLabelLoose(row.status),
    });
  }

  return Array.from(byBatch.values()).sort((a, b) =>
    b.documentNumber.localeCompare(a.documentNumber),
  );
}

async function validateBatchCompletenessBeforeLock(tx: DBTransaction, batchId: string) {
  const [
    batchRow,
    itemAggregateRows,
    recapRows,
    deductionRows,
    paidAuditRows,
    paymentRows,
  ] = await Promise.all([
      tx
        .select({
          id: honorariumBatches.id,
          paidAt: honorariumBatches.paidAt,
          paidBy: honorariumBatches.paidBy,
        })
        .from(honorariumBatches)
        .where(eq(honorariumBatches.id, batchId))
        .limit(1),
      tx
        .select({
          itemCount: sql<number>`COUNT(*)::int`,
          totalAmount: sql<string>`COALESCE(SUM(${honorariumItems.amount}), 0)::text`,
        })
        .from(honorariumItems)
        .where(eq(honorariumItems.batchId, batchId)),
      tx
        .select({
          instructorId: honorariumItems.paidInstructorId,
          instructorName: honorariumItems.paidInstructorName,
          grossAmount: sql<string>`COALESCE(SUM(${honorariumItems.amount}), 0)::text`,
        })
        .from(honorariumItems)
        .where(eq(honorariumItems.batchId, batchId))
        .groupBy(
          honorariumItems.paidInstructorId,
          honorariumItems.paidInstructorName,
        ),
      tx
        .select({
          instructorId: honorariumDeductions.instructorId,
          instructorName: instructors.name,
          amount: honorariumDeductions.amount,
        })
        .from(honorariumDeductions)
        .leftJoin(
          instructors,
          eq(honorariumDeductions.instructorId, instructors.id),
        )
        .where(eq(honorariumDeductions.batchId, batchId)),
      tx
        .select({
          payload: honorariumAuditLogs.payload,
        })
        .from(honorariumAuditLogs)
        .where(
          and(
            eq(honorariumAuditLogs.batchId, batchId),
            inArray(honorariumAuditLogs.action, [
              "finance_paid",
              "finance_payment_corrected",
            ]),
          ),
        )
        .orderBy(desc(honorariumAuditLogs.createdAt))
        .limit(1),
      tx
        .select({
          amount: honorariumPayments.amount,
          paymentReference: honorariumPayments.paymentReference,
        })
        .from(honorariumPayments)
        .where(eq(honorariumPayments.batchId, batchId))
        .orderBy(asc(honorariumPayments.createdAt)),
    ]);

  const errors: string[] = [];
  const batch = batchRow[0];
  if (!batch) {
    return { errors: ["Batch honorarium tidak ditemukan."] };
  }

  if (!batch.paidAt) {
    errors.push(
      "Tanggal bayar belum tercatat. Tandai batch sebagai dibayar terlebih dahulu.",
    );
  }
  if (!batch.paidBy) {
    errors.push(
      "Petugas pembayaran belum tercatat. Ulangi proses tandai dibayar melalui sistem.",
    );
  }

  const aggregate = itemAggregateRows[0];
  const itemCount = aggregate?.itemCount ?? 0;
  const grossAmount = toNumber(aggregate?.totalAmount ?? 0);
  if (itemCount <= 0) {
    errors.push("Batch tidak memiliki item sesi honorarium.");
  }
  if (grossAmount <= 0) {
    errors.push("Total gross batch harus lebih dari 0.");
  }

  const grossByInstructor = new Map<string, { name: string; gross: number }>();
  for (const row of recapRows) {
    grossByInstructor.set(row.instructorId, {
      name: row.instructorName,
      gross: toNumber(row.grossAmount),
    });
  }

  const deductionByInstructor = new Map<
    string,
    { name: string; total: number }
  >();
  for (const row of deductionRows) {
    const current = deductionByInstructor.get(row.instructorId);
    deductionByInstructor.set(row.instructorId, {
      name: row.instructorName ?? row.instructorId,
      total: (current?.total ?? 0) + toNumber(row.amount),
    });
  }

  for (const [instructorId, deduction] of deductionByInstructor.entries()) {
    const gross = grossByInstructor.get(instructorId);
    if (!gross) {
      errors.push(
        `Potongan ditemukan untuk instruktur "${deduction.name}" yang tidak memiliki item honorarium di batch ini.`,
      );
      continue;
    }
    if (deduction.total > gross.gross) {
      errors.push(
        `Total potongan untuk "${gross.name}" (${formatCurrency(deduction.total)}) melebihi gross (${formatCurrency(gross.gross)}).`,
      );
    }
  }

  const paidPayload = readObject(paidAuditRows[0]?.payload);
  const latestPayment = paymentRows[paymentRows.length - 1] ?? null;
  const paymentReference =
    latestPayment?.paymentReference ?? paidPayload?.paymentReference;
  if (
    typeof paymentReference !== "string" ||
    paymentReference.trim().length === 0
  ) {
    errors.push("Referensi transfer belum diisi pada proses tandai dibayar.");
  }

  const paymentAmountRaw = paidPayload?.paymentAmount;
  const parsedAuditPaymentAmount =
    typeof paymentAmountRaw === "number"
      ? paymentAmountRaw
      : typeof paymentAmountRaw === "string"
        ? Number.parseFloat(paymentAmountRaw)
        : Number.NaN;
  const paymentAmount =
    paymentRows.length > 0
      ? paymentRows.reduce((sum, row) => sum + toNumber(row.amount), 0)
      : parsedAuditPaymentAmount;
  if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
    errors.push(
      "Nominal pembayaran belum tercatat pada proses tandai dibayar.",
    );
  } else {
    let expectedNet = 0;
    for (const [instructorId, gross] of grossByInstructor.entries()) {
      const deduction = deductionByInstructor.get(instructorId)?.total ?? 0;
      expectedNet += Math.max(0, gross.gross - deduction);
    }
    const diff = Math.abs(paymentAmount - expectedNet);
    if (diff > 0.01) {
      errors.push(
        `Rekonsiliasi gagal: nominal pembayaran (${formatCurrency(paymentAmount)}) tidak sama dengan total net batch (${formatCurrency(expectedNet)}).`,
      );
    }
  }

  return { errors };
}

// ─── TRANSITION ───────────────────────────────────────────────────────────────

async function transitionBatchStatus(params: {
  batchId: string;
  from: HonorariumBatchStatus;
  to: HonorariumBatchStatus;
  actorId: string;
  action: string;
  note?: string;
  payload?: Record<string, unknown>;
  paidAt?: Date | null;
  paidBy?: string | null;
  submittedAt?: Date | null;
  submittedBy?: string | null;
  approvedAt?: Date | null;
  approvedBy?: string | null;
  lockedAt?: Date | null;
  lockedBy?: string | null;
  returnedAt?: Date | null;
  returnedBy?: string | null;
  returnedReason?: string | null;
  validate?: (tx: DBTransaction, paidBy: string | null) => Promise<void>;
}) {
  // Resolve penerima berbasis capability sebelum membuka transaksi agar tidak mengambil koneksi pool tambahan di dalam tx.
  const recipientIds = await getHonorariumNotificationRecipientIds(params.to);

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: honorariumBatches.id,
        documentNumber: honorariumBatches.documentNumber,
        status: honorariumBatches.status,
        internalNotes: honorariumBatches.internalNotes,
        paidBy: honorariumBatches.paidBy,
      })
      .from(honorariumBatches)
      .where(eq(honorariumBatches.id, params.batchId))
      .for("update");

    if (!existing) {
      throw new Error("Batch honorarium tidak ditemukan.");
    }
    if (existing.status !== params.from) {
      throw new Error(
        `Status batch harus ${params.from}, status saat ini ${existing.status}.`,
      );
    }

    await params.validate?.(tx, existing.paidBy);

    const updatePayload: Partial<typeof honorariumBatches.$inferInsert> = {
      status: params.to,
      internalNotes: mergeNotes(existing.internalNotes, params.note),
      updatedAt: new Date(),
    };

    if (params.submittedAt !== undefined)
      updatePayload.submittedAt = params.submittedAt;
    if (params.submittedBy !== undefined)
      updatePayload.submittedBy = params.submittedBy;
    if (params.paidAt !== undefined) updatePayload.paidAt = params.paidAt;
    if (params.paidBy !== undefined) updatePayload.paidBy = params.paidBy;
    if (params.approvedAt !== undefined)
      updatePayload.approvedAt = params.approvedAt;
    if (params.approvedBy !== undefined)
      updatePayload.approvedBy = params.approvedBy;
    if (params.lockedAt !== undefined) updatePayload.lockedAt = params.lockedAt;
    if (params.lockedBy !== undefined) updatePayload.lockedBy = params.lockedBy;
    if (params.returnedAt !== undefined)
      updatePayload.returnedAt = params.returnedAt;
    if (params.returnedBy !== undefined)
      updatePayload.returnedBy = params.returnedBy;
    if (params.returnedReason !== undefined)
      updatePayload.returnedReason = params.returnedReason;

    const [updated] = await tx
      .update(honorariumBatches)
      .set(updatePayload)
      .where(
        and(
          eq(honorariumBatches.id, params.batchId),
          eq(honorariumBatches.status, params.from),
        ),
      )
      .returning({ id: honorariumBatches.id });

    if (!updated) {
      throw new Error("Batch gagal diperbarui karena status berubah.");
    }

    const auditLogId = nanoid();
    await tx.insert(honorariumAuditLogs).values({
      id: auditLogId,
      batchId: params.batchId,
      actorId: params.actorId,
      action: params.action,
      payload: {
        from: params.from,
        to: params.to,
        ...(params.payload ?? {}),
      },
    });
    await notifyHonorariumStatusTransition(
      {
        batchId: params.batchId,
        documentNumber: existing.documentNumber,
        from: params.from,
        to: params.to,
        actorId: params.actorId,
        transitionId: auditLogId,
        recipientIds,
      },
      tx,
    );
    return { documentNumber: existing.documentNumber, auditLogId };
  });

  await revalidateHonorariumPaths(params.batchId);
  revalidateNotificationPaths();
}

// ─── EXPORTED WORKFLOW ACTIONS ────────────────────────────────────────────────

export async function submitHonorariumBatchToFinance(batchId: string) {
  const session = await requirePermission("honorarium", "submit");
  const parsed = batchIdSchema.parse({ batchId });

  await transitionBatchStatus({
    batchId: parsed.batchId,
    from: "draft",
    to: "dikirim_ke_keuangan",
    actorId: session.user.id,
    action: "submitted_to_finance",
    submittedAt: new Date(),
    submittedBy: session.user.id,
    approvedAt: null,
    approvedBy: null,
    paidAt: null,
    paidBy: null,
    lockedAt: null,
    lockedBy: null,
    returnedAt: null,
    returnedBy: null,
    returnedReason: null,
  });

  return { ok: true as const };
}

export async function markHonorariumBatchInProcess(batchId: string) {
  const session = await requirePermission("honorarium", "verify");
  const parsed = batchIdSchema.parse({ batchId });

  const [existing] = await db
    .select({ submittedBy: honorariumBatches.submittedBy })
    .from(honorariumBatches)
    .where(eq(honorariumBatches.id, parsed.batchId))
    .limit(1);

  if (!existing) throw new Error("Batch honorarium tidak ditemukan.");
  if (existing.submittedBy === session.user.id) {
    throw new Error(
      "Maker-checker: pengaju tidak boleh memverifikasi batch yang dia ajukan sendiri.",
    );
  }

  await transitionBatchStatus({
    batchId: parsed.batchId,
    from: "dikirim_ke_keuangan",
    to: "diproses_keuangan",
    actorId: session.user.id,
    action: "finance_verified",
    approvedAt: new Date(),
    approvedBy: session.user.id,
    returnedAt: null,
    returnedBy: null,
    returnedReason: null,
  });

  return { ok: true as const };
}

export async function returnHonorariumBatch(data: {
  batchId: string;
  reason: string;
}) {
  const session = await requirePermission("honorarium", "verify");
  const parsed = z
    .object({
      batchId: z.string().min(1),
      reason: z.string().trim().min(1).max(500),
    })
    .parse(data);

  const [existing] = await db
    .select({ status: honorariumBatches.status })
    .from(honorariumBatches)
    .where(eq(honorariumBatches.id, parsed.batchId))
    .limit(1);

  if (!existing) throw new Error("Batch honorarium tidak ditemukan.");
  if (
    existing.status !== "dikirim_ke_keuangan" &&
    existing.status !== "diproses_keuangan"
  ) {
    throw new Error(
      "Batch hanya bisa dikembalikan saat status Dikirim atau Diproses Keuangan.",
    );
  }

  await transitionBatchStatus({
    batchId: parsed.batchId,
    from: existing.status as HonorariumBatchStatus,
    to: "dikembalikan",
    actorId: session.user.id,
    action: "finance_returned",
    validate: async (tx) => {
      const [payment] = await tx.select({ id: honorariumPayments.id })
        .from(honorariumPayments).where(eq(honorariumPayments.batchId, parsed.batchId)).limit(1);
      if (payment) throw new Error("Batch sudah memiliki transfer tercatat. Gunakan Reopen Batch jika transfer perlu dikoreksi.");
    },
    returnedAt: new Date(),
    returnedBy: session.user.id,
    returnedReason: parsed.reason,
    approvedAt: null,
    approvedBy: null,
    paidAt: null,
    paidBy: null,
    lockedAt: null,
    lockedBy: null,
  });

  return { ok: true as const };
}

export async function reopenReturnedHonorariumBatch(batchId: string) {
  const session = await requirePermission("honorarium", "submit");
  const parsed = batchIdSchema.parse({ batchId });

  await transitionBatchStatus({
    batchId: parsed.batchId,
    from: "dikembalikan",
    to: "draft",
    actorId: session.user.id,
    action: "revision_started",
    submittedAt: null,
    submittedBy: null,
    approvedAt: null,
    approvedBy: null,
    paidAt: null,
    paidBy: null,
    lockedAt: null,
    lockedBy: null,
    returnedAt: null,
    returnedBy: null,
    returnedReason: null,
  });

  return { ok: true as const };
}

export async function bulkMarkHonorariumBatchesInProcess(batchIds: string[]) {
  await requirePermission("honorarium", "verify");
  const parsed = batchIdsSchema.parse({ batchIds });
  const uniqueBatchIds = Array.from(new Set(parsed.batchIds));
  const errors: string[] = [];
  let processed = 0;

  for (const batchId of uniqueBatchIds) {
    try {
      await markHonorariumBatchInProcess(batchId);
      processed += 1;
    } catch (error) {
      errors.push(
        error instanceof Error
          ? error.message
          : `Batch ${batchId} gagal diproses.`,
      );
    }
  }

  return {
    ok: errors.length === 0,
    processed,
    failed: errors.length,
    errors,
  };
}

export async function markHonorariumBatchPaid(
  data: z.infer<typeof markBatchPaidSchema>,
) {
  const session = await requirePermission("honorarium", "pay");
  const parsed = markBatchPaidSchema.parse(data);
  const access = await getCurrentUserAccess();
  const paidRecipientIds = await getHonorariumNotificationRecipientIds("dibayar");
  const saved = await saveHonorariumPayment({
    ...parsed,
    amount: parsed.paymentAmount,
    actorId: session.user.id,
    isSuperAdmin: access?.isSuperAdmin === true,
    fullBatch: true,
    onBecamePaid: async (tx, info) => {
      await notifyHonorariumStatusTransition(
        {
          batchId: parsed.batchId,
          documentNumber: info.documentNumber,
          from: "diproses_keuangan",
          to: "dibayar",
          actorId: session.user.id,
          transitionId: `paid:${info.paymentId}`,
          recipientIds: paidRecipientIds,
        },
        tx,
      );
    },
  });

  await revalidateHonorariumPaths(parsed.batchId);
  if (saved.becamePaid) {
    revalidateNotificationPaths();
  }
  return { ok: true as const };
}

export async function correctHonorariumBatchPayment(
  data: z.infer<typeof correctBatchPaymentSchema>,
) {
  const session = await requirePermission("honorarium", "pay");
  const parsed = correctBatchPaymentSchema.parse(data);

  const amountCents = normalizeHonorariumPaymentAmount(parsed.paymentAmount);
  await db.transaction(async (tx) => {
    const [batch] = await tx
      .select({
        id: honorariumBatches.id,
        status: honorariumBatches.status,
        paidAt: honorariumBatches.paidAt,
        paidBy: honorariumBatches.paidBy,
      })
      .from(honorariumBatches)
      .where(eq(honorariumBatches.id, parsed.batchId))
      .for("update");

    if (!batch) throw new Error("Batch honorarium tidak ditemukan.");
    if (batch.status !== "dibayar") {
      throw new Error(
        "Koreksi pembayaran hanya bisa dilakukan saat status batch Dibayar dan belum Locked.",
      );
    }

    const [previousPaymentLogs, existingPayments] = await Promise.all([
      tx
        .select({
          payload: honorariumAuditLogs.payload,
        })
        .from(honorariumAuditLogs)
        .where(
          and(
            eq(honorariumAuditLogs.batchId, parsed.batchId),
            inArray(honorariumAuditLogs.action, [
              "finance_paid",
              "finance_payment_corrected",
            ]),
          ),
        )
        .orderBy(desc(honorariumAuditLogs.createdAt))
        .limit(1),
      tx
        .select({
          id: honorariumPayments.id,
          amount: honorariumPayments.amount,
          paymentReference: honorariumPayments.paymentReference,
          paidDate: honorariumPayments.paidDate,
        })
        .from(honorariumPayments)
        .where(eq(honorariumPayments.batchId, parsed.batchId))
        .orderBy(asc(honorariumPayments.createdAt)),
    ]);

    if (existingPayments.length > 1) {
      throw new Error(
        "Koreksi pembayaran tunggal tidak dapat digunakan untuk batch dengan lebih dari satu catatan transfer. Silakan reopen batch jika perlu mengubah rincian transfer.",
      );
    }

    const net = await getHonorariumNetCents(tx, parsed.batchId);
    if (amountCents !== net) throw new Error("Nominal koreksi harus sama dengan total net batch.");

    const previousPayment = readObject(previousPaymentLogs[0]?.payload);
    const existingPayment = existingPayments[0] ?? null;
    const resolvedPaidDate =
      parsed.paidDate || existingPayment?.paidDate || getTodayIsoInJakarta();

    const [updated] = await tx
      .update(honorariumBatches)
      .set({
        paidAt: parsePaidDate(resolvedPaidDate),
        paidBy: session.user.id,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(honorariumBatches.id, parsed.batchId),
          eq(honorariumBatches.status, "dibayar"),
        ),
      )
      .returning({ id: honorariumBatches.id });

    if (!updated) {
      throw new Error("Batch gagal diperbarui karena status berubah.");
    }

    if (existingPayment) {
      await tx
        .update(honorariumPayments)
        .set({
          amount: (amountCents / 100).toFixed(2),
          paymentReference: parsed.paymentReference,
          paidDate: resolvedPaidDate,
        })
        .where(eq(honorariumPayments.id, existingPayment.id));
    } else {
      await tx.insert(honorariumPayments).values({
        id: nanoid(),
        batchId: parsed.batchId,
        instructorId: null,
        amount: (amountCents / 100).toFixed(2),
        paymentReference: parsed.paymentReference,
        paidDate: resolvedPaidDate,
        createdBy: session.user.id,
      });
    }

    await tx.insert(honorariumAuditLogs).values({
      id: nanoid(),
      batchId: parsed.batchId,
      actorId: session.user.id,
      action: "finance_payment_corrected",
      payload: {
        paymentReference: parsed.paymentReference,
        paidDate: parsed.paidDate || null,
        paymentAmount: amountCents / 100,
        previousPaymentReference:
          existingPayment?.paymentReference ??
          previousPayment?.paymentReference ??
          null,
        previousPaidDate:
          existingPayment?.paidDate ??
          previousPayment?.paidDate ??
          batch.paidAt?.toISOString() ??
          null,
        previousPaymentAmount: existingPayment
          ? toNumber(existingPayment.amount)
          : (previousPayment?.paymentAmount ?? null),
        previousPaidBy: batch.paidBy,
        reason: parsed.reason,
      },
    });
  });

  await revalidateHonorariumPaths(parsed.batchId);

  return { ok: true as const };
}

export async function lockHonorariumBatch(
  batchId: string,
  overrideReason?: string,
) {
  const session = await requirePermission("honorarium", "lock");
  const parsed = batchIdSchema.parse({ batchId });

  const access = await getCurrentUserAccess();
  await transitionBatchStatus({
    batchId: parsed.batchId,
    from: "dibayar",
    to: "locked",
    actorId: session.user.id,
    action: "batch_locked",
    validate: async (tx, paidBy) => {
      if (paidBy === session.user.id && (!access?.isSuperAdmin || !overrideReason?.trim())) {
        throw new Error("Maker-checker: pembayar tidak boleh melakukan lock pada batch yang sama. Super admin wajib mengisi alasan override.");
      }
      const validation = await validateBatchCompletenessBeforeLock(tx, parsed.batchId);
      if (validation.errors.length > 0) {
        throw new Error(`Batch belum bisa di-lock: ${validation.errors.join(" | ")}`);
      }
    },
    lockedAt: new Date(),
    lockedBy: session.user.id,
    payload: {
      makerCheckerOverrideReason: overrideReason?.trim() || null,
    },
  });

  return { ok: true as const };
}

const REOPEN_ALLOWED_FROM: HonorariumBatchStatus[] = [
  "dikirim_ke_keuangan",
  "diproses_keuangan",
  "dibayar",
  "locked",
];

export async function reopenHonorariumBatch(
  data: z.infer<typeof reopenBatchSchema>,
) {
  const session = await requirePermission("honorarium", "reopen");
  const parsed = reopenBatchSchema.parse(data);
  const reopenRecipientIds = await getHonorariumNotificationRecipientIds("draft");

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: honorariumBatches.id,
        documentNumber: honorariumBatches.documentNumber,
        status: honorariumBatches.status,
        internalNotes: honorariumBatches.internalNotes,
      })
      .from(honorariumBatches)
      .where(eq(honorariumBatches.id, parsed.batchId))
      .for("update");

    if (!existing) throw new Error("Batch tidak ditemukan.");
    if (!REOPEN_ALLOWED_FROM.includes(existing.status as HonorariumBatchStatus)) {
      throw new Error(
        `Batch dengan status ${existing.status} tidak bisa di-reopen.`,
      );
    }

    const deletedPayments = await tx
      .delete(honorariumPayments)
      .where(eq(honorariumPayments.batchId, parsed.batchId))
      .returning({ id: honorariumPayments.id });

    await tx
      .update(honorariumBatches)
      .set({
        status: "draft",
        internalNotes: mergeNotes(
          existing.internalNotes,
          `[REOPEN] ${parsed.reason}`,
        ),
        submittedAt: null,
        submittedBy: null,
        approvedAt: null,
        approvedBy: null,
        paidAt: null,
        paidBy: null,
        lockedAt: null,
        lockedBy: null,
        returnedAt: null,
        returnedBy: null,
        returnedReason: null,
        updatedAt: new Date(),
      })
      .where(eq(honorariumBatches.id, parsed.batchId));

    const auditLogId = nanoid();
    await tx.insert(honorariumAuditLogs).values({
      id: auditLogId,
      batchId: parsed.batchId,
      actorId: session.user.id,
      action: "batch_reopened",
      payload: {
        from: existing.status,
        to: "draft",
        reason: parsed.reason,
        clearedPaymentCount: deletedPayments.length,
      },
    });
    await notifyHonorariumStatusTransition(
      {
        batchId: parsed.batchId,
        documentNumber: existing.documentNumber,
        from: existing.status as HonorariumBatchStatus,
        to: "draft",
        actorId: session.user.id,
        transitionId: auditLogId,
        recipientIds: reopenRecipientIds,
      },
      tx,
    );
    return { existing, auditLogId };
  });

  await revalidateHonorariumPaths(parsed.batchId);
  revalidateNotificationPaths();

  return { ok: true as const };
}

// ─── GENERATE BATCH (UNIFIED) ─────────────────────────────────────────────────

/** Shared shape between HonorariumReportRow and OutstandingHonorariumSession for batch generation. */
type EligibleRow = {
  assignmentId: string;
  sessionId: string;
  kelasId: string;
  programId: string;
  scheduledDate: string;
  paidInstructorId: string;
  paidInstructorName: string;
  source: "planned" | "actual";
  materiBlock: string;
  expertiseLevel: ExpertiseLevel;
  rateSource: "override_instructor" | "matrix_standard" | "missing";
  rateAmount?: number;
  totalAmount: number;
};

type GenerateBatchInput =
  | { mode: "dateRange"; startDate: string; endDate: string; internalNotes?: string }
  | { mode: "selection"; assignmentIds: string[]; internalNotes?: string };

async function generateBatchCore(input: GenerateBatchInput) {
  const session = await requirePermission("honorarium", "submit");

  // 1. Resolve eligible rows based on input mode
  let eligibleRows: EligibleRow[];
  let periodStart: string;
  let periodEnd: string;
  let auditSource: string | undefined;

  if (input.mode === "dateRange") {
    const parsed = generateBatchSchema.parse({
      startDate: input.startDate,
      endDate: input.endDate,
      internalNotes: input.internalNotes,
    });

    if (parsed.startDate > parsed.endDate) {
      throw new Error("Tanggal mulai harus <= tanggal akhir.");
    }

    const report = await getHonorariumReport({
      startDate: parsed.startDate,
      endDate: parsed.endDate,
    });

    const rows = getEligibleRows(report.rows);
    if (rows.length === 0) {
      return {
        ok: false as const,
        message: "Tidak ada sesi layak bayar (completed + accepted) pada periode ini.",
      };
    }

    eligibleRows = rows;
    periodStart = parsed.startDate;
    periodEnd = parsed.endDate;
  } else {
    const parsed = generateFromSelectionSchema.parse({
      assignmentIds: input.assignmentIds,
      internalNotes: input.internalNotes,
    });

    const outstanding = await getOutstandingHonorariumSessions();
    const selectedSessions = outstanding.sessions.filter((s) =>
      parsed.assignmentIds.includes(s.assignmentId),
    );

    if (selectedSessions.length === 0) {
      return {
        ok: false as const,
        message: "Tidak ada sesi eligible dari yang dipilih. Pastikan sesi sudah selesai dan belum masuk batch.",
      };
    }

    eligibleRows = selectedSessions;
    const dates = selectedSessions.map((s) => s.scheduledDate).sort();
    periodStart = dates[0]!;
    periodEnd = dates[dates.length - 1]!;
    auditSource = "outstanding_selection";
  }

  // 2. Deduplicate by assignmentId
  const uniqueEligibleRows = Array.from(
    new Map(eligibleRows.map((row) => [row.assignmentId, row])).values(),
  );

  // 3. Validate rates
  const missingRateRows = uniqueEligibleRows.filter(
    (row) => row.rateSource === "missing",
  );
  if (missingRateRows.length > 0) {
    return {
      ok: false as const,
      message: input.mode === "dateRange"
        ? "Draft gagal dibuat karena ada sesi tanpa tarif. Lengkapi master tarif/override instruktur terlebih dahulu."
        : `Draft gagal: ${missingRateRows.length} sesi belum punya tarif. Lengkapi master tarif terlebih dahulu.`,
    };
  }

  // 4. Check existing assignments conflict
  const existingAssignmentRows = await findExistingHonorariumAssignments(
    uniqueEligibleRows.map((row) => row.assignmentId),
  );

  if (existingAssignmentRows.length > 0) {
    const conflictDocs = summarizeConflictBatches(existingAssignmentRows)
      .map((r) => `${r.documentNumber} (${r.statusLabel})`)
      .slice(0, 3)
      .join(", ");
    const moreCount =
      existingAssignmentRows.length > 3
        ? ` dan ${existingAssignmentRows.length - 3} batch lainnya`
        : "";
    return {
      ok: false as const,
      message: input.mode === "dateRange"
        ? `Draft gagal dibuat karena ada ${existingAssignmentRows.length} sesi yang sudah masuk batch honorarium sebelumnya. Hapus/review batch lama terlebih dahulu (${conflictDocs}${moreCount}).`
        : `Draft gagal: ${existingAssignmentRows.length} sesi sudah masuk batch lain (${conflictDocs}).`,
    };
  }

  // 5. Create batch
  const batchId = nanoid();
  const documentNumber = nextHonorariumDocumentNumber();
  const internalNotes = input.internalNotes?.trim() || null;

  await db.insert(honorariumBatches).values({
    id: batchId,
    documentNumber,
    periodStart,
    periodEnd,
    status: "draft",
    generatedBy: session.user.id,
    internalNotes,
  });

  // 6. Insert items
  try {
    await db.insert(honorariumItems).values(
      uniqueEligibleRows.map((row) => ({
        id: nanoid(),
        batchId,
        assignmentId: row.assignmentId,
        sessionId: row.sessionId,
        kelasId: row.kelasId,
        programId: row.programId,
        scheduledDate: row.scheduledDate,
        paidInstructorId: row.paidInstructorId,
        paidInstructorName: row.paidInstructorName,
        source: row.source,
        materiBlock: row.materiBlock,
        expertiseLevelSnapshot: row.expertiseLevel,
        rateSnapshot: (row.rateAmount ?? row.totalAmount).toFixed(2),
        amount: row.totalAmount.toFixed(2),
      })),
    );
  } catch (error) {
    await db.delete(honorariumBatches).where(eq(honorariumBatches.id, batchId));
    if (isUniqueViolationOnHonorariumAssignment(error)) {
      const msg = input.mode === "dateRange"
        ? "Generate dibatalkan karena beberapa sesi sudah masuk batch lain. Refresh daftar batch lalu review batch yang bentrok."
        : "Generate dibatalkan: beberapa sesi sudah masuk batch lain. Refresh dan coba lagi.";
      if (input.mode === "selection") {
        return { ok: false as const, message: msg };
      }
      throw new Error(msg);
    }
    throw error;
  }

  // 7. Audit log
  const totalAmount = uniqueEligibleRows.reduce(
    (sum, row) => sum + row.totalAmount,
    0,
  );

  await db.insert(honorariumAuditLogs).values({
    id: nanoid(),
    batchId,
    actorId: session.user.id,
    action: "generated_draft",
    payload: {
      periodStart,
      periodEnd,
      eligibleItemCount: uniqueEligibleRows.length,
      totalAmount,
      ...(auditSource ? { source: auditSource } : {}),
    },
  });

  // 8. Revalidate
  await revalidateHonorariumPaths();

  return {
    ok: true as const,
    batchId,
    documentNumber,
    itemCount: uniqueEligibleRows.length,
    totalAmount,
  };
}

/**
 * Generate honorarium batch from a date range (report-based).
 */
export async function generateHonorariumBatch(
  data: z.infer<typeof generateBatchSchema>,
) {
  return generateBatchCore({
    mode: "dateRange",
    startDate: data.startDate,
    endDate: data.endDate,
    internalNotes: data.internalNotes,
  });
}

/**
 * Generate honorarium batch from selected outstanding sessions.
 */
export async function generateHonorariumBatchFromSelection(
  data: z.infer<typeof generateFromSelectionSchema>,
) {
  return generateBatchCore({
    mode: "selection",
    assignmentIds: data.assignmentIds,
    internalNotes: data.internalNotes,
  });
}

// ─── DELETE BATCH ─────────────────────────────────────────────────────────────

export async function deleteHonorariumBatch(batchId: string) {
  const session = await requirePermission("honorarium", "submit");
  const parsed = batchIdSchema.parse({ batchId });

  const existing = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: honorariumBatches.id,
        status: honorariumBatches.status,
        documentNumber: honorariumBatches.documentNumber,
      })
      .from(honorariumBatches)
      .where(eq(honorariumBatches.id, parsed.batchId))
      .for("update");

    if (!existing) {
      throw new Error("Batch honorarium tidak ditemukan.");
    }

    if (existing.status !== "draft") {
      throw new Error("Hanya batch status Draft yang boleh dihapus.");
    }

    const [payment] = await tx.select({ id: honorariumPayments.id })
      .from(honorariumPayments).where(eq(honorariumPayments.batchId, parsed.batchId)).limit(1);
    if (payment) throw new Error("Batch dengan transfer tercatat tidak dapat dihapus.");

    await tx
      .delete(honorariumBatches)
      .where(eq(honorariumBatches.id, parsed.batchId));
    return existing;
  });

  await revalidateHonorariumPaths(parsed.batchId);

  return {
    ok: true as const,
    batchId: parsed.batchId,
    documentNumber: existing.documentNumber,
    deletedBy: session.user.id,
  };
}
