import { env } from "@/lib/env";
import { getStorageProvider } from "@/lib/storage";
import { isHostedKey, sanitizeHostedObjectKey } from "@/lib/storage/hosted-signing";

/**
 * Ekstrak storage key dari URL internal ARKA (/api/files/hosted/... atau /api/files/...).
 * Mengembalikan null untuk URL eksternal agar tidak sembarangan menghapus aset di luar storage.
 */
export function extractStorageKeyFromUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  const withoutQuery = trimmed.split("?")[0] ?? "";
  const publicBase = (env.STORAGE_PUBLIC_BASE_URL || "/api/files").replace(/\/+$/, "");
  const prefix = `${publicBase}/`;

  if (!withoutQuery.startsWith(prefix)) {
    return null;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(withoutQuery.slice(prefix.length));
  } catch {
    return null;
  }

  if (isHostedKey(decoded)) {
    const clean = sanitizeHostedObjectKey(decoded.slice("hosted/".length));
    return clean ? `hosted/${clean}` : null;
  }

  const cleanLocal = sanitizeHostedObjectKey(decoded);
  return cleanLocal;
}

/**
 * Hapus file lama di storage berdasarkan URL internal (best-effort, tidak melempar error
 * agar transaksi database tetap aman bila file sudah terhapus sebelumnya).
 */
export async function safeDeleteStorageByUrl(url?: string | null): Promise<boolean> {
  const key = extractStorageKeyFromUrl(url);
  if (!key) return false;

  try {
    const storage = getStorageProvider();
    await storage.delete(key);
    return true;
  } catch (error) {
    console.warn(`[storage-cleanup] Gagal menghapus file lama (${key}):`, error);
    return false;
  }
}

export async function safeDeleteStorageByUrls(urls: Array<string | null | undefined>): Promise<void> {
  const uniqueUrls = Array.from(new Set(urls.filter((u): u is string => Boolean(u && u.trim()))));
  if (uniqueUrls.length === 0) return;
  await Promise.allSettled(uniqueUrls.map((url) => safeDeleteStorageByUrl(url)));
}
