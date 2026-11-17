"use server";

import { and, asc, count, desc, eq, ilike, inArray, isNotNull, max, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { writeAuditLog } from "@/server/lib/audit";
import {
  auditLog,
  certificateBatches,
  certificateClassTypes,
  certificateItems,
  certificatePrograms,
  certificateSerialConfig,
  classTypes,
  kelasPelatihan,
  programs,
  users,
} from "@/server/db/schema";
import { requirePermission, requireSession } from "../../auth";

// â”€â”€â”€ Schemas â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const batchFilterSchema = z.object({
  programId: z.string().optional(),
  classTypeId: z.string().optional(),
  angkatan: z.coerce.number().int().optional(),
  status: z.enum(["active", "revised", "cancelled"]).optional(),
  search: z.string().trim().optional(),
});

const generateSchema = z.object({
  sourceMode: z.enum(["existing", "manual"]).default("existing"),
  useCustomAngkatanFormat: z.boolean().default(false),
  kelasId: z.string().optional(),
  overrideAngkatan: z.number().int().min(1).max(999).optional(),
  overrideCertificateClassCode: z.enum(["01", "02", "03"]).optional(),
  manualNamaKelas: z.string().trim().min(2).max(200).optional(),
  manualProgramId: z.string().optional(),
  manualClassTypeId: z.string().optional(),
  manualMode: z.enum(["offline", "online"]).optional(),
  manualStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  manualAngkatan: z.number().int().min(1).max(999).optional(),
  manualCertificateClassCode: z.enum(["01", "02", "03"]).optional(),
  quantity: z.number().int().min(1, "Jumlah minimal 1.").max(1000, "Jumlah maksimal 1000."),
  notes: z.string().trim().max(1000).optional(),
});

const idSchema = z.string().min(1, "ID tidak valid.");

const updateQuantitySchema = z.object({
  batchId: z.string().min(1),
  newQuantity: z.number().int().min(1, "Jumlah minimal 1."),
});

// â”€â”€â”€ Types â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type BatchRow = {
  id: string;
  kelasId: string | null;
  kelasName: string | null;
  kelasMode: string | null;
  programId: string;
  programName: string;
  classTypeId: string;
  classTypeName: string;
  classTypeCode: string;
  angkatan: number;
  quantityRequested: number;
  firstCertificateNumber: string;
  lastCertificateNumber: string;
  status: "active" | "revised" | "cancelled";
  notes: string | null;
  createdByName: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type BatchDetailRow = BatchRow & {
  items: BatchItemRow[];
};

export type BatchItemRow = {
  id: string;
  fullNumber: string;
  serialNumber: number;
  status: "active" | "cancelled";
  createdAt: Date;
};

export type YearlyStats = {
  year: number;
  totalActive: number;
  totalCancelled: number;
  firstSerial: number | null;
  lastSerial: number | null;
};

export type YearlyProgramStats = {
  programName: string;
  classTypeName: string;
  classTypeCode: string;
  activeCount: number;
  cancelledCount: number;
};

export type CsvExportRow = {
  "No.": number;
  "Nomor Sertifikat": string;
  "Serial Number": number;
  Status: string;
};

export type CertificateBatchClassOption = {
  id: string;
  namaKelas: string;
  programId: string;
  programName: string;
  programCode: string;
  classTypeId: string;
  classTypeName: string;
  mode: string;
  angkatan: number | null;
  certificateClassCode: string | null;
  source: string;
  startDate: string;
  status: string;
  hasActiveBatch?: boolean;
};

// â”€â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

type DbExecutor = Pick<typeof db, "select" | "insert" | "update" | "delete">;

async function getLastSerial(executor: DbExecutor = db, lockRow = false): Promise<number> {
  const baseQuery = executor
    .select({ value: certificateSerialConfig.value })
    .from(certificateSerialConfig)
    .where(eq(certificateSerialConfig.key, "last_serial_number"))
    .limit(1);

  const [config] = lockRow ? await baseQuery.for("update") : await baseQuery;
  return config ? parseInt(config.value, 10) : 0;
}

async function setLastSerial(value: number, executor: DbExecutor = db): Promise<void> {
  await executor
    .insert(certificateSerialConfig)
    .values({ key: "last_serial_number", value: String(value) })
    .onConflictDoUpdate({
      target: certificateSerialConfig.key,
      set: { value: String(value), updatedAt: new Date() },
    });
}

function formatAngkatanPrefix(angkatan: number, useCustomAngkatanFormat: boolean) {
  return useCustomAngkatanFormat
    ? String(angkatan)
    : String(angkatan).padStart(3, "0");
}

function extractNumberPrefix(firstCertificateNumber: string, fallbackPrefix: string) {
  const [prefix] = firstCertificateNumber.split(".");
  return prefix || fallbackPrefix;
}

function certificateClassLabel(code: string) {
  if (code === "01") return "Kelas Pagi";
  if (code === "02") return "Kelas Siang";
  if (code === "03") return "Kelas Sore / Ekstra";
  return `Kelas ${code}`;
}

async function getOrCreateCertificateProgram(input: { name: string; code: string | null }) {
  const [existing] = await db
    .select()
    .from(certificatePrograms)
    .where(eq(certificatePrograms.name, input.name))
    .limit(1);

  if (existing) return existing;

  const [created] = await db
    .insert(certificatePrograms)
    .values({
      name: input.name,
      code: input.code,
      updatedAt: new Date(),
    })
    .onConflictDoNothing()
    .returning();

  if (created) return created;

  const [row] = await db
    .select()
    .from(certificatePrograms)
    .where(eq(certificatePrograms.name, input.name))
    .limit(1);

  if (!row) throw new Error("Gagal menyiapkan program sertifikat.");
  return row;
}

async function getOrCreateCertificateClassType(code: string) {
  const [existing] = await db
    .select()
    .from(certificateClassTypes)
    .where(eq(certificateClassTypes.code, code))
    .limit(1);

  if (existing) return existing;

  const [created] = await db
    .insert(certificateClassTypes)
    .values({
      name: certificateClassLabel(code),
      code,
      updatedAt: new Date(),
    })
    .onConflictDoNothing()
    .returning();

  if (created) return created;

  const [row] = await db
    .select()
    .from(certificateClassTypes)
    .where(eq(certificateClassTypes.code, code))
    .limit(1);

  if (!row) throw new Error("Gagal menyiapkan jenis kelas sertifikat.");
  return row;
}

