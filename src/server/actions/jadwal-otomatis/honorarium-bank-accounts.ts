"use server";

import { and, asc, eq, ne } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  requireCapability,
  requirePermission,
} from "@/server/actions/auth";
import { db } from "@/server/db";
import {
  instructorBankAccounts,
  instructors,
} from "@/server/db/schema";
import { writeAuditLog } from "@/server/lib/audit";

export type InstructorBankAccountRow = {
  id: string;
  instructorId: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  isPrimary: boolean;
  notes: string | null;
};

const bankAccountSchema = z.object({
  id: z.string().optional(),
  instructorId: z.string().min(1),
  bankName: z.string().trim().min(1).max(150),
  accountNumber: z.string().trim().min(1).max(50),
  accountHolder: z.string().trim().min(1).max(200),
  isPrimary: z.boolean().default(false),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
});

export async function listInstructorBankAccounts(
  instructorId: string,
): Promise<InstructorBankAccountRow[]> {
  await requirePermission("honorarium", "view")
    .catch(() => requirePermission("jadwalPelatihan", "view"))
    .catch(() => requireCapability("keuangan:view"));

  return db
    .select({
      id: instructorBankAccounts.id,
      instructorId: instructorBankAccounts.instructorId,
      bankName: instructorBankAccounts.bankName,
      accountNumber: instructorBankAccounts.accountNumber,
      accountHolder: instructorBankAccounts.accountHolder,
      isPrimary: instructorBankAccounts.isPrimary,
      notes: instructorBankAccounts.notes,
    })
    .from(instructorBankAccounts)
    .where(eq(instructorBankAccounts.instructorId, instructorId))
    .orderBy(
      asc(instructorBankAccounts.isPrimary),
      asc(instructorBankAccounts.bankName),
    );
}

export async function upsertInstructorBankAccount(
  input: z.infer<typeof bankAccountSchema>,
) {
  const session = await requirePermission("honorarium", "manageBank")
    .catch(() => requireCapability("keuangan:pay"));
  const parsed = bankAccountSchema.parse(input);

  const [instructor] = await db
    .select({ id: instructors.id })
    .from(instructors)
    .where(eq(instructors.id, parsed.instructorId))
    .limit(1);
  if (!instructor) throw new Error("Instruktur tidak ditemukan.");

  const id = parsed.id ?? nanoid();

  await db.transaction(async (tx) => {
    if (parsed.isPrimary) {
      await tx
        .update(instructorBankAccounts)
        .set({ isPrimary: false, updatedAt: new Date() })
        .where(
          and(
            eq(instructorBankAccounts.instructorId, parsed.instructorId),
            ne(instructorBankAccounts.id, id),
          ),
        );
    }

    if (parsed.id) {
      const [updated] = await tx
        .update(instructorBankAccounts)
        .set({
          bankName: parsed.bankName,
          accountNumber: parsed.accountNumber,
          accountHolder: parsed.accountHolder,
          isPrimary: parsed.isPrimary,
          notes: parsed.notes || null,
          updatedBy: session.user.id,
          updatedAt: new Date(),
        })
        .where(eq(instructorBankAccounts.id, parsed.id))
        .returning({ id: instructorBankAccounts.id });
      if (!updated) throw new Error("Rekening tidak ditemukan.");
    } else {
      await tx.insert(instructorBankAccounts).values({
        id,
        instructorId: parsed.instructorId,
        bankName: parsed.bankName,
        accountNumber: parsed.accountNumber,
        accountHolder: parsed.accountHolder,
        isPrimary: parsed.isPrimary,
        notes: parsed.notes || null,
        updatedBy: session.user.id,
      });
    }
  });

  await writeAuditLog({
    userId: session.user.id,
    aksi: parsed.id ? "UPDATE_INSTRUCTOR_BANK_ACCOUNT" : "CREATE_INSTRUCTOR_BANK_ACCOUNT",
    entitasType: "instructor_bank_accounts",
    entitasId: id,
    detail: {
      instructorId: parsed.instructorId,
      bankName: parsed.bankName,
      isPrimary: parsed.isPrimary,
    },
  });

  revalidatePath(`/jadwal-otomatis/instruktur/${parsed.instructorId}`);
  revalidatePath("/keuangan/honorarium/pengajuan");

  return { ok: true as const, id };
}

export async function deleteInstructorBankAccount(id: string) {
  const session = await requirePermission("honorarium", "manageBank")
    .catch(() => requireCapability("keuangan:pay"));

  const [account] = await db
    .select({
      id: instructorBankAccounts.id,
      instructorId: instructorBankAccounts.instructorId,
    })
    .from(instructorBankAccounts)
    .where(eq(instructorBankAccounts.id, id))
    .limit(1);
  if (!account) return { ok: false as const, error: "Rekening tidak ditemukan." };

  await db
    .delete(instructorBankAccounts)
    .where(eq(instructorBankAccounts.id, id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "DELETE_INSTRUCTOR_BANK_ACCOUNT",
    entitasType: "instructor_bank_accounts",
    entitasId: id,
    detail: { instructorId: account.instructorId },
  });

  revalidatePath(`/jadwal-otomatis/instruktur/${account.instructorId}`);
  return { ok: true as const };
}
