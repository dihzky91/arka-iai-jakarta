import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { pengawas, users } from "@/server/db/schema";

/**
 * Ambil nama pengawas efektif (nama akun user jika terhubung, fallback ke
 * nama manual). Dipakai agar sinkronisasi event kalender konsisten dengan
 * daftar/tabel yang memakai coalesce.
 */
export async function getEffectivePengawasNameMap(
  pengawasIds: string[],
): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(pengawasIds.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map();

  const rows = await db
    .select({
      id: pengawas.id,
      nama: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as("nama"),
    })
    .from(pengawas)
    .leftJoin(users, eq(pengawas.userId, users.id))
    .where(inArray(pengawas.id, uniqueIds));

  return new Map(rows.map((row) => [row.id, row.nama]));
}

export async function getEffectivePengawasName(
  pengawasId: string,
): Promise<string | null> {
  const map = await getEffectivePengawasNameMap([pengawasId]);
  return map.get(pengawasId) ?? null;
}
