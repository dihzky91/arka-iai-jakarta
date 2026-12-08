"use client";

import { buildFileAccessUrl, sanitizeDownloadFileName } from "@/lib/storage/file-url";

/**
 * Mengunduh file dengan nama dan ekstensi asli (`fileName`).
 * - Untuk URL internal `/api/files/...`: langsung memicu download lewat endpoint internal
 *   dengan parameter `download=1&filename=...` agar server mengirim Content-Disposition bersih.
 * - Untuk URL eksternal (mis. Cloudinary lama yang tidak menyertakan ekstensi di URL):
 *   browser mengabaikan atribut HTML `download` pada lintas domain, sehingga file diambil
 *   melalui fetch -> Blob (same-origin object URL) agar nama & ekstensi asli selalu terjaga.
 */
export async function downloadFileWithName(
  fileUrl: string,
  fileName: string,
): Promise<void> {
  if (!fileUrl) return;

  const cleanName = sanitizeDownloadFileName(fileName);

  if (fileUrl.startsWith("/api/files/")) {
    const accessUrl = buildFileAccessUrl(fileUrl, {
      download: true,
      fileName: cleanName,
    });
    const link = document.createElement("a");
    link.href = accessUrl;
    link.download = cleanName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return;
  }

  try {
    const response = await fetch(fileUrl);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = cleanName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
  } catch {
    // Fallback terakhir bila server eksternal memblokir CORS fetch
    window.open(fileUrl, "_blank", "noopener,noreferrer");
  }
}
