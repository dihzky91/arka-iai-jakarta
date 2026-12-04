import path from "node:path";
import { env } from "@/lib/env";
import {
  addHostedKeyPrefix,
  buildHostedSignedDownloadUrl,
  sanitizeHostedObjectKey,
  signHostedPayload,
  stripHostedKeyPrefix,
} from "@/lib/storage/hosted-signing";
import type {
  StorageProvider,
  StorageUploadInput,
  StorageUploadResult,
} from "@/lib/storage/types";
import {
  buildStorageKey,
  ensureBuffer,
  prependStoragePrefix,
  sanitizeFileName,
  sanitizePathSegment,
} from "@/lib/storage/utils";

export interface HostedStorageProviderConfig {
  baseUrl?: string;
  secret?: string;
  publicBaseUrl?: string;
  envPrefix?: string;
  signTtlSeconds?: number;
  fetchImpl?: typeof fetch;
}

interface BridgeResponse {
  ok?: boolean;
  key?: string;
  size?: number;
  error?: string;
}

export class HostedStorageProvider implements StorageProvider {
  kind = "hosted" as const;
  private readonly config: HostedStorageProviderConfig;

  constructor(config: HostedStorageProviderConfig = {}) {
    this.config = config;
  }

  private get baseUrl(): string {
    return (this.config.baseUrl ?? env.HOSTED_STORAGE_BASE_URL).replace(/\/+$/, "");
  }

  private get secret(): string {
    return this.config.secret ?? env.HOSTED_STORAGE_SECRET;
  }

  private get publicBaseUrl(): string {
    return (this.config.publicBaseUrl ?? env.STORAGE_PUBLIC_BASE_URL ?? "/api/files").replace(
      /\/+$/,
      "",
    );
  }

  private get envPrefix(): string {
    return this.config.envPrefix ?? env.STORAGE_ENV_PREFIX;
  }

  private get signTtlSeconds(): number {
    return this.config.signTtlSeconds ?? env.HOSTED_STORAGE_SIGN_TTL_SECONDS;
  }

  private get fetchFn(): typeof fetch {
    return this.config.fetchImpl ?? fetch;
  }

  private assertConfigured() {
    if (!this.baseUrl) {
      throw new Error(
        "HOSTED_STORAGE_BASE_URL belum dikonfigurasi. Isi URL subdomain PHP bridge Hostinger di environment.",
      );
    }
    if (!this.secret) {
      throw new Error(
        "HOSTED_STORAGE_SECRET belum dikonfigurasi. Isi secret key bersama antara ARKA dan Hostinger.",
      );
    }
  }

  private buildObjectKey(input: StorageUploadInput, safeFileName: string): string {
    const safeFolder = prependStoragePrefix(
      this.envPrefix,
      input.folder ? sanitizePathSegment(input.folder) : "",
    );

    let targetFileName: string;
    if (input.publicId) {
      const safePublicId = sanitizePathSegment(input.publicId).replace(/\//g, "-");
      const ext = path.extname(safeFileName);
      targetFileName =
        ext && !safePublicId.toLowerCase().endsWith(ext.toLowerCase())
          ? `${safePublicId}${ext}`
          : safePublicId;
    } else {
      targetFileName = `${Date.now()}-${safeFileName}`;
    }

    const rawKey = buildStorageKey([safeFolder, targetFileName].filter(Boolean));
    const validated = sanitizeHostedObjectKey(rawKey);
    if (!validated) {
      throw new Error("Gagal membentuk path penyimpanan Hostinger yang valid.");
    }
    return validated;
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    this.assertConfigured();

    const safeFileName = sanitizeFileName(input.fileName);
    const objectKey = this.buildObjectKey(input, safeFileName);
    const fileBuffer = ensureBuffer(input.body);
    const contentType = input.contentType || "application/octet-stream";

    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signHostedPayload(this.secret, "upload", objectKey, timestamp);

    const formData = new FormData();
    formData.set("key", objectKey);
    formData.set("contentType", contentType);
    formData.set(
      "file",
      new Blob([new Uint8Array(fileBuffer)], { type: contentType }),
      safeFileName,
    );

    const response = await this.fetchFn(`${this.baseUrl}/index.php?action=upload`, {
      method: "POST",
      headers: {
        "X-Storage-Timestamp": String(timestamp),
        "X-Storage-Signature": signature,
      },
      body: formData,
      signal: AbortSignal.timeout(30_000),
    });

    const parsed = await this.parseBridgeResponse(response);
    if (!response.ok || !parsed.ok) {
      throw new Error(
        `Upload ke Hostinger gagal (HTTP ${response.status}): ${parsed.error || "Unknown error"}`,
      );
    }

    const prefixedKey = addHostedKeyPrefix(objectKey);

    return {
      provider: this.kind,
      key: prefixedKey,
      url: this.getPublicUrl(prefixedKey),
      fileName: safeFileName,
      contentType: input.contentType,
      size: parsed.size ?? fileBuffer.byteLength,
    };
  }

  async delete(key: string): Promise<void> {
    this.assertConfigured();

    const objectKey = sanitizeHostedObjectKey(stripHostedKeyPrefix(key));
    if (!objectKey) {
      throw new Error("Key file Hostinger untuk dihapus tidak valid.");
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signHostedPayload(this.secret, "delete", objectKey, timestamp);

    const response = await this.fetchFn(`${this.baseUrl}/index.php?action=delete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Storage-Timestamp": String(timestamp),
        "X-Storage-Signature": signature,
      },
      body: JSON.stringify({ key: objectKey }),
      signal: AbortSignal.timeout(15_000),
    });

    if (response.status === 404) {
      return;
    }

    const parsed = await this.parseBridgeResponse(response);
    if (!response.ok || !parsed.ok) {
      throw new Error(
        `Hapus file di Hostinger gagal (HTTP ${response.status}): ${parsed.error || "Unknown error"}`,
      );
    }
  }

  getPublicUrl(key: string): string {
    const objectKey = buildStorageKey([stripHostedKeyPrefix(key)]);
    const prefixed = addHostedKeyPrefix(objectKey);
    if (!this.publicBaseUrl) {
      return prefixed;
    }
    return `${this.publicBaseUrl}/${prefixed}`;
  }

  getSignedDownloadUrl(key: string, ttlSeconds?: number): string {
    this.assertConfigured();
    return buildHostedSignedDownloadUrl({
      baseUrl: this.baseUrl,
      secret: this.secret,
      objectKey: key,
      ttlSeconds: ttlSeconds ?? this.signTtlSeconds,
    });
  }

  private async parseBridgeResponse(response: Response): Promise<BridgeResponse> {
    const text = await response.text();
    if (!text) return {};
    try {
      return JSON.parse(text) as BridgeResponse;
    } catch {
      return { error: text.slice(0, 200) };
    }
  }
}
