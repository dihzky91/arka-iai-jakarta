"use client";

export interface DirectUploadResult {
  key: string;
  url: string;
  fileName: string;
  contentType: string;
  size: number;
  /** Diisi endpoint yang perlu konfirmasi setelah upload. */
  token?: string;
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
    token?: string;
  };
}

interface HostingerDirectResponse {
  ok?: boolean;
  key?: string;
  size?: number;
  error?: string;
}

const SERVER_FALLBACK_MAX_BYTES = 3 * 1024 * 1024; // ~4 MB setelah base64 overhead (aman di Vercel 4.5 MB)

function postFormDataWithProgress(
  url: string,
  formData: FormData,
  onProgress?: (percent: number) => void,
  timeoutMs = 120_000,
): Promise<{ status: number; bodyText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.timeout = timeoutMs;

    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          const pct = Math.min(100, Math.max(0, Math.round((event.loaded / event.total) * 100)));
          onProgress(pct);
        }
      };
    }

    xhr.onload = () => {
      onProgress?.(100);
      resolve({ status: xhr.status, bodyText: xhr.responseText || "" });
    };

    xhr.onerror = () => {
      reject(new TypeError("Network or CORS error during direct upload"));
    };

    xhr.ontimeout = () => {
      reject(new Error("Upload ke Hostinger timeout. Periksa koneksi internet Anda."));
    };

    xhr.send(formData);
  });
}

/**
 * Mencoba mengunggah file langsung dari browser ke Hostinger menggunakan HMAC Direct Upload Ticket.
 * - Mendukung real-time progress callback (0..100%) melalui XMLHttpRequest.
 * - Jika mode storage bukan Hostinger (mis. local/cloudinary), mengembalikan null agar pemanggil memakai Server Action seperti biasa.
 * - Jika bridge Hostinger belum di-upgrade ke v2 (CORS/404) dan file <= 3 MB, otomatis fallback ke Server Action tanpa mengganggu user.
 * - Untuk file > 3 MB, melempar pesan error yang jelas.
 */
export async function tryDirectHostedUpload(params: {
  file: File;
  folder: string;
  presignEndpoint?: string;
  extraBody?: Record<string, unknown>;
  onProgress?: (percent: number) => void;
  timeoutMs?: number;
}): Promise<DirectUploadResult | null> {
  const {
    file,
    folder,
    presignEndpoint = "/api/storage/presign",
    extraBody,
    onProgress,
    timeoutMs,
  } = params;

  const presignRes = await fetch(presignEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      contentType: file.type || "application/octet-stream",
      size: file.size,
      folder,
      ...(extraBody ?? {}),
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

  onProgress?.(0);

  try {
    const { status, bodyText } = await postFormDataWithProgress(
      ticket.uploadUrl,
      formData,
      onProgress,
      timeoutMs,
    );

    let uploadData: HostingerDirectResponse = {};
    try {
      uploadData = bodyText ? (JSON.parse(bodyText) as HostingerDirectResponse) : {};
    } catch {
      uploadData = { error: bodyText.slice(0, 200) };
    }

    if (status < 200 || status >= 300 || !uploadData.ok) {
      // Bridge v1 belum punya action=direct_upload (404) -> fallback aman untuk file kecil
      if (status === 404 && file.size <= SERVER_FALLBACK_MAX_BYTES) {
        return null;
      }
      throw new Error(
        uploadData.error || `Direct upload ke Hostinger gagal (HTTP ${status}).`,
      );
    }

    return {
      key: ticket.key,
      url: ticket.url,
      fileName: ticket.fileName,
      contentType: ticket.contentType,
      size: uploadData.size ?? file.size,
      token: ticket.token,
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
