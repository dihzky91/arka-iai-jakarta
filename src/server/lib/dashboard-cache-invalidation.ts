import { revalidateTag, updateTag } from "next/cache";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";

/**
 * Invalidasi cache agenda/project sesuai konteks eksekusi Next 16:
 * - Server Action: `updateTag` (read-your-own-writes). Hanya valid di Server Action.
 * - Route Handler / webhook: `updateTag` melempar error di luar Server Action, jadi memakai
 *   `revalidateTag(tag, { expire: 0 })` agar entri langsung kedaluwarsa.
 * Kegagalan invalidasi tidak boleh menggagalkan respons mutasi yang sudah berhasil; dicatat saja.
 */
const AGENDA_AND_PROJECT_TAGS = [DASHBOARD_TAGS.agenda, DASHBOARD_TAGS.projects] as const;

export function invalidateAgendaAndProjectsFromAction() {
  for (const tag of AGENDA_AND_PROJECT_TAGS) updateTag(tag);
}

export function invalidateAgendaAndProjectsFromRoute() {
  try {
    for (const tag of AGENDA_AND_PROJECT_TAGS) revalidateTag(tag, { expire: 0 });
  } catch (error) {
    console.error("[dashboard-cache] route invalidation failed:", error);
  }
}