// â”€â”€â”€ Actions: List & Get â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function listCertificateBatchClasses(): Promise<CertificateBatchClassOption[]> {
  await requireSession();

  const [rows, activeBatchRows] = await Promise.all([
    db
      .select({
        id: kelasPelatihan.id,
        namaKelas: kelasPelatihan.namaKelas,
        programId: kelasPelatihan.programId,
        programName: programs.name,
        programCode: programs.code,
        classTypeId: kelasPelatihan.classTypeId,
        classTypeName: classTypes.name,
        mode: kelasPelatihan.mode,
        angkatan: kelasPelatihan.angkatan,
        certificateClassCode: kelasPelatihan.certificateClassCode,
        source: kelasPelatihan.source,
        startDate: kelasPelatihan.startDate,
        status: kelasPelatihan.status,
      })
      .from(kelasPelatihan)
      .innerJoin(programs, eq(kelasPelatihan.programId, programs.id))
      .innerJoin(classTypes, eq(kelasPelatihan.classTypeId, classTypes.id))
      .where(sql`${kelasPelatihan.status} <> 'cancelled'`)
      .orderBy(desc(kelasPelatihan.createdAt)),
    db
      .select({ kelasId: certificateBatches.kelasId })
      .from(certificateBatches)
      .where(
        and(
          isNotNull(certificateBatches.kelasId),
          sql`${certificateBatches.status} <> 'cancelled'`,
        ),
      ),
  ]);

  const activeKelasIds = new Set(
    activeBatchRows.map((row) => row.kelasId).filter((id): id is string => Boolean(id)),
  );

  return rows.map((row) => ({
    ...(row as CertificateBatchClassOption),
    hasActiveBatch: activeKelasIds.has(row.id),
  }));
}

export async function listBatches(filters?: z.infer<typeof batchFilterSchema>): Promise<BatchRow[]> {
  await requireSession();
  const queryText = filters?.search?.trim();
  const searchPattern = queryText ? `%${queryText}%` : null;

  const rows = await db
    .select({
      id: certificateBatches.id,
      kelasId: certificateBatches.kelasId,
      kelasName: kelasPelatihan.namaKelas,
      kelasMode: kelasPelatihan.mode,
      programId: certificateBatches.programId,
      programName: certificatePrograms.name,
      classTypeId: certificateBatches.classTypeId,
      classTypeName: certificateClassTypes.name,
      classTypeCode: certificateClassTypes.code,
      angkatan: certificateBatches.angkatan,
      quantityRequested: certificateBatches.quantityRequested,
      firstCertificateNumber: certificateBatches.firstCertificateNumber,
      lastCertificateNumber: certificateBatches.lastCertificateNumber,
      status: certificateBatches.status,
      notes: certificateBatches.notes,
      createdByName: users.namaLengkap,
      createdAt: certificateBatches.createdAt,
      updatedAt: certificateBatches.updatedAt,
    })
    .from(certificateBatches)
    .innerJoin(certificatePrograms, eq(certificateBatches.programId, certificatePrograms.id))
    .innerJoin(certificateClassTypes, eq(certificateBatches.classTypeId, certificateClassTypes.id))
    .leftJoin(kelasPelatihan, eq(certificateBatches.kelasId, kelasPelatihan.id))
    .leftJoin(users, eq(certificateBatches.createdBy, users.id))
    .where(
      and(
        filters?.programId ? eq(certificateBatches.programId, filters.programId) : undefined,
        filters?.classTypeId ? eq(certificateBatches.classTypeId, filters.classTypeId) : undefined,
        filters?.angkatan ? eq(certificateBatches.angkatan, filters.angkatan) : undefined,
        filters?.status ? eq(certificateBatches.status, filters.status) : undefined,
        searchPattern
          ? or(
              ilike(certificateBatches.firstCertificateNumber, searchPattern),
              ilike(certificateBatches.lastCertificateNumber, searchPattern),
              ilike(kelasPelatihan.namaKelas, searchPattern),
              ilike(certificatePrograms.name, searchPattern),
              sql`exists (
                select 1 from ${certificateItems} ci
                where ci.batch_id = ${certificateBatches.id}
                  and (ci.full_number ilike ${searchPattern} or ci.serial_number::text = ${queryText})
              )`,
            )
          : undefined,
      ),
    )
    .orderBy(
      desc(
        sql`coalesce(nullif(split_part(${certificateBatches.firstCertificateNumber}, '.', 2), '')::int, 0)`,
      ),
      desc(certificateBatches.createdAt),
    );

  return rows as BatchRow[];
}

export async function getBatch(id: string): Promise<BatchDetailRow | null> {
  await requireSession();
  const parsedId = idSchema.parse(id);

  const rows = await db
    .select({
      id: certificateBatches.id,
      kelasId: certificateBatches.kelasId,
      kelasName: kelasPelatihan.namaKelas,
      kelasMode: kelasPelatihan.mode,
      programId: certificateBatches.programId,
      programName: certificatePrograms.name,
      classTypeId: certificateBatches.classTypeId,
      classTypeName: certificateClassTypes.name,
      classTypeCode: certificateClassTypes.code,
      angkatan: certificateBatches.angkatan,
      quantityRequested: certificateBatches.quantityRequested,
      firstCertificateNumber: certificateBatches.firstCertificateNumber,
      lastCertificateNumber: certificateBatches.lastCertificateNumber,
      status: certificateBatches.status,
      notes: certificateBatches.notes,
      createdByName: users.namaLengkap,
      createdAt: certificateBatches.createdAt,
      updatedAt: certificateBatches.updatedAt,
    })
    .from(certificateBatches)
    .innerJoin(certificatePrograms, eq(certificateBatches.programId, certificatePrograms.id))
    .innerJoin(certificateClassTypes, eq(certificateBatches.classTypeId, certificateClassTypes.id))
    .leftJoin(kelasPelatihan, eq(certificateBatches.kelasId, kelasPelatihan.id))
    .leftJoin(users, eq(certificateBatches.createdBy, users.id))
    .where(eq(certificateBatches.id, parsedId))
    .limit(1);

  const batch = rows[0];
  if (!batch) return null;

  const items = await db
    .select({
      id: certificateItems.id,
      fullNumber: certificateItems.fullNumber,
      serialNumber: certificateItems.serialNumber,
      status: certificateItems.status,
      createdAt: certificateItems.createdAt,
    })
    .from(certificateItems)
    .where(eq(certificateItems.batchId, parsedId))
    .orderBy(asc(certificateItems.serialNumber));

  return { ...(batch as BatchRow), items: items as BatchItemRow[] };
}

