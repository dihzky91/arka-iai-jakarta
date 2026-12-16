"use server";

import { eq, asc, and, gte, inArray, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/server/db";
import {
  instructors,
  instructorExpertise,
  instructorRates,
  instructorBankAccounts,
  classSessions,
  sessionAssignments,
  kelasPelatihan,
  programs,
} from "@/server/db/schema";
import { requireAnyCapability, requirePermission } from "@/server/actions/auth";
import { addDaysToIsoDate, getTodayIsoInJakarta } from "@/lib/utils";

const expertiseLevelSchema = z.enum(["basic", "middle", "senior"]);
const teachingModePreferenceSchema = z.enum(["online", "offline", "both"]);
export type TeachingModePreference = z.infer<typeof teachingModePreferenceSchema>;

const instructorExpertiseInputSchema = z.object({
  programId: z.string().min(1),
  materiBlock: z.string().trim().min(1).max(100),
  level: expertiseLevelSchema.default("middle"),
});

const instructorRateInputSchema = z.object({
  programId: z.string().min(1),
  materiBlock: z.string().trim().min(1).max(100),
  mode: z.enum(["online", "offline"]),
  rateAmount: z.number().finite().min(0),
});

const instructorBankAccountInputSchema = z.object({
  bankName: z.string().trim().min(1).max(150),
  accountNumber: z.string().trim().min(1).max(50),
  accountHolder: z.string().trim().min(1).max(200),
  isPrimary: z.boolean().default(false),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
});

const instructorCreateSchema = z.object({
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(200),
  email: z.string().email("Email tidak valid").optional().or(z.literal("")),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  teachingModePreference: teachingModePreferenceSchema.default("both"),
  isActive: z.boolean().default(true),
  expertise: z
    .array(instructorExpertiseInputSchema)
    .min(1, "Minimal satu keahlian harus diisi"),
  rates: z.array(instructorRateInputSchema).optional().default([]),
  bankAccount: instructorBankAccountInputSchema.optional(),
});

const instructorUpdateSchema = z
  .object({
  id: z.string().min(1),
    name: z.string().trim().min(2, "Nama minimal 2 karakter").max(200).optional(),
    email: z.string().email("Email tidak valid").optional().or(z.literal("")),
    phone: z.string().trim().max(30).optional().or(z.literal("")),
    teachingModePreference: teachingModePreferenceSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.email !== undefined ||
      value.phone !== undefined ||
      value.teachingModePreference !== undefined ||
      value.isActive !== undefined,
    {
      message: "Tidak ada perubahan data.",
    },
  );

export type InstructorRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  teachingModePreference: TeachingModePreference;
  isActive: boolean;
  expertiseCount: number;
  weeklySessions: number;
  monthlySessions: number;
  activeClassCount: number;
  createdAt: Date;
};

export async function listInstructors() {
  await requireAnyCapability([
    "jadwal_pelatihan:view",
    "jadwal_ujian:view",
    "honorarium:view",
    "keuangan:view",
  ]);

  const rows = await db
    .select()
    .from(instructors)
    .orderBy(asc(instructors.name));

  if (rows.length === 0) return [];

  const instructorIds = rows.map((row) => row.id);
  const todayStr = getTodayIsoInJakarta();
  const weekEndStr = addDaysToIsoDate(todayStr, 6);
  const monthEndStr = addDaysToIsoDate(todayStr, 29);

  const [expertiseRows, upcomingRows, rateRows, bankRows] = await Promise.all([
    db
      .select({
        instructorId: instructorExpertise.instructorId,
        programId: instructorExpertise.programId,
        programName: programs.name,
        materiBlock: instructorExpertise.materiBlock,
        level: instructorExpertise.level,
      })
      .from(instructorExpertise)
      .leftJoin(programs, eq(instructorExpertise.programId, programs.id))
      .where(inArray(instructorExpertise.instructorId, instructorIds)),
    db
      .select({
        instructorId: sql<string>`coalesce(${sessionAssignments.actualInstructorId}, ${sessionAssignments.plannedInstructorId})`,
        scheduledDate: classSessions.scheduledDate,
        kelasId: classSessions.kelasId,
      })
      .from(sessionAssignments)
      .innerJoin(classSessions, eq(sessionAssignments.sessionId, classSessions.id))
      .innerJoin(kelasPelatihan, eq(classSessions.kelasId, kelasPelatihan.id))
      .where(
        and(
          inArray(sql<string>`coalesce(${sessionAssignments.actualInstructorId}, ${sessionAssignments.plannedInstructorId})`, instructorIds),
          gte(classSessions.scheduledDate, todayStr),
          eq(kelasPelatihan.status, "active"),
        ),
      ),
    db
      .select({
        instructorId: instructorRates.instructorId,
        programId: instructorRates.programId,
        materiBlock: instructorRates.materiBlock,
        mode: instructorRates.mode,
        rateAmount: instructorRates.rateAmount,
      })
      .from(instructorRates)
      .where(inArray(instructorRates.instructorId, instructorIds)),
    db
      .select({
        instructorId: instructorBankAccounts.instructorId,
        total: sql<number>`count(*)::int`,
      })
      .from(instructorBankAccounts)
      .where(inArray(instructorBankAccounts.instructorId, instructorIds))
      .groupBy(instructorBankAccounts.instructorId),
  ]);

  const expertiseByInstructor = new Map<
    string,
    Array<{
      programId: string;
      programName: string | null;
      materiBlock: string;
      level: string;
    }>
  >();
  for (const row of expertiseRows) {
    const list = expertiseByInstructor.get(row.instructorId) ?? [];
    list.push({
      programId: row.programId,
      programName: row.programName ?? null,
      materiBlock: row.materiBlock,
      level: row.level,
    });
    expertiseByInstructor.set(row.instructorId, list);
  }

  const rateCountByInstructor = new Map<string, number>();
  for (const row of rateRows) {
    rateCountByInstructor.set(
      row.instructorId,
      (rateCountByInstructor.get(row.instructorId) ?? 0) + 1,
    );
  }

  const bankCountByInstructor = new Map<string, number>(
    bankRows.map((row) => [row.instructorId, row.total]),
  );

  const weeklySessionsByInstructor = new Map<string, number>();
  const monthlySessionsByInstructor = new Map<string, number>();
  const activeClassByInstructor = new Map<string, Set<string>>();
  const nextSessionByInstructor = new Map<string, string>();

  for (const row of upcomingRows) {
    const activeClasses = activeClassByInstructor.get(row.instructorId) ?? new Set<string>();
    activeClasses.add(row.kelasId);
    activeClassByInstructor.set(row.instructorId, activeClasses);

    const currentNext = nextSessionByInstructor.get(row.instructorId);
    if (!currentNext || row.scheduledDate < currentNext) {
      nextSessionByInstructor.set(row.instructorId, row.scheduledDate);
    }

    if (row.scheduledDate <= weekEndStr) {
      weeklySessionsByInstructor.set(
        row.instructorId,
        (weeklySessionsByInstructor.get(row.instructorId) ?? 0) + 1,
      );
    }

    if (row.scheduledDate <= monthEndStr) {
      monthlySessionsByInstructor.set(
        row.instructorId,
        (monthlySessionsByInstructor.get(row.instructorId) ?? 0) + 1,
      );
    }
  }

  return rows.map((row) => {
    const expertise = expertiseByInstructor.get(row.id) ?? [];
    const rateCount = rateCountByInstructor.get(row.id) ?? 0;
    const bankAccountCount = bankCountByInstructor.get(row.id) ?? 0;
    return {
      ...row,
      expertiseCount: expertise.length,
      expertiseSummary: expertise,
      primaryProgram: expertise[0]?.programName ?? null,
      rateCount,
      hasRate: rateCount > 0,
      bankAccountCount,
      hasBankAccount: bankAccountCount > 0,
      weeklySessions: weeklySessionsByInstructor.get(row.id) ?? 0,
      monthlySessions: monthlySessionsByInstructor.get(row.id) ?? 0,
      activeClassCount: activeClassByInstructor.get(row.id)?.size ?? 0,
      nextSessionDate: nextSessionByInstructor.get(row.id) ?? null,
    };
  });
}

export async function createInstructor(data: z.infer<typeof instructorCreateSchema>) {
  const parsed = instructorCreateSchema.parse(data);
  await requirePermission("jadwalPelatihan", "manage");

  const id = nanoid();
  const uniqueExpertise = new Map<string, z.infer<typeof instructorExpertiseInputSchema>>();

  for (const item of parsed.expertise) {
    const materiBlock = item.materiBlock.trim();
    const dedupeKey = `${item.programId}::${materiBlock.toLowerCase()}`;
    if (!uniqueExpertise.has(dedupeKey)) {
      uniqueExpertise.set(dedupeKey, {
        programId: item.programId,
        materiBlock,
        level: item.level,
      });
    }
  }

  const uniqueRates = new Map<string, z.infer<typeof instructorRateInputSchema>>();
  for (const item of parsed.rates ?? []) {
    const materiBlock = item.materiBlock.trim();
    const dedupeKey = `${item.programId}::${materiBlock.toLowerCase()}::${item.mode}`;
    if (!uniqueRates.has(dedupeKey)) {
      uniqueRates.set(dedupeKey, {
        programId: item.programId,
        materiBlock,
        mode: item.mode,
        rateAmount: item.rateAmount,
      });
    }
  }

  await db.transaction(async (tx) => {
    await tx.insert(instructors).values({
      id,
      name: parsed.name,
      email: parsed.email || null,
      phone: parsed.phone || null,
      teachingModePreference: parsed.teachingModePreference,
      isActive: parsed.isActive,
    });

    if (uniqueExpertise.size > 0) {
      await tx.insert(instructorExpertise).values(
        Array.from(uniqueExpertise.values()).map((item) => ({
          id: nanoid(),
          instructorId: id,
          programId: item.programId,
          materiBlock: item.materiBlock,
          level: item.level,
        })),
      );
    }

    if (uniqueRates.size > 0) {
      await tx.insert(instructorRates).values(
        Array.from(uniqueRates.values()).map((item) => ({
          id: nanoid(),
          instructorId: id,
          programId: item.programId,
          materiBlock: item.materiBlock,
          mode: item.mode,
          rateAmount: item.rateAmount.toFixed(2),
        })),
      );
    }

    if (parsed.bankAccount) {
      await tx.insert(instructorBankAccounts).values({
        id: nanoid(),
        instructorId: id,
        bankName: parsed.bankAccount.bankName,
        accountNumber: parsed.bankAccount.accountNumber,
        accountHolder: parsed.bankAccount.accountHolder,
        isPrimary: parsed.bankAccount.isPrimary,
        notes: parsed.bankAccount.notes || null,
      });
    }
  });

  revalidatePath("/jadwal-otomatis/instruktur");
  revalidatePath(`/jadwal-otomatis/instruktur/${id}`);
  return { ok: true as const, id };
}

export async function updateInstructor(data: z.infer<typeof instructorUpdateSchema>) {
  const parsed = instructorUpdateSchema.parse(data);
  await requirePermission("jadwalPelatihan", "manage");

  const updatePayload: {
    name?: string;
    email?: string | null;
    phone?: string | null;
    teachingModePreference?: TeachingModePreference;
    isActive?: boolean;
    updatedAt: Date;
  } = {
    updatedAt: new Date(),
  };

  if (parsed.name !== undefined) updatePayload.name = parsed.name;
  if (parsed.email !== undefined) updatePayload.email = parsed.email || null;
  if (parsed.phone !== undefined) updatePayload.phone = parsed.phone || null;
  if (parsed.teachingModePreference !== undefined) {
    updatePayload.teachingModePreference = parsed.teachingModePreference;
  }
  if (parsed.isActive !== undefined) updatePayload.isActive = parsed.isActive;

  await db
    .update(instructors)
    .set(updatePayload)
    .where(eq(instructors.id, parsed.id));

  revalidatePath("/jadwal-otomatis/instruktur");
  return { ok: true as const };
}

export async function deleteInstructor(id: string) {
  await requirePermission("jadwalPelatihan", "configure");

  const existing = await db
    .select({
      id: instructors.id,
      name: instructors.name,
      isActive: instructors.isActive,
    })
    .from(instructors)
    .where(eq(instructors.id, id))
    .limit(1)
    .then((rows) => rows[0] ?? null);

  if (!existing) {
    return { ok: false as const, error: "Instruktur tidak ditemukan." };
  }

  const referenceCountRow = await db
    .select({
      total: sql<number>`count(*)::int`,
    })
    .from(sessionAssignments)
    .where(
      or(
        eq(sessionAssignments.plannedInstructorId, id),
        eq(sessionAssignments.actualInstructorId, id),
      ),
    )
    .limit(1)
    .then((rows) => rows[0] ?? null);

  const referenceCount = Number(referenceCountRow?.total ?? 0);

  if (referenceCount > 0) {
    if (existing.isActive) {
      await db
        .update(instructors)
        .set({
          isActive: false,
          updatedAt: new Date(),
        })
        .where(eq(instructors.id, id));
    }

    revalidatePath("/jadwal-otomatis/instruktur");
    revalidatePath(`/jadwal-otomatis/instruktur/${id}`);
    return {
      ok: true as const,
      mode: "deactivated" as const,
      referenceCount,
    };
  }

  await db.delete(instructors).where(eq(instructors.id, id));

  revalidatePath("/jadwal-otomatis/instruktur");
  revalidatePath(`/jadwal-otomatis/instruktur/${id}`);
  return { ok: true as const, mode: "deleted" as const, referenceCount: 0 };
}

