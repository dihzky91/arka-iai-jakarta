import { env } from "@/lib/env";
import { isHostedKey } from "@/lib/storage/hosted-signing";
import { CloudinaryStorageProvider } from "@/lib/storage/providers/cloudinary";
import { HostedStorageProvider } from "@/lib/storage/providers/hosted";
import type {
  StorageProvider,
  StorageUploadInput,
  StorageUploadResult,
} from "@/lib/storage/types";
import { sanitizePathSegment } from "@/lib/storage/utils";

export const DEFAULT_HYBRID_CLOUDINARY_FOLDERS = [
  "system-identity",
  "avatars",
  "certificate-templates",
] as const;

export function parseHybridCloudinaryFolders(raw?: string): string[] {
  const source = raw?.trim() || env.STORAGE_HYBRID_CLOUDINARY_FOLDERS;
  const items = source
    .split(",")
    .map((item) => sanitizePathSegment(item).split("/")[0]?.toLowerCase() ?? "")
    .filter(Boolean);

  return items.length > 0
    ? Array.from(new Set(items))
    : [...DEFAULT_HYBRID_CLOUDINARY_FOLDERS];
}

export interface HybridStorageProviderConfig {
  cloudinary?: StorageProvider;
  hosted?: StorageProvider;
  cloudinaryFolders?: string[];
}

/**
 * HybridStorageProvider merutekan upload berdasarkan kategori folder:
 * - Folder gambar/aset publik (default: system-identity, avatars, certificate-templates) -> Cloudinary
 * - Folder dokumen arsip & privat (surat-masuk, surat-keluar, honorarium, tft, projects, announcements, dll.) -> Hostinger
 *
 * Untuk delete() dan getPublicUrl():
 * - Key berawalan "hosted/" dirutekan ke Hostinger
 * - Key lainnya (termasuk file lama Cloudinary) dirutekan ke Cloudinary
 */
export class HybridStorageProvider implements StorageProvider {
  kind = "hybrid" as const;

  private readonly cloudinary: StorageProvider;
  private readonly hosted: StorageProvider;
  private readonly cloudinaryFolderSet: Set<string>;

  constructor(config: HybridStorageProviderConfig = {}) {
    this.cloudinary = config.cloudinary ?? new CloudinaryStorageProvider();
    this.hosted = config.hosted ?? new HostedStorageProvider();
    const folders = config.cloudinaryFolders ?? parseHybridCloudinaryFolders();
    this.cloudinaryFolderSet = new Set(folders.map((f) => f.toLowerCase()));
  }

  resolveUploadTarget(input: Pick<StorageUploadInput, "folder">): "cloudinary" | "hosted" {
    const safeFolder = sanitizePathSegment(input.folder ?? "");
    const topFolder = safeFolder.split("/")[0]?.toLowerCase() ?? "";
    if (topFolder && this.cloudinaryFolderSet.has(topFolder)) {
      return "cloudinary";
    }
    return "hosted";
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    const target = this.resolveUploadTarget(input);
    if (target === "cloudinary") {
      return this.cloudinary.upload(input);
    }
    return this.hosted.upload(input);
  }

  async delete(key: string): Promise<void> {
    if (isHostedKey(key)) {
      await this.hosted.delete(key);
      return;
    }
    await this.cloudinary.delete(key);
  }

  getPublicUrl(key: string): string {
    if (isHostedKey(key)) {
      return this.hosted.getPublicUrl(key);
    }
    return this.cloudinary.getPublicUrl(key);
  }
}