// â”€â”€â”€ Actions: Generate â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function generateBatch(data: unknown) {
  const result = generateSchema.safeParse(data);
  if (!result.success) {
    return { ok: false as const, error: result.error.issues[0]?.message ?? "Data tidak valid." };
  }
  const parsed = result.data;
  const { quantity, notes, useCustomAngkatanFormat } = parsed;
  const session = await requirePermission("sertifikat", "manage");

  try {
    let kelas:
      | {
        id: string;
        namaKelas: string;
        angkatan: number | null;
        certificateClassCode: string | null;
        programName: string;
        programCode: string;
      }
      | undefined;

    if (parsed.sourceMode === "manual") {
      if (
        !parsed.manualNamaKelas ||
        !parsed.manualProgramId ||
        !parsed.manualClassTypeId ||
        !parsed.manualMode ||
        !parsed.manualStartDate ||
        !parsed.manualAngkatan ||
        !parsed.manualCertificateClassCode
      ) {
        return { ok: false as const, error: "Data kelas manual belum lengkap." };
      }

      const [programRow] = await db
        .select({ id: programs.id, name: programs.name, code: programs.code })
        .from(programs)
        .where(eq(programs.id, parsed.manualProgramId))
        .limit(1);

      if (!programRow) {
        return { ok: false as const, error: "Program tidak ditemukan." };
      }

      const [createdClass] = await db
        .insert(kelasPelatihan)
        .values({
          namaKelas: parsed.manualNamaKelas,
          programId: parsed.manualProgramId,
          classTypeId: parsed.manualClassTypeId,
          mode: parsed.manualMode,
          angkatan: parsed.manualAngkatan,
          certificateClassCode: parsed.manualCertificateClassCode,
          source: "manual",
          certificateNotes: notes || null,
          startDate: parsed.manualStartDate,
          lokasi: null,
          status: "active",
          updatedAt: new Date(),
        })
        .returning({
          id: kelasPelatihan.id,
          namaKelas: kelasPelatihan.namaKelas,
          angkatan: kelasPelatihan.angkatan,
          certificateClassCode: kelasPelatihan.certificateClassCode,
        });

      if (!createdClass) {
        return { ok: false as const, error: "Gagal membuat kelas manual." };
      }

      kelas = {
        ...createdClass,
        programName: programRow.name,
        programCode: programRow.code,
      };
    } else {
      if (!parsed.kelasId) {
        return { ok: false as const, error: "Kelas wajib dipilih." };
      }

      const [existingClass] = await db
        .select({
          id: kelasPelatihan.id,
          namaKelas: kelasPelatihan.namaKelas,
          angkatan: kelasPelatihan.angkatan,
          certificateClassCode: kelasPelatihan.certificateClassCode,
          programName: programs.name,
          programCode: programs.code,
        })
        .from(kelasPelatihan)
        .innerJoin(programs, eq(kelasPelatihan.programId, programs.id))
        .where(eq(kelasPelatihan.id, parsed.kelasId))
        .limit(1);

      if (!existingClass) {
        return { ok: false as const, error: "Kelas tidak ditemukan." };
      }

      const nextAngkatan = existingClass.angkatan ?? parsed.overrideAngkatan;
      const nextClassCode =
        existingClass.certificateClassCode ?? parsed.overrideCertificateClassCode;

      if (!nextAngkatan || !nextClassCode) {
        return {
          ok: false as const,
          error:
            "Kelas belum punya angkatan atau kode kelas sertifikat. Isi override untuk melanjutkan.",
        };
      }

      if (
        nextAngkatan !== existingClass.angkatan ||
        nextClassCode !== existingClass.certificateClassCode
      ) {
        await db
          .update(kelasPelatihan)
          .set({
            angkatan: nextAngkatan,
            certificateClassCode: nextClassCode,
            certificateNotes: notes || null,
            updatedAt: new Date(),
          })
          .where(eq(kelasPelatihan.id, existingClass.id));
      }

      kelas = {
        ...existingClass,
        angkatan: nextAngkatan,
        certificateClassCode: nextClassCode,
      };
    }

    const program = await getOrCreateCertificateProgram({
      name: kelas.programName,
      code: kelas.programCode,
    });
    if (!kelas.angkatan || !kelas.certificateClassCode) {
      return {
        ok: false as const,
        error: "Kelas belum punya angkatan atau kode kelas sertifikat.",
      };
    }

    const angkatan = kelas.angkatan;
    const classTypeCode = kelas.certificateClassCode;
    const classType = await getOrCreateCertificateClassType(classTypeCode);

    const { batch, generatedItems, firstNumber, lastNumber, startSerial, endSerial } =
      await db.transaction(async (tx) => {
        // 1. Baca & lock serial terakhir agar aman dari race condition
        const lastSerial = await getLastSerial(tx, true);
        const startSerial = lastSerial + 1;
        const endSerial = startSerial + quantity - 1;

        // 2. Format nomor: default 3-digit, bisa override per batch untuk case khusus
        const numberPrefix = `${formatAngkatanPrefix(angkatan, useCustomAngkatanFormat)}${classTypeCode}`;
        const firstNumber = `${numberPrefix}.${startSerial}`;
        const lastNumber = `${numberPrefix}.${endSerial}`;

        // 3. Insert batch
        const [batch] = await tx
          .insert(certificateBatches)
          .values({
            programId: program.id,
            classTypeId: classType.id,
            kelasId: kelas.id,
            angkatan,
            quantityRequested: quantity,
            firstCertificateNumber: firstNumber,
            lastCertificateNumber: lastNumber,
            notes: notes || null,
            status: "active",
            createdBy: session.user.id,
            updatedAt: new Date(),
          })
          .returning();

        if (!batch) throw new Error("Gagal membuat batch.");

        // 4. Insert items individual
        const itemValues = [];
        for (let i = startSerial; i <= endSerial; i++) {
          itemValues.push({
            batchId: batch.id,
            fullNumber: `${numberPrefix}.${i}`,
            angkatan,
            classTypeCode,
            serialNumber: i,
            status: "active" as const,
          });
        }

        const CHUNK_SIZE = 500;
        const generatedItems = [];
        for (let i = 0; i < itemValues.length; i += CHUNK_SIZE) {
          const chunk = itemValues.slice(i, i + CHUNK_SIZE);
          const inserted = await tx.insert(certificateItems).values(chunk).returning();
          generatedItems.push(...inserted);
        }

        // 5. Update serial config
        await setLastSerial(endSerial, tx);

        return { batch, generatedItems, firstNumber, lastNumber, startSerial, endSerial };
      });

    // 6. Audit log
    await writeAuditLog({
      userId: session.user.id,
      aksi: "GENERATE_CERT_BATCH",
      entitasType: "cert_batch",
      entitasId: batch.id,
      detail: {
        kelasId: kelas.id,
        kelasName: kelas.namaKelas,
        programId: program.id,
        classTypeId: classType.id,
        angkatan,
        quantity,
        firstNumber,
        lastNumber,
        useCustomAngkatanFormat,
        startSerial,
        endSerial,
      },
    });

    revalidatePath("/sertifikat/nomor");
    return {
      ok: true as const,
      data: {
        batch,
        items: generatedItems,
        firstNumber,
        lastNumber,
      },
    };
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal generate batch sertifikat.",
    };
  }
}

