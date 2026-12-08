"use server";

import { and, asc, eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  requireCapability,
  requirePermission,
} from "@/server/actions/auth";
import { db } from "@/server/db";
import {
  honorariumAuditLogs,
  honorariumBatches,
  honorariumDeductions,
  honorariumItems,
  instructors,
} from "@/server/db/schema";
import {
  addDeductionSchema,
  formatCurrency,
  removeDeductionSchema,
  toNumber,
} from "./honorarium-utils";

// ─── TYPES ────────────────────────────────────────────────────────────────────

export type DeductionRow = {
  id: string;
  instructorId: string;
  instructorName: string;
  deductionType: string;
  description: string;
  amount: number;
  createdAt: Date;
};

// ─── FUNCTIONS ────────────────────────────────────────────────────────────────

export async function addHonorariumDeduction(
  data: z.infer<typeof addDeductionSchema>,
) {
  const session = await requirePermission("honorarium", "submit");
  const parsed = addDeductionSchema.parse(data);

  const id = nanoid();
  await db.transaction(async (tx) => {
    const [batch] = await tx
      .select({ status: honorariumBatches.status })
      .from(honorariumBatches)
      .where(eq(honorariumBatches.id, parsed.batchId))
      .for("update");

    if (!batch) throw new Error("Batch tidak ditemukan.");
    if (batch.status !== "draft")
      throw new Error("Potongan hanya bisa ditambahkan saat batch status draft.");

    const [grossRow] = await tx
      .select({
        gross: sql<string>`COALESCE(SUM(${honorariumItems.amount}), 0)::text`,
      })
      .from(honorariumItems)
      .where(
        and(
          eq(honorariumItems.batchId, parsed.batchId),
          eq(honorariumItems.paidInstructorId, parsed.instructorId),
        ),
      );
    const [existingRow] = await tx
      .select({
        total: sql<string>`COALESCE(SUM(${honorariumDeductions.amount}), 0)::text`,
      })
      .from(honorariumDeductions)
      .where(
        and(
          eq(honorariumDeductions.batchId, parsed.batchId),
          eq(honorariumDeductions.instructorId, parsed.instructorId),
        ),
      );

    const gross = toNumber(grossRow?.gross);
    const existingTotal = toNumber(existingRow?.total);
    if (gross <= 0) {
      throw new Error("Instruktur ini tidak memiliki item honorarium pada batch.");
    }
    if (existingTotal + parsed.amount > gross) {
      throw new Error(
        `Total potongan melebihi honor bruto instruktur (${formatCurrency(
          gross,
        )}).`,
      );
    }

    await tx.insert(honorariumDeductions).values({
      id,
      batchId: parsed.batchId,
      instructorId: parsed.instructorId,
      deductionType: parsed.deductionType,
      description: parsed.description,
      amount: parsed.amount.toFixed(2),
    });

    await tx.insert(honorariumAuditLogs).values({
      id: nanoid(),
      batchId: parsed.batchId,
      actorId: session.user.id,
      action: "deduction_added",
      payload: {
        deductionId: id,
        instructorId: parsed.instructorId,
        type: parsed.deductionType,
        amount: parsed.amount,
      },
    });
  });

  revalidatePath(`/keuangan/honorarium/pengajuan/${parsed.batchId}`);
  return { ok: true as const, deductionId: id };
}

export async function removeHonorariumDeduction(
  data: z.infer<typeof removeDeductionSchema>,
) {
  const session = await requirePermission("honorarium", "submit");
  const parsed = removeDeductionSchema.parse(data);

  const batchId = await db.transaction(async (tx) => {
    const [deduction] = await tx
      .select({
        id: honorariumDeductions.id,
        batchId: honorariumDeductions.batchId,
      })
      .from(honorariumDeductions)
      .where(eq(honorariumDeductions.id, parsed.deductionId))
      .limit(1);

    if (!deduction) throw new Error("Potongan tidak ditemukan.");

    const [batch] = await tx
      .select({ status: honorariumBatches.status })
      .from(honorariumBatches)
      .where(eq(honorariumBatches.id, deduction.batchId))
      .for("update");

    if (!batch || batch.status !== "draft")
      throw new Error("Potongan hanya bisa dihapus saat batch status draft.");

    const [removed] = await tx
      .delete(honorariumDeductions)
      .where(eq(honorariumDeductions.id, parsed.deductionId))
      .returning({ id: honorariumDeductions.id });
    if (!removed) throw new Error("Potongan tidak ditemukan.");

    await tx.insert(honorariumAuditLogs).values({
      id: nanoid(),
      batchId: deduction.batchId,
      actorId: session.user.id,
      action: "deduction_removed",
      payload: { deductionId: parsed.deductionId },
    });
    return deduction.batchId;
  });

  revalidatePath(`/keuangan/honorarium/pengajuan/${batchId}`);
  return { ok: true as const };
}

export async function listHonorariumDeductions(
  batchId: string,
): Promise<DeductionRow[]> {
  await requirePermission("honorarium", "view")
    .catch(() => requirePermission("jadwalPelatihan", "view"))
    .catch(() => requireCapability("keuangan:view"));

  const rows = await db
    .select({
      id: honorariumDeductions.id,
      instructorId: honorariumDeductions.instructorId,
      instructorName: instructors.name,
      deductionType: honorariumDeductions.deductionType,
      description: honorariumDeductions.description,
      amount: honorariumDeductions.amount,
      createdAt: honorariumDeductions.createdAt,
    })
    .from(honorariumDeductions)
    .innerJoin(
      instructors,
      eq(honorariumDeductions.instructorId, instructors.id),
    )
    .where(eq(honorariumDeductions.batchId, batchId))
    .orderBy(asc(honorariumDeductions.createdAt));

  return rows.map((row) => ({
    ...row,
    amount: toNumber(row.amount),
  }));
}
