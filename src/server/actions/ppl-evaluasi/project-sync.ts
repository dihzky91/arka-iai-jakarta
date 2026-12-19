"use server";

import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  projects,
  pplKegiatan,
  pplKegiatanNarasumber,
  pplKuesionerResponse,
  pplKuesionerLink,
} from "@/server/db/schema";
import { requirePermission } from "@/server/actions/auth";
import { requireProjectViewer } from "@/server/actions/_project-shared";
import { computeConversionRate } from "@/lib/ppl-conversion-rate";

// ─── TYPES ───────────────────────────────────────────────────────────────────

export interface PplProjectSummary {
  kegiatanId: number;
  namaKegiatan: string;
  kategoriPpl: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  skp: number;
  pendaftar: number;
  realisasiHadir: number;
  conversionRate: number | null;
  responseCount: number;
  narasumberCount: number;
}

// ─── GET PPL SUMMARY BY PROJECT ──────────────────────────────────────────────

/**
 * Returns PPL kegiatan summary for a project.
 * Used in project detail page to show PPL data.
 */
export async function getPplSummaryByProject(
  projectId: string,
): Promise<PplProjectSummary | null> {
  // Server action publik: wajib anggota project (atau admin) + izin modul PPL.
  await requirePermission("pplEvaluasi", "view");
  await requireProjectViewer(projectId);

  const [project] = await db
    .select({ pplKegiatanId: projects.pplKegiatanId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  if (!project?.pplKegiatanId) return null;

  const [kegiatan] = await db
    .select({
      id: pplKegiatan.id,
      namaKegiatan: pplKegiatan.namaKegiatan,
      kategoriPpl: pplKegiatan.kategoriPpl,
      tanggalMulai: pplKegiatan.tanggalMulai,
      tanggalSelesai: pplKegiatan.tanggalSelesai,
      skp: pplKegiatan.skp,
      pendaftar: pplKegiatan.pendaftar,
      realisasiHadir: pplKegiatan.realisasiHadir,
    })
    .from(pplKegiatan)
    .where(eq(pplKegiatan.id, project.pplKegiatanId))
    .limit(1);

  if (!kegiatan) return null;

  // Count responses
  const responseRows = await db
    .select({ id: pplKuesionerResponse.id })
    .from(pplKuesionerResponse)
    .innerJoin(pplKuesionerLink, eq(pplKuesionerResponse.linkId, pplKuesionerLink.id))
    .where(eq(pplKuesionerLink.kegiatanId, kegiatan.id));

  // Count narasumber
  const narasumberRows = await db
    .select({ id: pplKegiatanNarasumber.id })
    .from(pplKegiatanNarasumber)
    .where(eq(pplKegiatanNarasumber.kegiatanId, kegiatan.id));

  return {
    kegiatanId: kegiatan.id,
    namaKegiatan: kegiatan.namaKegiatan,
    kategoriPpl: kegiatan.kategoriPpl,
    tanggalMulai: kegiatan.tanggalMulai,
    tanggalSelesai: kegiatan.tanggalSelesai,
    skp: kegiatan.skp,
    pendaftar: kegiatan.pendaftar,
    realisasiHadir: kegiatan.realisasiHadir,
    conversionRate: computeConversionRate(kegiatan.pendaftar, kegiatan.realisasiHadir),
    responseCount: responseRows.length,
    narasumberCount: narasumberRows.length,
  };
}

// ─── GET PROJECT ID BY KEGIATAN ──────────────────────────────────────────────

/**
 * Returns the project ID linked to a PPL kegiatan.
 * Used in PPL detail page to show link to project.
 */
export async function getProjectByKegiatanId(
  kegiatanId: number,
): Promise<{ id: string; title: string } | null> {
  await requirePermission("pplEvaluasi", "view");

  const [project] = await db
    .select({ id: projects.id, title: projects.title })
    .from(projects)
    .where(eq(projects.pplKegiatanId, kegiatanId))
    .limit(1);

  if (!project) return null;
  // G-06: judul project hanya untuk anggota/admin project.
  try {
    await requireProjectViewer(project.id);
  } catch {
    return null;
  }
  return project;
}
