import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { pengawas, users } from "@/server/db/schema";

export type EffectivePengawasInfo = {
  nama: string;
  userId: string | null;
};

/**
 * Ambil nama efektif & userId pengawas (nama akun user jika terhubung,
 * fallback ke nama manual). Dipakai untuk sinkronisasi event kalender
 * dan pengiriman notifikasi.
 */
export async function getEffectivePengawasInfoMap(
  pengawasIds: string[],
): Promise<Map<string, EffectivePengawasInfo>> {
  const uniqueIds = [...new Set(pengawasIds.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map();

  const rows = await db
    .select({
      id: pengawas.id,
      nama: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as("nama"),
      userId: pengawas.userId,
    })
    .from(pengawas)
    .leftJoin(users, eq(pengawas.userId, users.id))
    .where(inArray(pengawas.id, uniqueIds));

  return new Map(
    rows.map((row) => [row.id, { nama: row.nama, userId: row.userId }]),
  );
}

export async function getEffectivePengawasInfo(
  pengawasId: string,
): Promise<EffectivePengawasInfo | null> {
  const map = await getEffectivePengawasInfoMap([pengawasId]);
  return map.get(pengawasId) ?? null;
}

/**
 * Ambil nama pengawas efektif (nama akun user jika terhubung, fallback ke
 * nama manual). Dipakai agar sinkronisasi event kalender konsisten dengan
 * daftar/tabel yang memakai coalesce.
 */
export async function getEffectivePengawasNameMap(
  pengawasIds: string[],
): Promise<Map<string, string>> {
  const infoMap = await getEffectivePengawasInfoMap(pengawasIds);
  return new Map([...infoMap.entries()].map(([id, info]) => [id, info.nama]));
}

export async function getEffectivePengawasName(
  pengawasId: string,
): Promise<string | null> {
  const info = await getEffectivePengawasInfo(pengawasId);
  return info?.nama ?? null;
}