// â”€â”€â”€ Actions: Update Jumlah Batch â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function updateBatchQuantity(rawData: unknown) {
  const result = updateQuantitySchema.safeParse(rawData);
  if (!result.success) {
    return { ok: false as const, error: result.error.issues[0]?.message ?? "Data tidak valid." };
  }
  const { batchId, newQuantity } = result.data;
  const session = await requirePermission("sertifikat", "manage");

  const [batchMeta] = await db
    .select({
      id: certificateBatches.id,
      firstCertificateNumber: certificateBatches.firstCertificateNumber,
      angkatan: certificateBatches.angkatan,
      classTypeCode: certificateClassTypes.code,
    })
    .from(certificateBatches)
    .innerJoin(certificateClassTypes, eq(certificateBatches.classTypeId, certificateClassTypes.id))
    .where(eq(certificateBatches.id, batchId))
    .limit(1);

  if (!batchMeta) {
    return { ok: false as const, error: "Batch tidak ditemukan." };
  }

  // Ambil semua items batch ini
  const batchItems = await db
    .select()
    .from(certificateItems)
    .where(eq(certificateItems.batchId, batchId))
    .orderBy(asc(certificateItems.serialNumber));

  const currentQty = batchItems.length;
  if (newQuantity === currentQty) return { ok: true as const };

  if (newQuantity < currentQty) {
    // === PENGURANGAN â€” hanya boleh untuk batch terakhir (serial tertinggi) ===
    const batchMaxSerial = Math.max(...batchItems.map((item) => item.serialNumber));

    const [globalMaxRow] = await db
      .select({ maxSerial: max(certificateItems.serialNumber) })
      .from(certificateItems);

    const globalMaxSerial = globalMaxRow?.maxSerial ?? 0;

    if (batchMaxSerial !== globalMaxSerial) {
      return {
        ok: false as const,
        error:
          "Batch ini bukan batch dengan nomor serial tertinggi. Pengurangan jumlah hanya diizinkan untuk batch terakhir agar tidak ada celah nomor.",
      };
    }

    // Hapus items dari ekor
    const toDelete = batchItems.slice(newQuantity);
    const deleteIds = toDelete.map((item) => item.id);

    // Hapus satu per satu untuk menghindari batas IN clause
    for (const deleteId of deleteIds) {
      await db.delete(certificateItems).where(eq(certificateItems.id, deleteId));
    }

    const remaining = batchItems.slice(0, newQuantity);
    const firstItem = remaining[0];
    const lastItem = remaining[remaining.length - 1];

    if (!firstItem || !lastItem) {
      return { ok: false as const, error: "Gagal menghitung sisa items." };
    }

    // Update batch record
    await db
      .update(certificateBatches)
      .set({
        quantityRequested: newQuantity,
        firstCertificateNumber: firstItem.fullNumber,
        lastCertificateNumber: lastItem.fullNumber,
        status: "revised",
        updatedAt: new Date(),
      })
      .where(eq(certificateBatches.id, batchId));

    // Recompute serial config dari data aktual
    const [newMaxRow] = await db
      .select({ maxSerial: max(certificateItems.serialNumber) })
      .from(certificateItems);

    await setLastSerial(newMaxRow?.maxSerial ?? 0);

    await writeAuditLog({
      userId: session.user.id,
      aksi: "DECREASE_CERT_BATCH_QTY",
      entitasType: "cert_batch",
      entitasId: batchId,
      detail: { previousQty: currentQty, newQty: newQuantity, deletedCount: toDelete.length },
    });

  } else {
    // === PENAMBAHAN â€” generate nomor baru melanjutkan serial global ===
    const addCount = newQuantity - currentQty;
    const lastSerial = await getLastSerial();
    const startSerial = lastSerial + 1;
    const endSerial = startSerial + addCount - 1;

    const fallbackPrefix = `${String(batchMeta.angkatan).padStart(3, "0")}${batchMeta.classTypeCode}`;
    const numberPrefix = extractNumberPrefix(
      batchMeta.firstCertificateNumber,
      fallbackPrefix,
    );
    const newItems = [];
    for (let i = startSerial; i <= endSerial; i++) {
      newItems.push({
        batchId,
        fullNumber: `${numberPrefix}.${i}`,
        angkatan: batchMeta.angkatan,
        classTypeCode: batchMeta.classTypeCode,
        serialNumber: i,
        status: "active" as const,
      });
    }

    const CHUNK_SIZE = 500;
    for (let i = 0; i < newItems.length; i += CHUNK_SIZE) {
      await db.insert(certificateItems).values(newItems.slice(i, i + CHUNK_SIZE));
    }

    await setLastSerial(endSerial);

    // Ambil lastNumber terbaru untuk update batch
    const lastNumber = `${numberPrefix}.${endSerial}`;
    await db
      .update(certificateBatches)
      .set({
        quantityRequested: newQuantity,
        lastCertificateNumber: lastNumber,
        status: "revised",
        updatedAt: new Date(),
      })
      .where(eq(certificateBatches.id, batchId));

    await writeAuditLog({
      userId: session.user.id,
      aksi: "INCREASE_CERT_BATCH_QTY",
      entitasType: "cert_batch",
      entitasId: batchId,
      detail: { previousQty: currentQty, newQty: newQuantity, addedCount: addCount, endSerial },
    });
  }

  revalidatePath("/sertifikat/nomor");
  revalidatePath(`/sertifikat/nomor/${batchId}`);
  return { ok: true as const };
}

// â”€â”€â”€ Actions: Cancel Batch â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function cancelBatch(id: string) {
  const parsedId = idSchema.parse(id);
  const session = await requirePermission("sertifikat", "configure");

  const [existing] = await db
    .select({ id: certificateBatches.id, status: certificateBatches.status, firstCertificateNumber: certificateBatches.firstCertificateNumber })
    .from(certificateBatches)
    .where(eq(certificateBatches.id, parsedId))
    .limit(1);

  if (!existing) return { ok: false as const, error: "Batch tidak ditemukan." };
  if (existing.status === "cancelled") return { ok: false as const, error: "Batch sudah dibatalkan." };

  await db
    .update(certificateBatches)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(eq(certificateBatches.id, parsedId));

  // Update semua items jadi cancelled
  await db
    .update(certificateItems)
    .set({ status: "cancelled" })
    .where(eq(certificateItems.batchId, parsedId));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "CANCEL_CERT_BATCH",
    entitasType: "cert_batch",
    entitasId: parsedId,
    detail: { firstCertificateNumber: existing.firstCertificateNumber },
  });

  revalidatePath("/sertifikat/nomor");
  revalidatePath(`/sertifikat/nomor/${parsedId}`);
  return { ok: true as const };
}

