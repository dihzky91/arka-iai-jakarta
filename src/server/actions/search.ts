"use server";

import { and, desc, eq, gte, ilike, lte, or, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { disposisi, suratKeluar, suratMasuk } from "@/server/db/schema";
import { getTodayIsoInJakarta, parseIsoDateInJakarta } from "@/lib/utils";
import { getCurrentUserAccess, requireSession } from "./auth";

export interface SearchFilters {
  query?: string;
  jenisSurat?: string;
  status?: string;
  divisiId?: number;
  dateFrom?: Date;
  dateTo?: Date;
  userId?: string;
}

export interface SearchResult {
  id: string;
  type: "surat_keluar" | "surat_masuk" | "disposisi";
  title: string;
  subtitle: string;
  status: string | null;
  date: Date | null;
  url: string;
}

async function searchSuratKeluar(
  filters: SearchFilters,
  pattern: string | undefined,
  limit: number,
): Promise<SearchResult[]> {
  const conditions: (SQL | undefined)[] = [];

  if (pattern) {
    conditions.push(
      or(
        ilike(suratKeluar.perihal, pattern),
        ilike(suratKeluar.tujuan, pattern),
        ilike(suratKeluar.nomorSurat, pattern),
        ilike(suratKeluar.isiSingkat, pattern),
      ),
    );
  }
  if (filters.jenisSurat) {
    conditions.push(
      eq(
        suratKeluar.jenisSurat,
        filters.jenisSurat as (typeof suratKeluar.jenisSurat.enumValues)[number],
      ),
    );
  }
  if (filters.status) {
    conditions.push(
      eq(
        suratKeluar.status,
        filters.status as (typeof suratKeluar.status.enumValues)[number],
      ),
    );
  }
  if (filters.divisiId) {
    conditions.push(eq(suratKeluar.divisiId, filters.divisiId));
  }
  if (filters.dateFrom) {
    conditions.push(
      gte(suratKeluar.tanggalSurat, getTodayIsoInJakarta(filters.dateFrom)),
    );
  }
  if (filters.dateTo) {
    conditions.push(
      lte(suratKeluar.tanggalSurat, getTodayIsoInJakarta(filters.dateTo)),
    );
  }
  if (filters.userId) {
    conditions.push(eq(suratKeluar.dibuatOleh, filters.userId));
  }

  const rows = await db
    .select({
      id: suratKeluar.id,
      perihal: suratKeluar.perihal,
      tujuan: suratKeluar.tujuan,
      nomorSurat: suratKeluar.nomorSurat,
      status: suratKeluar.status,
      tanggalSurat: suratKeluar.tanggalSurat,
    })
    .from(suratKeluar)
    .where(and(...conditions))
    .orderBy(desc(suratKeluar.tanggalSurat), desc(suratKeluar.createdAt))
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    type: "surat_keluar",
    title: row.perihal,
    subtitle:
      "Ke: " + row.tujuan + (row.nomorSurat ? " | No: " + row.nomorSurat : ""),
    status: row.status,
    date: row.tanggalSurat ? parseIsoDateInJakarta(row.tanggalSurat) : null,
    url: "/surat-keluar?surat=" + row.id,
  }));
}

async function searchSuratMasuk(
  filters: SearchFilters,
  pattern: string | undefined,
  limit: number,
): Promise<SearchResult[]> {
  const conditions: (SQL | undefined)[] = [];

  if (pattern) {
    conditions.push(
      or(
        ilike(suratMasuk.perihal, pattern),
        ilike(suratMasuk.pengirim, pattern),
        ilike(suratMasuk.nomorSuratAsal, pattern),
        ilike(suratMasuk.nomorAgenda, pattern),
        ilike(suratMasuk.isiSingkat, pattern),
      ),
    );
  }
  if (filters.jenisSurat) {
    conditions.push(
      eq(
        suratMasuk.jenisSurat,
        filters.jenisSurat as (typeof suratMasuk.jenisSurat.enumValues)[number],
      ),
    );
  }
  if (filters.status) {
    conditions.push(
      eq(
        suratMasuk.status,
        filters.status as (typeof suratMasuk.status.enumValues)[number],
      ),
    );
  }
  if (filters.dateFrom) {
    conditions.push(
      gte(suratMasuk.tanggalSurat, getTodayIsoInJakarta(filters.dateFrom)),
    );
  }
  if (filters.dateTo) {
    conditions.push(
      lte(suratMasuk.tanggalSurat, getTodayIsoInJakarta(filters.dateTo)),
    );
  }

  const rows = await db
    .select({
      id: suratMasuk.id,
      perihal: suratMasuk.perihal,
      pengirim: suratMasuk.pengirim,
      nomorSuratAsal: suratMasuk.nomorSuratAsal,
      status: suratMasuk.status,
      tanggalSurat: suratMasuk.tanggalSurat,
    })
    .from(suratMasuk)
    .where(and(...conditions))
    .orderBy(desc(suratMasuk.tanggalSurat), desc(suratMasuk.createdAt))
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    type: "surat_masuk",
    title: row.perihal,
    subtitle:
      "Dari: " +
      row.pengirim +
      (row.nomorSuratAsal ? " | No: " + row.nomorSuratAsal : ""),
    status: row.status,
    date: row.tanggalSurat ? parseIsoDateInJakarta(row.tanggalSurat) : null,
    url: "/surat-masuk/" + row.id,
  }));
}

