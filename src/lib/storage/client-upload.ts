"use client";

export interface DirectUploadResult {
  key: string;
  url: string;
  fileName: string;
  contentType: string;
  size: number;
}

interface PresignResponse {
  ok?: boolean;
  mode?: "direct" | "server";
  error?: string;
  ticket?: {
    uploadUrl: string;
    objectKey: string;
    key: string;
    url: string;
    maxBytes: number;
    exp: number;
    sig: string;
    fileName: string;
    contentType: string;
  };
}

interface HostingerDirectResponse {
  ok?: boolean;
  key?: string;
  size?: number;
  error?: string;
}

const SERVER_FALLBACK_MAX_BYTES = 3 * 1024 * 1024; // ~4 MB setelah base64 overhead (aman di Vercel 4.5 MB)

/**
 * Mencoba mengunggah file langsung dari browser ke Hostinger menggunakan HMAC Direct Upload Ticket.
 * - Jika mode storage bukan Hostinger (mis. local/cloudinary), mengembalikan null agar pemanggil memakai Server Action seperti biasa.
 * - Jika bridge Hostinger belum di-upgrade ke v2 (CORS/404) dan file <= 3 MB, otomatis fallback ke Server Action tanpa mengganggu user.
 * - Untuk file > 3 MB, melempar pesan error yang jelas.
 */
export async function tryDirectHostedUpload(params: {
  file: File;
  folder: string;
}): Promise<DirectUploadResult | null> {
  const { file, folder } = params;

  const presignRes = await fetch("/api/storage/presign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      contentType: file.type || "application/octet-stream",
      size: file.size,
      folder,
    }),
  });

  const presignData = (await presignRes.json().catch(() => ({}))) as PresignResponse;

  if (!presignRes.ok || !presignData.ok) {
    throw new Error(presignData.error || "Validasi upload gagal.");
  }

  if (presignData.mode !== "direct" || !presignData.ticket) {
    return null;
  }

  const { ticket } = presignData;
  const formData = new FormData();
  formData.set("key", ticket.objectKey);
  formData.set("maxBytes", String(ticket.maxBytes));
  formData.set("exp", String(ticket.exp));
  formData.set("sig", ticket.sig);
  formData.set("file", file, ticket.fileName);

  try {
    const uploadRes = await fetch(ticket.uploadUrl, {
      method: "POST",
      body: formData,
      mode: "cors",
    });

    const uploadData = (await uploadRes.json().catch(() => ({}))) as HostingerDirectResponse;

    if (!uploadRes.ok || !uploadData.ok) {
      // Bridge v1 belum punya action=direct_upload (404) -> fallback aman untuk file kecil
      if (uploadRes.status === 404 && file.size <= SERVER_FALLBACK_MAX_BYTES) {
        return null;
      }
      throw new Error(
        uploadData.error || `Direct upload ke Hostinger gagal (HTTP ${uploadRes.status}).`,
      );
    }

    return {
      key: ticket.key,
      url: ticket.url,
      fileName: ticket.fileName,
      contentType: ticket.contentType,
      size: uploadData.size ?? file.size,
    };
  } catch (error) {
    // Bila gagal CORS/jaringan (mis. bridge belum di-upgrade ke v2) & file kecil -> fallback ke server action
    if (error instanceof TypeError && file.size <= SERVER_FALLBACK_MAX_BYTES) {
      return null;
    }
    if (error instanceof TypeError) {
      throw new Error(
        "Direct upload ke Hostinger terblokir CORS/jaringan. Pastikan index.php Hostinger sudah v2 dan allowed_origins di config.php sudah diisi.",
      );
    }
    throw error;
  }
}
