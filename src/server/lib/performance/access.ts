import "server-only";
import { and, eq } from "drizzle-orm";
import { cache } from "react";
import { requireSession } from "@/server/actions/auth";
import { db } from "@/server/db";
import { performanceAccess, users, type PerformancePeran } from "@/server/db/schema";

export type PerformanceActor = { userId: string; peran: PerformancePeran };

/**
 * Satu query untuk peran penilaian dan status super admin. `cache` hanya berlaku dalam satu render
 * (layout dan halaman berbagi hasil), sehingga pencabutan tetap berlaku pada permintaan berikutnya.
 */
export const getPerformanceIdentity = cache(async () => {
  const session = await requireSession();
  const [row] = await db
    .select({ userId: users.id, isSuperAdmin: users.isSuperAdmin, peran: performanceAccess.peran })
    .from(users)
    .leftJoin(performanceAccess, and(eq(performanceAccess.userId, users.id), eq(performanceAccess.isActive, true)))
    .where(and(eq(users.id, session.user.id), eq(users.isActive, true)))
    .limit(1);
  return row ?? null;
});

/**
 * Satu-satunya guard data penilaian (status tanpa nilai: lihat monitor.ts). Role, capability, super admin, nama dan email
 * sengaja tidak memberi akses.
 */
export async function requirePerformanceAccess(): Promise<PerformanceActor> {
  const row = await getPerformanceIdentity();
  if (!row?.peran) throw new Error("Forbidden");
  // Pemantau gugur seketika bila akunnya bukan lagi super admin.
  if (row.peran === "pemantau" && row.isSuperAdmin !== true) throw new Error("Forbidden");
  return { userId: row.userId, peran: row.peran };
}

/** Pemantau hanya membaca di layar: tanpa perubahan, template, maupun ekspor. */
export function requireNotViewer(actor: PerformanceActor) {
  if (actor.peran === "pemantau") throw new Error("Forbidden");
}

/** Untuk halaman. `null` bila tanpa akses; gagal tertutup, termasuk bila tabel belum dimigrasi. */
export async function getPerformanceActor(mode: "read" | "edit" = "read"): Promise<PerformanceActor | null> {
  try {
    const actor = await requirePerformanceAccess();
    if (mode === "edit") requireNotViewer(actor);
    return actor;
  } catch (error) {
    if (!(error instanceof Error && (error.message === "Forbidden" || error.message === "Unauthorized"))) {
      console.error("[performance] pemeriksaan akses gagal");
    }
    return null;
  }
}

export const hasPerformanceAccess = async (mode: "read" | "edit" = "read") => (await getPerformanceActor(mode)) !== null;