// â”€â”€â”€ Actions: Export CSV â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function exportBatchToCsv(id: string): Promise<
  { ok: true; data: CsvExportRow[]; filename: string } | { ok: false; error: string }
> {
  await requirePermission("sertifikat", "manage");
  const parsedId = idSchema.parse(id);

  const [batch] = await db
    .select({
      id: certificateBatches.id,
      firstCertificateNumber: certificateBatches.firstCertificateNumber,
      programName: certificatePrograms.name,
      angkatan: certificateBatches.angkatan,
    })
    .from(certificateBatches)
    .innerJoin(certificatePrograms, eq(certificateBatches.programId, certificatePrograms.id))
    .where(eq(certificateBatches.id, parsedId))
    .limit(1);

  if (!batch) return { ok: false, error: "Batch tidak ditemukan." };

  const items = await db
    .select({
      fullNumber: certificateItems.fullNumber,
      serialNumber: certificateItems.serialNumber,
      status: certificateItems.status,
    })
    .from(certificateItems)
    .where(
      and(
        eq(certificateItems.batchId, parsedId),
        eq(certificateItems.status, "active"),
      ),
    )
    .orderBy(asc(certificateItems.serialNumber));

  const data: CsvExportRow[] = items.map((item, idx) => ({
    "No.": idx + 1,
    "Nomor Sertifikat": item.fullNumber,
    "Serial Number": item.serialNumber,
    Status: item.status === "active" ? "Aktif" : "Dibatalkan",
  }));

  const safeProgramName = batch.programName.replace(/[^a-zA-Z0-9-_]/g, "_");
  const filename = `sertifikat_${safeProgramName}_${batch.angkatan}_${batch.id.slice(0, 8)}.csv`;

  return { ok: true, data, filename };
}

// â”€â”€â”€ Actions: Rekap Tahunan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function getAvailableYears(): Promise<number[]> {
  await requireSession();

  const rows = await db
    .selectDistinct({
      year: sql<number>`extract(year from ${certificateBatches.createdAt})::int`,
    })
    .from(certificateBatches)
    .orderBy(desc(sql`extract(year from ${certificateBatches.createdAt})::int`));

  return rows.map((r) => r.year);
}

export async function getYearlyStats(year: number): Promise<YearlyStats> {
  await requireSession();

  const [stats] = await db
    .select({
      totalActive: sql<number>`count(*) filter (where ${certificateItems.status} = 'active')::int`,
      totalCancelled: sql<number>`count(*) filter (where ${certificateItems.status} = 'cancelled')::int`,
      firstSerial: sql<number | null>`min(${certificateItems.serialNumber}) filter (where ${certificateItems.status} = 'active')`,
      lastSerial: sql<number | null>`max(${certificateItems.serialNumber}) filter (where ${certificateItems.status} = 'active')`,
    })
    .from(certificateItems)
    .innerJoin(certificateBatches, eq(certificateItems.batchId, certificateBatches.id))
    .where(
      sql`extract(year from ${certificateBatches.createdAt})::int = ${year}`,
    );

  return {
    year,
    totalActive: stats?.totalActive ?? 0,
    totalCancelled: stats?.totalCancelled ?? 0,
    firstSerial: stats?.firstSerial ?? null,
    lastSerial: stats?.lastSerial ?? null,
  };
}

export async function getYearlyProgramStats(year: number): Promise<YearlyProgramStats[]> {
  await requireSession();

  const rows = await db
    .select({
      programName: certificatePrograms.name,
      classTypeName: certificateClassTypes.name,
      classTypeCode: certificateClassTypes.code,
      activeCount: sql<number>`count(*) filter (where ${certificateItems.status} = 'active')::int`,
      cancelledCount: sql<number>`count(*) filter (where ${certificateItems.status} = 'cancelled')::int`,
    })
    .from(certificateItems)
    .innerJoin(certificateBatches, eq(certificateItems.batchId, certificateBatches.id))
    .innerJoin(certificatePrograms, eq(certificateBatches.programId, certificatePrograms.id))
    .innerJoin(certificateClassTypes, eq(certificateBatches.classTypeId, certificateClassTypes.id))
    .where(
      sql`extract(year from ${certificateBatches.createdAt})::int = ${year}`,
    )
    .groupBy(
      certificatePrograms.name,
      certificateClassTypes.name,
      certificateClassTypes.code,
    )
    .orderBy(
      asc(certificatePrograms.name),
      asc(certificateClassTypes.code),
    );

  return rows;
}

// â”€â”€â”€ Action: Dashboard Stats â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type CertDashboardStats = {
  totalBatches: number;
  activeBatches: number;
  totalCertificates: number;
};

export async function getCertDashboardStats(): Promise<CertDashboardStats> {
  await requireSession();

  const [stats] = await db
    .select({
      totalBatches: sql<number>`count(*)::int`,
      activeBatches: sql<number>`count(*) filter (where ${certificateBatches.status} = 'active')::int`,
      totalCertificates: sql<number>`coalesce(sum(${certificateBatches.quantityRequested}), 0)::int`,
    })
    .from(certificateBatches);

  return {
    totalBatches: stats?.totalBatches ?? 0,
    activeBatches: stats?.activeBatches ?? 0,
    totalCertificates: stats?.totalCertificates ?? 0,
  };
}


// ─── Action: Kirim Nomor Batch via WhatsApp ───────────────────────────────────

export type StaffWhatsappTarget = {
  id: string;
  name: string;
  noHp: string;
};

const sendBatchWhatsappSchema = z.object({
  batchId: z.string().min(1, "ID batch tidak valid."),
  batchIds: z.array(z.string().min(1)).optional(),
  recipientPhone: z
    .string()
    .trim()
    .min(8, "Nomor WhatsApp minimal 8 digit.")
    .max(30, "Nomor WhatsApp terlalu panjang."),
  recipientName: z.string().trim().max(200).optional(),
  message: z.string().trim().min(1, "Pesan tidak boleh kosong.").max(5000),
});

export async function listStaffWhatsappTargets(): Promise<StaffWhatsappTarget[]> {
  await requirePermission("sertifikat", "manage");

  const rows = await db
    .select({
      id: users.id,
      name: users.namaLengkap,
      noHp: users.noHp,
    })
    .from(users)
    .where(and(eq(users.isActive, true), isNotNull(users.noHp)))
    .orderBy(asc(users.namaLengkap));

  return rows
    .filter((row): row is StaffWhatsappTarget => Boolean(row.noHp?.trim()))
    .map((row) => ({
      id: row.id,
      name: row.name,
      noHp: row.noHp.trim(),
    }));
}

