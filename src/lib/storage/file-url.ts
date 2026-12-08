/**
 * Helper URL file yang aman diimpor di komponen Client maupun Server (tanpa dependency Node.js).
 */

const LEADING_TIMESTAMP_PATTERN = /^\d{10,14}-(.+)$/;

/**
 * Menghapus prefix timestamp bawaan storage (mis. "1733290000123-SK-2026.pdf" -> "SK-2026.pdf").
 */
export function stripTimestampPrefix(fileName: string): string {
  const trimmed = fileName.trim();
  const match = LEADING_TIMESTAMP_PATTERN.exec(trimmed);
  if (match && match[1]) {
    return match[1];
  }
  return trimmed;
}

/**
 * Sanitasi nama file untuk Content-Disposition (bebas karakter kontrol, slash, dan kutip).
 */
export function sanitizeDownloadFileName(fileName: string): string {
  const cleaned = fileName
    .replace(/[\r\n\0"\\/:*?<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  return cleaned || "document";
}

/**
 * Membentuk URL preview atau download untuk file internal (/api/files/...).
 * Untuk URL eksternal (mis. Cloudinary lama), dikembalikan apa adanya.
 */
export function buildFileAccessUrl(
  url: string,
  options: { download?: boolean; fileName?: string } = {},
): string {
  if (!url) return url;
  if (!url.startsWith("/api/files/")) {
    return url;
  }

  const [pathPart, existingQuery] = url.split("?");
  const params = new URLSearchParams(existingQuery ?? "");

  if (options.download) {
    params.set("download", "1");
  }
  if (options.fileName) {
    params.set("filename", sanitizeDownloadFileName(options.fileName));
  }

  const qs = params.toString();
  return qs ? `${pathPart}?${qs}` : pathPart!;
}

const OFFICE_VIEWER_EXTENSIONS = [".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx"];

/**
 * Microsoft Office Online Viewer (`view.officeapps.live.com`) hanya dapat merender file jika:
 * 1. URL merupakan HTTPS publik eksternal (bukan path relatif atau endpoint internal `/api/files/...`
 *    yang membutuhkan cookie login / RBAC).
 * 2. Path URL berakhiran ekstensi Office yang valid (URL raw Cloudinary lama tanpa ekstensi akan
 *    ditolak Office Viewer dengan pesan "File not found").
 */
export function canUseOfficeOnlineViewer(url: string): boolean {
  if (!url || url.startsWith("/")) return false;
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.pathname.startsWith("/api/files/")
    ) {
      return false;
    }
    const lowerPath = parsed.pathname.toLowerCase();
    return OFFICE_VIEWER_EXTENSIONS.some((ext) => lowerPath.endsWith(ext));
  } catch {
    return false;
  }
}
