import "server-only";
import { and, eq } from "drizzle-orm";
import { requireSession } from "@/server/actions/auth";
import { db } from "@/server/db";
import { performanceAccess, users, type PerformancePeran } from "@/server/db/schema";

export type PerformanceActor = { userId: string; peran: PerformancePeran };

/**
 * Satu-satunya guard data penilaian (status tanpa nilai: lihat monitor.ts). Role, capability, super admin, nama dan email
 * sengaja tidak diperhitungkan. Tidak di-cache agar pencabutan berlaku seketika.
 */
export async function requirePerformanceAccess(): Promise<PerformanceActor> {
  const session = await requireSession();
  const [row] = await db
    .select({ peran: performanceAccess.peran })
    .from(performanceAccess)
    .innerJoin(users, eq(users.id, performanceAccess.userId))
    .where(
      and(
        eq(performanceAccess.userId, session.user.id),
        eq(performanceAccess.isActive, true),
        eq(users.isActive, true),
      ),
    )
    .limit(1);
  if (!row) throw new Error("Forbidden");
  return { userId: session.user.id, peran: row.peran };
}

/** Untuk menu dan guard halaman. Gagal tertutup, termasuk bila tabel belum dimigrasi. */
export async function hasPerformanceAccess(): Promise<boolean> {
  try {
    await requirePerformanceAccess();
    return true;
  } catch (error) {
    if (!(error instanceof Error && (error.message === "Forbidden" || error.message === "Unauthorized"))) {
      console.error("[performance] pemeriksaan akses gagal");
    }
    return false;
  }
}