export async function sendBatchNumbersWhatsapp(input: {
  batchId: string;
  batchIds?: string[];
  recipientPhone: string;
  recipientName?: string;
  message: string;
}) {
  const session = await requirePermission("sertifikat", "manage");
  const parsed = sendBatchWhatsappSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data pengiriman tidak valid.",
    };
  }

  const { getSystemSettings } = await import("@/server/actions/systemSettings");
  const settings = await getSystemSettings();
  if (!settings.whatsappBotEnabled) {
    return {
      ok: false as const,
      error:
        "WhatsApp Bot sedang dinonaktifkan di pengaturan sistem. Gunakan tombol Copy Pesan atau Buka wa.me.",
    };
  }

  const { sendWhatsAppMessage } = await import("@/lib/whatsapp/sender");
  const result = await sendWhatsAppMessage(
    parsed.data.recipientPhone,
    parsed.data.message,
  );

  if (!result.ok) {
    return { ok: false as const, error: result.error };
  }

  const targetBatchIds = Array.from(
    new Set(
      parsed.data.batchIds && parsed.data.batchIds.length > 0
        ? parsed.data.batchIds
        : [parsed.data.batchId],
    ),
  );

  for (const targetId of targetBatchIds) {
    await writeAuditLog({
      userId: session.user.id,
      aksi: "SEND_CERT_BATCH_WHATSAPP",
      entitasType: "cert_batch",
      entitasId: targetId,
      detail: {
        recipientPhone: parsed.data.recipientPhone,
        recipientName: parsed.data.recipientName ?? null,
        messageId: result.messageId,
        batchCount: targetBatchIds.length,
      },
    });
    revalidatePath(`/sertifikat/nomor/${targetId}`);
  }

  return { ok: true as const, messageId: result.messageId };
}

