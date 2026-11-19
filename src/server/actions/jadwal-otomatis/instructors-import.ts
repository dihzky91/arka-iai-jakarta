"use server";

import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/server/db";
import {
  curriculumTemplate,
  instructorExpertise,
  instructors,
  programs,
} from "@/server/db/schema";
import { requirePermission } from "@/server/actions/auth";

const importRowSchema = z.object({
  rowNumber: z.number().int().min(1),
  nama: z.string().trim().max(200),
  email: z.string().trim().max(150),
  telepon: z.string().trim().max(30),
  program: z.string().trim().max(200),
  blokMateri: z.string().trim().max(200),
  level: z.string().trim().max(20),
});

const importRowsSchema = z.array(importRowSchema).min(1).max(2000);

export type InstructorImportRow = z.infer<typeof importRowSchema>;

export type InstructorImportPreviewStatus = "valid" | "duplicate" | "error";

export type InstructorImportPreviewRow = InstructorImportRow & {
  status: InstructorImportPreviewStatus;
  issues: string[];
  programId: string | null;
  normalizedLevel: "basic" | "middle" | "senior";
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function instructorKey(row: InstructorImportRow) {
  return row.email.trim()
    ? `email:${row.email.trim().toLowerCase()}`
    : `name:${row.nama.trim().toLowerCase()}`;
}

async function buildPreview(
  rows: InstructorImportRow[],
): Promise<InstructorImportPreviewRow[]> {
  const [programRows, blockRows, existingInstructors] = await Promise.all([
    db.select({ id: programs.id, name: programs.name }).from(programs),
    db
      .select({
        programId: curriculumTemplate.programId,
        materiBlock: curriculumTemplate.materiBlock,
      })
      .from(curriculumTemplate)
      .groupBy(curriculumTemplate.programId, curriculumTemplate.materiBlock),
    db
      .select({ name: instructors.name, email: instructors.email })
      .from(instructors),
  ]);

  const programByName = new Map(
    programRows.map((row) => [row.name.trim().toLowerCase(), row]),
  );
  const blockSet = new Set(
    blockRows.map(
      (row) => `${row.programId}::${row.materiBlock.trim().toLowerCase()}`,
    ),
  );
  const existingEmails = new Set(
    existingInstructors
      .map((row) => row.email?.trim().toLowerCase() ?? "")
      .filter(Boolean),
  );
  const existingNames = new Set(
    existingInstructors.map((row) => row.name.trim().toLowerCase()),
  );

  const seenExpertise = new Set<string>();
  const seenInstructorKeys = new Set<string>();

  return rows.map((row) => {
    const issues: string[] = [];
    let status: InstructorImportPreviewStatus = "valid";

    if (!row.nama) {
      issues.push("Nama wajib diisi.");
      status = "error";
    }

    if (row.email && !emailPattern.test(row.email)) {
      issues.push("Format email tidak valid.");
      status = "error";
    }

    const program = programByName.get(row.program.trim().toLowerCase());
    if (!row.program) {
      issues.push("Program wajib diisi.");
      status = "error";
    } else if (!program) {
      issues.push(`Program "${row.program}" tidak ditemukan.`);
      status = "error";
    }

    if (!row.blokMateri) {
      issues.push("Blok materi wajib diisi.");
      status = "error";
    } else if (program && !blockSet.has(`${program.id}::${row.blokMateri.trim().toLowerCase()}`)) {
      issues.push(
        `Blok materi "${row.blokMateri}" tidak ditemukan pada program ${program.name}.`,
      );
      status = "error";
    }

    const level = (row.level || "middle").trim().toLowerCase();
    if (!["basic", "middle", "senior"].includes(level)) {
      issues.push("Level harus basic, middle, atau senior.");
      status = "error";
    }

    const key = instructorKey(row);
    const isExisting =
      (row.email && existingEmails.has(row.email.trim().toLowerCase())) ||
      (!row.email && existingNames.has(row.nama.trim().toLowerCase()));

    if (status === "valid" && isExisting) {
      status = "duplicate";
      issues.push("Instruktur sudah ada dan akan dilewati.");
    }

    if (status === "valid") {
      if (seenInstructorKeys.has(key)) {
        const expertiseKey = `${key}::${program?.id ?? ""}::${row.blokMateri.trim().toLowerCase()}`;
        if (seenExpertise.has(expertiseKey)) {
          status = "duplicate";
          issues.push("Keahlian duplikat dalam file.");
        } else {
          seenExpertise.add(expertiseKey);
        }
      } else {
        seenInstructorKeys.add(key);
        seenExpertise.add(
          `${key}::${program?.id ?? ""}::${row.blokMateri.trim().toLowerCase()}`,
        );
      }
    }

    return {
      ...row,
      status,
      issues,
      programId: program?.id ?? null,
      normalizedLevel: (["basic", "middle", "senior"].includes(level)
        ? level
        : "middle") as "basic" | "middle" | "senior",
    };
  });
}

export async function previewInstructorImport(
  rawRows: InstructorImportRow[],
): Promise<InstructorImportPreviewRow[]> {
  await requirePermission("jadwalPelatihan", "manage");
  const rows = importRowsSchema.parse(rawRows);
  return buildPreview(rows);
}

export async function importInstructorRows(rawRows: InstructorImportRow[]) {
  await requirePermission("jadwalPelatihan", "manage");
  const rows = importRowsSchema.parse(rawRows);
  const preview = await buildPreview(rows);
  const validRows = preview.filter((row) => row.status === "valid");

  const grouped = new Map<string, InstructorImportPreviewRow[]>();
  for (const row of validRows) {
    const key = instructorKey(row);
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }

  let inserted = 0;
  let skipped = preview.length - validRows.length;
  const errors: string[] = [];

  for (const group of grouped.values()) {
    const first = group[0]!;
    if (!first.programId) {
      skipped += group.length;
      continue;
    }

    const id = nanoid();
    const expertiseKeys = new Set<string>();
    const expertiseValues = group
      .filter((row) => {
        if (!row.programId) return false;
        const key = `${row.programId}::${row.blokMateri.trim().toLowerCase()}`;
        if (expertiseKeys.has(key)) return false;
        expertiseKeys.add(key);
        return true;
      })
      .map((row) => ({
        id: nanoid(),
        instructorId: id,
        programId: row.programId!,
        materiBlock: row.blokMateri.trim(),
        level: row.normalizedLevel,
      }));

    try {
      await db.transaction(async (tx) => {
        await tx.insert(instructors).values({
          id,
          name: first.nama.trim(),
          email: first.email.trim() || null,
          phone: first.telepon.trim() || null,
          isActive: true,
        });
        if (expertiseValues.length > 0) {
          await tx.insert(instructorExpertise).values(expertiseValues);
        }
      });
      inserted += 1;
    } catch (error) {
      skipped += 1;
      errors.push(
        `Gagal import ${first.nama}: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
      );
    }
  }

  return {
    ok: true as const,
    data: { inserted, skipped, errors },
  };
}
