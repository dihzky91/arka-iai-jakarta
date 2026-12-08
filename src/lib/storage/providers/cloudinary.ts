import { env } from "@/lib/env";
import path from "node:path";
import { deleteFile, uploadFile } from "@/lib/cloudinary";
import type {
  StorageProvider,
  StorageUploadInput,
  StorageUploadResult,
} from "@/lib/storage/types";
import {
  prependStoragePrefix,
  sanitizeFileName,
} from "@/lib/storage/utils";

function getDataUrl(body: Buffer | Uint8Array | string, contentType?: string) {
  if (typeof body === "string" && body.startsWith("data:")) {
    return body;
  }

  const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const mime = contentType || "application/octet-stream";
  return `data:${mime};base64,${buffer.toString("base64")}`;
}

const CLOUDINARY_AUTO_EXTENSION_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".svg",
  ".ico",
  ".bmp",
  ".avif",
  ".pdf",
  ".mp4",
  ".mov",
  ".webm",
  ".mp3",
  ".wav",
]);

/**
 * Menentukan public_id & resource_type untuk Cloudinary.
 * - Untuk image/video/audio/PDF, Cloudinary otomatis menambahkan ekstensi ke URL,
 *   sehingga ekstensi dibuang dari public_id agar tidak dobel (mis. .pdf.pdf).
 * - Untuk dokumen non-gambar (mis. .docx, .doc, .xlsx, .pptx, .zip), Cloudinary
 *   menyimpannya sebagai "raw" tanpa menambahkan ekstensi otomatis — sehingga
 *   ekstensi wajib dipertahankan di dalam public_id.
 */
export function resolveCloudinaryUploadParams(input: {
  fileName: string;
  contentType?: string;
  publicId?: string;
  timestamp?: number;
}): { safeFileName: string; publicId: string; resourceType: "auto" | "raw" } {
  const safeFileName = sanitizeFileName(input.fileName);
  const extension = path.extname(safeFileName).toLowerCase();
  const baseName = extension
    ? safeFileName.slice(0, -extension.length)
    : safeFileName;
  const mime = (input.contentType ?? "").trim().toLowerCase();

  const isAutoExtensionType =
    mime.startsWith("image/") ||
    mime.startsWith("video/") ||
    mime.startsWith("audio/") ||
    mime === "application/pdf" ||
    (!mime && CLOUDINARY_AUTO_EXTENSION_EXTENSIONS.has(extension));

  const ts = input.timestamp ?? Date.now();

  if (isAutoExtensionType) {
    return {
      safeFileName,
      publicId: input.publicId ?? `${ts}-${baseName}`,
      resourceType: "auto",
    };
  }

  const rawPublicId = input.publicId
    ? extension && !input.publicId.toLowerCase().endsWith(extension)
      ? `${input.publicId}${extension}`
      : input.publicId
    : `${ts}-${safeFileName}`;

  return {
    safeFileName,
    publicId: rawPublicId,
    resourceType: "raw",
  };
}

export class CloudinaryStorageProvider implements StorageProvider {
  kind = "cloudinary" as const;

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    const { safeFileName, publicId, resourceType } = resolveCloudinaryUploadParams({
      fileName: input.fileName,
      contentType: input.contentType,
      publicId: input.publicId,
    });
    const scopedFolder = prependStoragePrefix(
      env.STORAGE_ENV_PREFIX,
      input.folder ?? "manajemen-surat",
    );

    const uploaded = await uploadFile(getDataUrl(input.body, input.contentType), {
      folder: scopedFolder,
      publicId,
      resourceType,
    });

    return {
      provider: this.kind,
      key: uploaded.public_id,
      url: uploaded.secure_url,
      fileName: safeFileName,
      contentType: input.contentType,
      size: uploaded.bytes,
    };
  }

  async delete(key: string): Promise<void> {
    await deleteFile(key);
  }

  getPublicUrl(key: string): string {
    return key;
  }
}
