import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { requireSession } from "@/server/actions/auth";
import { db } from "@/server/db";
import { performanceAssessment, users } from "@/server/db/schema";
import { hasPerformanceAccess } from "./access";
import { listPeriods } from "./service";

/**
 * Pemantauan status untuk super admin: periode, nama pegawai, dan tahap saja.
 * Bukan akses penilaian; jangan menambah nilai, total, catatan, alasan, riwayat, atau ID penilaian di sini.
 */
/** Super admin aktif menurut database; juga guard pengaturan akses. */
export async function requirePerformanceMonitor(): Promise<{ userId: string }> {
  const session = await requireSession();
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, session.user.id), eq(users.isSuperAdmin, true), eq(users.isActive, true)))
    .limit(1);
  if (!row) throw new Error("Forbidden");
  return { userId: row.id };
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
