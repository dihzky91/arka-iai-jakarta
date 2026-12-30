import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { performanceAccess, type PerformancePeran } from "@/server/db/schema";
import { emitNotification } from "@/server/lib/notifications";

const MESSAGE: Partial<Record<PerformancePeran, string>> = {
  reviewer: "Ada penilaian kinerja yang menunggu Anda periksa.",
  mengetahui: "Ada penilaian kinerja yang menunggu pengesahan Anda.",
  penilai: "Ada penilaian kinerja yang dikembalikan reviewer.",
};

/**
 * Lonceng untuk pemegang peran berikutnya, tanpa nama pegawai dan nilai.
 * Dipanggil setelah transaksi penilaian selesai; kegagalannya tidak membatalkan penilaian.
 */
export async function notifyPerformance(peran: "penilai" | "reviewer" | "mengetahui", periodId: number, key: string) {
  try {
    await db.transaction(async (tx) => {
      const [holder] = await tx.select({ userId: performanceAccess.userId }).from(performanceAccess)
        .where(and(eq(performanceAccess.peran, peran), eq(performanceAccess.isActive, true))).limit(1);
      if (!holder) return;
      await emitNotification({
        userId: holder.userId,
        type: "system",
        title: "Penilaian Kinerja",
        message: MESSAGE[peran]!,
        entitasType: "performance",
        entitasId: String(periodId),
        eventKey: `performance:${peran}:${key}`,
      }, tx);
    });
  } catch {
    console.error("[performance] notifikasi gagal dikirim");
  }
}