async function searchDisposisiInbox(
  userId: string,
  filters: SearchFilters,
  pattern: string | undefined,
  limit: number,
): Promise<SearchResult[]> {
  const conditions: (SQL | undefined)[] = [eq(disposisi.kepadaUserId, userId)];

  if (pattern) {
    conditions.push(
      or(
        ilike(disposisi.catatan, pattern),
        ilike(disposisi.instruksi, pattern),
        ilike(suratMasuk.perihal, pattern),
      ),
    );
  }
  if (filters.userId) {
    conditions.push(
      or(
        eq(disposisi.dariUserId, filters.userId),
        eq(disposisi.kepadaUserId, filters.userId),
      ),
    );
  }
  if (filters.dateFrom) {
    conditions.push(gte(disposisi.tanggalDisposisi, filters.dateFrom));
  }
  if (filters.dateTo) {
    conditions.push(lte(disposisi.tanggalDisposisi, filters.dateTo));
  }

  const rows = await db
    .select({
      id: disposisi.id,
      catatan: disposisi.catatan,
      instruksi: disposisi.instruksi,
      status: disposisi.status,
      tanggalDisposisi: disposisi.tanggalDisposisi,
      perihal: suratMasuk.perihal,
    })
    .from(disposisi)
    .innerJoin(suratMasuk, eq(disposisi.suratMasukId, suratMasuk.id))
    .where(and(...conditions))
    .orderBy(desc(disposisi.tanggalDisposisi))
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    type: "disposisi",
    title: row.instruksi || row.catatan || row.perihal,
    subtitle: row.perihal,
    status: row.status,
    date: row.tanggalDisposisi,
    url: "/disposisi?disposisi=" + row.id,
  }));
}

export async function globalSearch(
  filters: SearchFilters,
  limit = 20,
): Promise<SearchResult[]> {
  const session = await requireSession();
  const access = await getCurrentUserAccess();
  if (!access) return [];

  const capabilities = new Set(access.capabilities);
  const canViewSuratKeluar =
    access.isSuperAdmin || capabilities.has("surat_keluar:view");
  const canViewDisposisi =
    access.isSuperAdmin || capabilities.has("disposisi:view");
  // Detail surat masuk juga memuat timeline disposisi.
  const canViewSuratMasuk =
    access.isSuperAdmin ||
    (capabilities.has("surat_masuk:view") && canViewDisposisi);

  const searchQuery = filters.query?.trim().slice(0, 200);
  const pattern = searchQuery
    ? "%" + searchQuery.replace(/[\\%_]/g, "\\$&") + "%"
    : undefined;
  const resultLimit = Number.isFinite(limit)
    ? Math.min(50, Math.max(1, Math.floor(limit)))
    : 20;

  const results = await Promise.all([
    canViewSuratKeluar ? searchSuratKeluar(filters, pattern, resultLimit) : [],
    canViewSuratMasuk ? searchSuratMasuk(filters, pattern, resultLimit) : [],
    canViewDisposisi && !filters.jenisSurat && !filters.status
      ? searchDisposisiInbox(session.user.id, filters, pattern, resultLimit)
      : [],
  ]);

  return results
    .flat()
    .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))
    .slice(0, resultLimit);
}
