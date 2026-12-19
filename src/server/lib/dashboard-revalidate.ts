import "server-only";

import { updateTag } from "next/cache";
import type { DashboardTag } from "@/lib/dashboard-cache-tags";

/**
 * Invalidasi cache dashboard. INTERNAL (bukan berkas "use server"): sebelumnya diekspor
 * dari statistics.ts sehingga menjadi endpoint publik tanpa autentikasi yang dapat
 * meng-expire cache dashboard sesuka klien (CP-09 R03).
 */
export function revalidateDashboardTag(tag: DashboardTag): void {
  updateTag(tag);
}