export async function getBatchesForShare(batchIds: string[]): Promise<BatchDetailRow[]> {
  await requirePermission("sertifikat", "manage");

  const uniqueIds = Array.from(new Set(batchIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  const batchRows = await db
    .select({
      id:                     certificateBatches.id,
      kelasId:                certificateBatches.kelasId,
      kelasName:              kelasPelatihan.namaKelas,
      kelasMode:              kelasPelatihan.mode,
      programId:              certificateBatches.programId,
      programName:            certificatePrograms.name,
      classTypeId:            certificateBatches.classTypeId,
      classTypeName:          certificateClassTypes.name,
      classTypeCode:          certificateClassTypes.code,
      angkatan:               certificateBatches.angkatan,
      quantityRequested:      certificateBatches.quantityRequested,
      firstCertificateNumber: certificateBatches.firstCertificateNumber,
      lastCertificateNumber:  certificateBatches.lastCertificateNumber,
      status:                 certificateBatches.status,
      notes:                  certificateBatches.notes,
      createdByName:          users.namaLengkap,
      createdAt:              certificateBatches.createdAt,
      updatedAt:              certificateBatches.updatedAt,
    })
    .from(certificateBatches)
    .innerJoin(certificatePrograms, eq(certificateBatches.programId, certificatePrograms.id))
    .innerJoin(certificateClassTypes, eq(certificateBatches.classTypeId, certificateClassTypes.id))
    .leftJoin(kelasPelatihan, eq(certificateBatches.kelasId, kelasPelatihan.id))
    .leftJoin(users, eq(certificateBatches.createdBy, users.id))
    .where(inArray(certificateBatches.id, uniqueIds))
    .orderBy(asc(certificateBatches.createdAt));

  if (batchRows.length === 0) return [];

  const items = await db
    .select({
      id:           certificateItems.id,
      batchId:      certificateItems.batchId,
      fullNumber:   certificateItems.fullNumber,
      serialNumber: certificateItems.serialNumber,
      status:       certificateItems.status,
      createdAt:    certificateItems.createdAt,
    })
    .from(certificateItems)
    .where(
      and(
        inArray(certificateItems.batchId, uniqueIds),
        eq(certificateItems.status, "active"),
      ),
    )
    .orderBy(asc(certificateItems.serialNumber));

  const itemsByBatch = new Map<string, BatchItemRow[]>();
  for (const item of items) {
    const list = itemsByBatch.get(item.batchId) ?? [];
    list.push({
      id: item.id,
      fullNumber: item.fullNumber,
      serialNumber: item.serialNumber,
      status: item.status,
      createdAt: item.createdAt,
    });
    itemsByBatch.set(item.batchId, list);
  }

  return batchRows.map((batch) => ({
    ...batch,
    items: itemsByBatch.get(batch.id) ?? [],
  }));
}

export async function deleteBatch(batchId: string) {
  const session = await requirePermission("sertifikat", "configure");
  const parsedId = idSchema.parse(batchId);

  const txResult = await db.transaction(async (tx) => {
    const [batch] = await tx
      .select({
        id: certificateBatches.id,
        angkatan: certificateBatches.angkatan,
        quantityRequested: certificateBatches.quantityRequested,
        firstCertificateNumber: certificateBatches.firstCertificateNumber,
        lastCertificateNumber: certificateBatches.lastCertificateNumber,
        status: certificateBatches.status,
      })
      .from(certificateBatches)
      .where(eq(certificateBatches.id, parsedId))
      .limit(1);

    if (!batch) {
      return null;
    }

    const [batchMaxRow] = await tx
      .select({ maxSerial: max(certificateItems.serialNumber) })
      .from(certificateItems)
      .where(eq(certificateItems.batchId, parsedId));

    const deletedMaxSerial = batchMaxRow?.maxSerial ?? null;
    const currentLastSerial = await getLastSerial(tx, true);

    await tx.delete(certificateBatches).where(eq(certificateBatches.id, parsedId));

    let rolledBackTo: number | undefined;
    if (deletedMaxSerial !== null && deletedMaxSerial >= currentLastSerial) {
      const [remainingMaxRow] = await tx
        .select({ maxSerial: max(certificateItems.serialNumber) })
        .from(certificateItems);
      const nextLastSerial = remainingMaxRow?.maxSerial ?? 0;
      await setLastSerial(nextLastSerial, tx);
      rolledBackTo = nextLastSerial;
    }

    return { batch, rolledBackTo };
  });

  if (!txResult) {
    return { ok: false as const, error: "Batch tidak ditemukan." };
  }

  const { batch, rolledBackTo } = txResult;

  await writeAuditLog({
    userId: session.user.id,
    aksi: "DELETE_CERT_BATCH",
    entitasType: "cert_batch",
    entitasId: parsedId,
    detail: {
      angkatan: batch.angkatan,
      quantityRequested: batch.quantityRequested,
      firstCertificateNumber: batch.firstCertificateNumber,
      lastCertificateNumber: batch.lastCertificateNumber,
      status: batch.status,
      rolledBackTo: rolledBackTo ?? null,
    },
  });

  revalidatePath("/sertifikat/nomor");
  revalidatePath("/sertifikat/nomor/generate");
  revalidatePath(`/sertifikat/nomor/${parsedId}`);

  return { ok: true as const, rolledBackTo };
}

const bulkBatchItemSchema = z.object({
  kelasId: z.string().min(1, "Kelas wajib dipilih."),
  quantity: z.number().int().min(1, "Jumlah minimal 1.").max(1000, "Maksimal 1000 per batch."),
  useCustomAngkatanFormat: z.boolean().default(false),
  overrideAngkatan: z.number().int().min(1).max(999).optional(),
  overrideCertificateClassCode: z.enum(["01", "02", "03"]).optional(),
});

const generateBulkSchema = z.object({
  items: z.array(bulkBatchItemSchema).min(1, "Minimal 1 kelas harus dipilih.").max(20, "Maksimal 20 kelas sekaligus."),
  notes: z.string().trim().max(1000).optional(),
});

export async function generateBulkBatches(input: unknown) {
  const session = await requirePermission("sertifikat", "manage");

  const parsed = generateBulkSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data bulk generate tidak valid.",
    };
  }

  try {
    const createdBatchIds: string[] = [];
    let currentSerial = await getLastSerial();
    const overallStart = currentSerial + 1;

    for (const item of parsed.data.items) {
      let [kelas] = await db
        .select({
          id: kelasPelatihan.id,
          namaKelas: kelasPelatihan.namaKelas,
          programId: kelasPelatihan.programId,
          programName: programs.name,
          programCode: programs.code,
          angkatan: kelasPelatihan.angkatan,
          certificateClassCode: kelasPelatihan.certificateClassCode,
        })
        .from(kelasPelatihan)
        .innerJoin(programs, eq(kelasPelatihan.programId, programs.id))
        .where(eq(kelasPelatihan.id, item.kelasId))
        .limit(1);

      if (!kelas) {
        return { ok: false as const, error: "Salah satu kelas pelatihan tidak ditemukan." };
      }

      if (
        (!kelas.angkatan && item.overrideAngkatan) ||
        (!kelas.certificateClassCode && item.overrideCertificateClassCode)
      ) {
        const [updated] = await db
          .update(kelasPelatihan)
          .set({
            angkatan: kelas.angkatan ?? item.overrideAngkatan,
            certificateClassCode:
              kelas.certificateClassCode ?? item.overrideCertificateClassCode,
            updatedAt: new Date(),
          })
          .where(eq(kelasPelatihan.id, kelas.id))
          .returning({
            angkatan: kelasPelatihan.angkatan,
            certificateClassCode: kelasPelatihan.certificateClassCode,
          });
        if (updated) {
          kelas = {
            ...kelas,
            angkatan: updated.angkatan,
            certificateClassCode: updated.certificateClassCode,
          };
        }
      }

      if (!kelas.angkatan || !kelas.certificateClassCode) {
        return {
          ok: false as const,
          error: `Kelas "${kelas.namaKelas}" belum punya angkatan atau kode kelas sertifikat.`,
        };
      }

      const program = await getOrCreateCertificateProgram({
        name: kelas.programName,
        code: kelas.programCode,
      });
      const classType = await getOrCreateCertificateClassType(kelas.certificateClassCode);

      const startSerial = currentSerial + 1;
      const endSerial = startSerial + item.quantity - 1;
      const numberPrefix = `${formatAngkatanPrefix(kelas.angkatan, item.useCustomAngkatanFormat)}${kelas.certificateClassCode}`;
      const firstNumber = `${numberPrefix}.${startSerial}`;
      const lastNumber = `${numberPrefix}.${endSerial}`;

      const [batch] = await db
        .insert(certificateBatches)
        .values({
          programId: program.id,
          classTypeId: classType.id,
          kelasId: kelas.id,
          angkatan: kelas.angkatan,
          quantityRequested: item.quantity,
          firstCertificateNumber: firstNumber,
          lastCertificateNumber: lastNumber,
          notes: parsed.data.notes || null,
          status: "active",
          createdBy: session.user.id,
          updatedAt: new Date(),
        })
        .returning();

      if (!batch) throw new Error("Gagal membuat batch.");

      const itemValues = [];
      for (let s = startSerial; s <= endSerial; s++) {
        itemValues.push({
          batchId: batch.id,
          fullNumber: `${numberPrefix}.${s}`,
          angkatan: kelas.angkatan,
          classTypeCode: kelas.certificateClassCode,
          serialNumber: s,
          status: "active" as const,
        });
      }

      const CHUNK_SIZE = 500;
      for (let i = 0; i < itemValues.length; i += CHUNK_SIZE) {
        await db.insert(certificateItems).values(itemValues.slice(i, i + CHUNK_SIZE));
      }

      currentSerial = endSerial;
      createdBatchIds.push(batch.id);

      await writeAuditLog({
        userId: session.user.id,
        aksi: "GENERATE_CERT_BATCH",
        entitasType: "cert_batch",
        entitasId: batch.id,
        detail: {
          bulk: true,
          kelasId: kelas.id,
          kelasName: kelas.namaKelas,
          angkatan: kelas.angkatan,
          quantity: item.quantity,
          firstNumber,
          lastNumber,
          startSerial,
          endSerial,
        },
      });
    }

    await setLastSerial(currentSerial);

    revalidatePath("/sertifikat/nomor");
    revalidatePath("/sertifikat/nomor/generate");

    const batches = await getBatchesForShare(createdBatchIds);
    return {
      ok: true as const,
      data: {
        batches,
        startSerial: overallStart,
        endSerial: currentSerial,
      },
    };
  } catch (err) {
    console.error("[generateBulkBatches]", err);
    return {
      ok: false as const,
      error: "Terjadi kesalahan saat generate bulk batch. Pastikan tidak ada nomor duplikat.",
    };
  }
}

// ─── Action: Riwayat Pengiriman WhatsApp per Batch ────────────────────────────

export type BatchWhatsappLogRow = {
  id: number;
  recipientPhone: string;
  recipientName: string | null;
  sentByName: string | null;
  batchCount: number;
  sentAt: Date | null;
};

