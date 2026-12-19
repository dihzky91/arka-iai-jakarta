"use server";

import { revalidatePath } from "next/cache";
import { revalidateDashboardTag } from "@/server/lib/dashboard-revalidate";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";

/**
 * Revalidate all honorarium-related paths.
 * Call this after any batch mutation to ensure UI consistency.
 */
export async function revalidateHonorariumPaths(batchId?: string) {
  revalidatePath("/keuangan/honorarium/pengajuan");
  revalidatePath("/keuangan");
  revalidatePath("/keuangan/honorarium");

  if (batchId) {
    revalidatePath(`/keuangan/honorarium/${batchId}`);
    revalidatePath(`/keuangan/honorarium/pengajuan/${batchId}`);
    revalidatePath(`/jadwal-otomatis/honorarium/${batchId}`);
  }

  await revalidateDashboardTag(DASHBOARD_TAGS.keuangan);
}
