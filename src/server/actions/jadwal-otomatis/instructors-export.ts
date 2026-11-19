"use server";

import { asc, eq, inArray } from "drizzle-orm";
import {
  instructorBankAccounts,
  instructorExpertise,
  instructorRates,
  instructors,
  programs,
} from "@/server/db/schema";
import { db } from "@/server/db";
import { requireAnyCapability } from "@/server/actions/auth";
import { getTodayIsoInJakarta } from "@/lib/utils";
import { toNumber } from "./honorarium-utils";

export async function exportInstructors() {
  await requireAnyCapability([
    "jadwal_pelatihan:export",
    "jadwal_pelatihan:manage",
  ]);

  const instructorRows = await db
    .select({
      id: instructors.id,
      name: instructors.name,
      email: instructors.email,
      phone: instructors.phone,
      isActive: instructors.isActive,
    })
    .from(instructors)
    .orderBy(asc(instructors.name));

  if (instructorRows.length === 0) {
    return {
      ok: false as const,
      error: "Belum ada data instruktur untuk diexport.",
    };
  }

  const instructorIds = instructorRows.map((row) => row.id);
  const [expertiseRows, rateRows, bankRows] = await Promise.all([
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
      .where(inArray(instructorExpertise.instructorId, instructorIds))
      .orderBy(
        asc(instructorExpertise.instructorId),
        asc(programs.name),
        asc(instructorExpertise.materiBlock),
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
        bankName: instructorBankAccounts.bankName,
        accountNumber: instructorBankAccounts.accountNumber,
        accountHolder: instructorBankAccounts.accountHolder,
        isPrimary: instructorBankAccounts.isPrimary,
      })
      .from(instructorBankAccounts)
      .where(inArray(instructorBankAccounts.instructorId, instructorIds)),
  ]);

  const expertiseByInstructor = new Map<string, typeof expertiseRows>();
  for (const row of expertiseRows) {
    const list = expertiseByInstructor.get(row.instructorId) ?? [];
    list.push(row);
    expertiseByInstructor.set(row.instructorId, list);
  }

  const rateKey = (instructorId: string, programId: string, materiBlock: string) =>
    `${instructorId}::${programId}::${materiBlock.toLowerCase()}`;
  const ratesByKey = new Map<string, { online: number; offline: number }>();
  for (const row of rateRows) {
    const key = rateKey(row.instructorId, row.programId, row.materiBlock);
    const current = ratesByKey.get(key) ?? { online: 0, offline: 0 };
    if (row.mode === "online") current.online = toNumber(row.rateAmount);
    else current.offline = toNumber(row.rateAmount);
    ratesByKey.set(key, current);
  }

  const bankByInstructor = new Map<string, (typeof bankRows)[number]>();
  for (const row of bankRows) {
    const current = bankByInstructor.get(row.instructorId);
    if (!current || (row.isPrimary && !current.isPrimary)) {
      bankByInstructor.set(row.instructorId, row);
    }
  }

  const exportRows: Array<Record<string, string | number>> = [];
  for (const instructor of instructorRows) {
    const expertise = expertiseByInstructor.get(instructor.id) ?? [];
    const bank = bankByInstructor.get(instructor.id);
    const base = {
      Nama: instructor.name,
      Email: instructor.email ?? "",
      Telepon: instructor.phone ?? "",
      Status: instructor.isActive ? "Aktif" : "Nonaktif",
      Bank: bank?.bankName ?? "",
      "Nomor Rekening": bank?.accountNumber ?? "",
      "Pemilik Rekening": bank?.accountHolder ?? "",
    };

    if (expertise.length === 0) {
      exportRows.push({
        ...base,
        Program: "",
        "Blok Materi": "",
        Level: "",
        "Tarif Online": "",
        "Tarif Offline": "",
      });
      continue;
    }

    for (const item of expertise) {
      const rates = ratesByKey.get(
        rateKey(instructor.id, item.programId, item.materiBlock),
      );
      exportRows.push({
        ...base,
        Program: item.programName ?? "",
        "Blok Materi": item.materiBlock,
        Level: item.level,
        "Tarif Online": rates?.online ?? "",
        "Tarif Offline": rates?.offline ?? "",
      });
    }
  }

  const XLSX = await import("xlsx");
  const worksheet = XLSX.utils.json_to_sheet(exportRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Data Instruktur");
  const xlsxBase64 = XLSX.write(workbook, {
    type: "base64",
    bookType: "xlsx",
  });

  return {
    ok: true as const,
    data: {
      fileName: `data-instruktur-${getTodayIsoInJakarta()}.xlsx`,
      xlsxBase64,
    },
  };
}
