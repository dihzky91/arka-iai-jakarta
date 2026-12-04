import { env } from "@/lib/env";
import { CloudinaryStorageProvider } from "@/lib/storage/providers/cloudinary";
import { HostedStorageProvider } from "@/lib/storage/providers/hosted";
import { HybridStorageProvider } from "@/lib/storage/providers/hybrid";
import { LocalStorageProvider } from "@/lib/storage/providers/local";
import type { StorageProvider, StorageProviderKind } from "@/lib/storage/types";

let storageProvider: StorageProvider | null = null;

export function parseStorageProviderKind(raw?: string): StorageProviderKind {
  const normalized = (raw ?? env.STORAGE_PROVIDER).trim().toLowerCase();
  if (
    normalized === "cloudinary" ||
    normalized === "hosted" ||
    normalized === "hybrid" ||
    normalized === "local"
  ) {
    return normalized;
  }
  return "local";
}

function resolveProvider(kind: StorageProviderKind): StorageProvider {
  switch (kind) {
    case "cloudinary":
      return new CloudinaryStorageProvider();
    case "hosted":
      return new HostedStorageProvider();
    case "hybrid":
      return new HybridStorageProvider();
    case "local":
      if (process.env.NODE_ENV === "production") {
        throw new Error(
          "[storage] FATAL: LocalStorageProvider tidak boleh dipakai di production. " +
            "File akan hilang di serverless/ephemeral environment. " +
            'Set STORAGE_PROVIDER ke "cloudinary", "hosted", atau "hybrid".',
        );
      }
      return new LocalStorageProvider();
    default:
      if (process.env.NODE_ENV === "production") {
        throw new Error(
          `[storage] FATAL: STORAGE_PROVIDER="${kind}" tidak dikenali. ` +
            'Gunakan "cloudinary", "hosted", atau "hybrid" untuk production.',
        );
      }
      return new LocalStorageProvider();
  }
}

export function getStorageProvider(): StorageProvider {
  if (storageProvider) return storageProvider;

  const kind = parseStorageProviderKind();
  storageProvider = resolveProvider(kind);
  return storageProvider;
}

export function resetStorageProviderCache(): void {
  storageProvider = null;
}

export * from "@/lib/storage/types";
