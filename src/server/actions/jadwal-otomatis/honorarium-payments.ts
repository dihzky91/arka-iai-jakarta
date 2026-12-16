"use server";

import { and, asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  getCurrentUserAccess,
  requireCapability,
  requirePermission,
} from "@/server/actions/auth";
import { db } from "@/server/db";
import { groupHonorariumClassReferences } from "@/lib/honorarium-class-reference";
import {
  honorariumDeductions,
  honorariumItems,
  honorariumPaymentProofs,
  honorariumPayments,
  instructorBankAccounts,
  instructors,
  kelasPelatihan,
  classTypes,
  programs,
  users,
} from "@/server/db/schema";
import { saveHonorariumPayment } from "@/server/lib/honorarium-payment";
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

export async function recordHonorariumPayment(
  data: z.infer<typeof recordPaymentSchema>,
) {
  const session = await requirePermission("honorarium", "pay");
  const parsed = recordPaymentSchema.parse(data);
  const access = await getCurrentUserAccess();
  const { paymentId, totalPaid, net, fullyPaid } = await saveHonorariumPayment({
    ...parsed,
    actorId: session.user.id,
    isSuperAdmin: access?.isSuperAdmin === true,
  });
  revalidatePath("/keuangan");
  revalidatePath("/keuangan/honorarium");
  revalidatePath(`/keuangan/honorarium/${parsed.batchId}`);
  revalidatePath(`/keuangan/honorarium/pengajuan/${parsed.batchId}`);
  return { ok: true as const, data: { paymentId, totalPaid, net, fullyPaid } };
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

  const [deductionRows, classRows] = await Promise.all([
    db
      .select({
        instructorId: honorariumDeductions.instructorId,
        total: sql<string>`COALESCE(SUM(${honorariumDeductions.amount}), 0)::text`,
      })
      .from(honorariumDeductions)
      .where(eq(honorariumDeductions.batchId, batchId))
      .groupBy(honorariumDeductions.instructorId),
    db
      .selectDistinct({
        instructorId: honorariumItems.paidInstructorId,
        kelasId: honorariumItems.kelasId,
        programName: programs.name,
        namaKelas: kelasPelatihan.namaKelas,
        angkatan: kelasPelatihan.angkatan,
        classTypeName: classTypes.name,
      })
      .from(honorariumItems)
      .innerJoin(programs, eq(honorariumItems.programId, programs.id))
      .innerJoin(kelasPelatihan, eq(honorariumItems.kelasId, kelasPelatihan.id))
      .innerJoin(classTypes, eq(kelasPelatihan.classTypeId, classTypes.id))
      .where(eq(honorariumItems.batchId, batchId)),
  ]);
  const classesByInstructor = groupHonorariumClassReferences(classRows, (row) => row.instructorId);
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
    "Kelas Pelatihan",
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
        (classesByInstructor.get(row.instructorId) ?? []).join("; ").replace(/^[=+\-@\t\r\n]/, (prefix) => "'" + prefix),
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