export async function getBatchWhatsappLogs(
  batchId: string,
): Promise<BatchWhatsappLogRow[]> {
  await requirePermission("sertifikat", "manage");
  const parsedId = idSchema.parse(batchId);

  const rows = await db
    .select({
      id: auditLog.id,
      detail: auditLog.detail,
      sentByName: users.namaLengkap,
      sentAt: auditLog.createdAt,
    })
    .from(auditLog)
    .leftJoin(users, eq(auditLog.userId, users.id))
    .where(
      and(
        eq(auditLog.entitasType, "cert_batch"),
        eq(auditLog.entitasId, parsedId),
        eq(auditLog.aksi, "SEND_CERT_BATCH_WHATSAPP"),
      ),
    )
    .orderBy(desc(auditLog.createdAt))
    .limit(20);

  return rows.map((row) => {
    const detail = (row.detail ?? {}) as Record<string, unknown>;
    return {
      id: row.id,
      recipientPhone: String(detail.recipientPhone ?? "-"),
      recipientName:
        typeof detail.recipientName === "string" && detail.recipientName
          ? detail.recipientName
          : null,
      sentByName: row.sentByName ?? null,
      batchCount: typeof detail.batchCount === "number" ? detail.batchCount : 1,
      sentAt: row.sentAt ?? null,
    };
  });
}

// ─── Action: Import Data Historis ─────────────────────────────────────────────

const historicalImportRowSchema = z
  .object({
    programName: z.string().trim().min(1).max(100),
    classLabel: z.string().trim().min(1).max(200),
    angkatan: z.number().int().min(1).max(999),
    classTypeCode: z.string().trim().regex(/^\d{2}$/),
    prefix: z.string().trim().min(3).max(10),
    endPrefix: z.string().trim().min(3).max(10).optional(),
    startSerial: z.number().int().min(1),
    endSerial: z.number().int().min(1),
  })
  .refine((r) => r.endSerial >= r.startSerial, {
    message: "Serial akhir harus >= serial awal.",
  })
  .refine((r) => r.endSerial - r.startSerial + 1 <= 2000, {
    message: "Maksimal 2000 nomor per baris import.",
  });

const importHistoricalSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  rows: z.array(historicalImportRowSchema).min(1).max(500),
});

export async function importHistoricalBatches(input: unknown) {
  const session = await requirePermission("sertifikat", "configure");
  const parsed = importHistoricalSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data import tidak valid.",
    };
  }

  const { year, rows } = parsed.data;
  // Set tanggal ke pertengahan tahun agar Rekap Tahunan (extract year) selalu tepat di timezone Jakarta
  const historicalDate = new Date(Date.UTC(year, 5, 15, 5, 0, 0));

  try {
    const summary = await db.transaction(async (tx) => {
      let importedBatches = 0;
      let importedItems = 0;
      let skippedItems = 0;
      let maxImportedSerial = 0;

      const programCache = new Map<string, string>();
      const classTypeCache = new Map<string, string>();

      for (const row of rows) {
        let programId = programCache.get(row.programName);
        if (!programId) {
          const prog = await getOrCreateCertificateProgram({
            name: row.programName,
            code: null,
          });
          programId = prog.id;
          programCache.set(row.programName, programId);
        }

        let classTypeId = classTypeCache.get(row.classTypeCode);
        if (!classTypeId) {
          const ct = await getOrCreateCertificateClassType(row.classTypeCode);
          classTypeId = ct.id;
          classTypeCache.set(row.classTypeCode, classTypeId);
        }

        const candidateNumbers: Array<{
          fullNumber: string;
          serialNumber: number;
        }> = [];
        for (let s = row.startSerial; s <= row.endSerial; s++) {
          candidateNumbers.push({
            fullNumber: `${row.prefix}.${s}`,
            serialNumber: s,
          });
        }

        const existingRows = await tx
          .select({ fullNumber: certificateItems.fullNumber })
          .from(certificateItems)
          .where(
            inArray(
              certificateItems.fullNumber,
              candidateNumbers.map((c) => c.fullNumber),
            ),
          );
        const existingSet = new Set(existingRows.map((e) => e.fullNumber));
        const newNumbers = candidateNumbers.filter(
          (c) => !existingSet.has(c.fullNumber),
        );

        skippedItems += candidateNumbers.length - newNumbers.length;
        if (newNumbers.length === 0) {
          continue;
        }

        const firstNumber = `${row.prefix}.${row.startSerial}`;
        const lastNumber = `${row.endPrefix ?? row.prefix}.${row.endSerial}`;

        const [batch] = await tx
          .insert(certificateBatches)
          .values({
            programId,
            classTypeId,
            kelasId: null,
            angkatan: row.angkatan,
            quantityRequested: newNumbers.length,
            firstCertificateNumber: firstNumber,
            lastCertificateNumber: lastNumber,
            notes: `Import historis ${year}: ${row.classLabel}`,
            status: "active",
            createdBy: session.user.id,
            createdAt: historicalDate,
            updatedAt: historicalDate,
          })
          .returning();

        if (!batch) continue;

        const itemValues = newNumbers.map((c) => ({
          batchId: batch.id,
          fullNumber: c.fullNumber,
          angkatan: row.angkatan,
          classTypeCode: row.classTypeCode,
          serialNumber: c.serialNumber,
          status: "active" as const,
          createdAt: historicalDate,
        }));

        const CHUNK_SIZE = 500;
        for (let i = 0; i < itemValues.length; i += CHUNK_SIZE) {
          await tx
            .insert(certificateItems)
            .values(itemValues.slice(i, i + CHUNK_SIZE));
        }

        importedBatches += 1;
        importedItems += newNumbers.length;
        if (row.endSerial > maxImportedSerial) {
          maxImportedSerial = row.endSerial;
        }
      }

      // Jangan pernah memundurkan serial global yang sudah berjalan
      const currentLastSerial = await getLastSerial(tx, true);
      if (maxImportedSerial > currentLastSerial) {
        await setLastSerial(maxImportedSerial, tx);
      }

      return { importedBatches, importedItems, skippedItems, maxImportedSerial };
    });

    await writeAuditLog({
      userId: session.user.id,
      aksi: "IMPORT_HISTORICAL_CERT_BATCHES",
      entitasType: "cert_batch",
      entitasId: String(year),
      detail: { year, ...summary },
    });

    revalidatePath("/sertifikat/nomor");
    revalidatePath("/sertifikat/nomor/generate");
    revalidatePath("/sertifikat/nomor/rekap");

    return { ok: true as const, data: summary };
  } catch (err) {
    console.error("[importHistoricalBatches]", err);
    return {
      ok: false as const,
      error: "Terjadi kesalahan saat mengimpor data historis.",
    };
  }
}
