import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { performanceAssessment } from "@/server/db/schema";
import { getPerformanceIdentity, hasPerformanceAccess } from "./access";
import { listPeriods } from "./service";

/** Super admin aktif menurut database; juga guard pengaturan akses. */
export async function requirePerformanceMonitor(): Promise<{ userId: string }> {
  const row = await getPerformanceIdentity();
  if (row?.isSuperAdmin !== true) throw new Error("Forbidden");
  return { userId: row.userId };
}

export async function canMonitorPerformance(): Promise<boolean> {
  try {
    await requirePerformanceMonitor();
    return true;
  } catch (error) {
    if (!(error instanceof Error && (error.message === "Forbidden" || error.message === "Unauthorized"))) {
      console.error("[performance] pemeriksaan akses pemantauan gagal");
    }
    return false;
  }
}

/** Untuk menu: pemegang peran penilaian atau pemantau status. */
export async function canOpenPerformance(): Promise<boolean> {
  return (await hasPerformanceAccess()) || (await canMonitorPerformance());
}

/**
 * Pemantauan status untuk super admin: periode, nama pegawai, dan tahap saja.
 * Bukan akses penilaian; jangan menambah nilai, total, catatan, alasan, riwayat, atau ID penilaian di sini.
 */
export async function getPerformanceMonitor(periode?: string) {
  await requirePerformanceMonitor();
  const periods = (await listPeriods(db)).map(({ id, tahun, triwulan, status }) => ({ id, tahun, triwulan, status }));
  const selected = periods.find((row) => String(row.id) === periode) ?? periods[0] ?? null;
  const rows = selected
    ? await db
        .select({ subjectNama: performanceAssessment.subjectNama, status: performanceAssessment.status })
        .from(performanceAssessment)
        .where(eq(performanceAssessment.periodId, selected.id))
        .orderBy(asc(performanceAssessment.subjectNama))
    : [];
  return { periods, selected, rows };
}
