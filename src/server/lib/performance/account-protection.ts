import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { performanceAccess } from "@/server/db/schema";

export const PROTECTED_ACCOUNT_MESSAGE =
  "Akun ini memegang akses penilaian kinerja dan dikunci dari perubahan oleh Manajemen User/Pegawai. Cabut dulu aksesnya di Penilaian Kinerja > Akses Penilaian.";

/** Pesan ramah untuk aksi admin; email, status dan undangan juga dikunci trigger 0103. */
export async function isPerformanceAccount(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ userId: performanceAccess.userId })
    .from(performanceAccess)
    .where(and(eq(performanceAccess.userId, userId), eq(performanceAccess.isActive, true)))
    .limit(1);
  return Boolean(row);
}
