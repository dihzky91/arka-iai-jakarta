import path from "node:path";
import { env } from "@/lib/env";
import {
  addHostedKeyPrefix,
  buildHostedDirectUploadTicket,
  buildHostedSignedDownloadUrl,
  sanitizeHostedObjectKey,
  signHostedPayload,
  stripHostedKeyPrefix,
  type HostedDirectUploadTicket,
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

export interface HostedStorageFolderStat {
  name: string;
  files: number;
  bytes: number;
}

export interface HostedStorageObjectEntry {
  key: string;
  size: number;
  mtime: number;
}

export interface HostedStorageStats {
  totalFiles: number;
  totalBytes: number;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  folders: HostedStorageFolderStat[];
  latencyMs: number;
  bridgeVersion?: string;
}

export interface HostedStorageHealth {
  ok: boolean;
  service?: string;
  latencyMs: number;
  bridgeVersion?: string;
  error?: string;
}

interface BridgeResponse {
  ok?: boolean;
  key?: string;
  size?: number;
  error?: string;
  service?: string;
  version?: string;
  totalFiles?: number;
  totalBytes?: number;
  diskFreeBytes?: number | null;
  diskTotalBytes?: number | null;
  folders?: HostedStorageFolderStat[];
  objects?: HostedStorageObjectEntry[];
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

  private buildObjectKey(
    input: Pick<StorageUploadInput, "folder" | "publicId">,
    safeFileName: string,
  ): string {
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

  createDirectUploadTicket(input: {
    fileName: string;
    folder?: string;
    publicId?: string;
    maxBytes: number;
    ttlSeconds?: number;
  }): HostedDirectUploadTicket & { fileName: string } {
    this.assertConfigured();
    const safeFileName = sanitizeFileName(input.fileName);
    const objectKey = this.buildObjectKey(
      { folder: input.folder, publicId: input.publicId },
      safeFileName,
    );

    const ticket = buildHostedDirectUploadTicket({
      baseUrl: this.baseUrl,
      secret: this.secret,
      objectKey,
      maxBytes: input.maxBytes,
      publicBaseUrl: this.publicBaseUrl,
      ttlSeconds: input.ttlSeconds ?? 180,
    });

    return {
      ...ticket,
      fileName: safeFileName,
    };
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

  async checkHealth(): Promise<HostedStorageHealth> {
    if (!this.baseUrl) {
      return {
        ok: false,
        latencyMs: 0,
        error: "HOSTED_STORAGE_BASE_URL belum dikonfigurasi.",
      };
    }

    const start = Date.now();
    try {
      const response = await this.fetchFn(`${this.baseUrl}/index.php?action=health`, {
        method: "GET",
        signal: AbortSignal.timeout(10_000),
      });
      const latencyMs = Date.now() - start;
      const parsed = await this.parseBridgeResponse(response);
      if (!response.ok || !parsed.ok) {
        return {
          ok: false,
          latencyMs,
          error: parsed.error || `HTTP ${response.status}`,
        };
      }
      return {
        ok: true,
        service: parsed.service,
        bridgeVersion: parsed.version,
        latencyMs,
      };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: error instanceof Error ? error.message : "Gagal menghubungi bridge Hostinger.",
      };
    }
  }

  async getStats(): Promise<HostedStorageStats> {
    this.assertConfigured();

    const start = Date.now();
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signHostedPayload(this.secret, "stats", "*", timestamp);

    const response = await this.fetchFn(`${this.baseUrl}/index.php?action=stats`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Storage-Timestamp": String(timestamp),
        "X-Storage-Signature": signature,
      },
      body: JSON.stringify({ prefix: this.envPrefix }),
      signal: AbortSignal.timeout(15_000),
    });

    const latencyMs = Date.now() - start;
    const parsed = await this.parseBridgeResponse(response);

    if (!response.ok || !parsed.ok) {
      throw new Error(
        response.status === 404
          ? "Endpoint statistik (?action=stats) belum tersedia di Hostinger. Perbarui index.php ke v2."
          : `Gagal mengambil statistik Hostinger (HTTP ${response.status}): ${parsed.error || "Unknown error"}`,
      );
    }

    return {
      totalFiles: Number(parsed.totalFiles ?? 0),
      totalBytes: Number(parsed.totalBytes ?? 0),
      diskFreeBytes:
        typeof parsed.diskFreeBytes === "number" ? parsed.diskFreeBytes : null,
      diskTotalBytes:
        typeof parsed.diskTotalBytes === "number" ? parsed.diskTotalBytes : null,
      folders: Array.isArray(parsed.folders) ? parsed.folders : [],
      latencyMs,
      bridgeVersion: parsed.version,
    };
  }

  async listObjects(): Promise<HostedStorageObjectEntry[]> {
    this.assertConfigured();

    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signHostedPayload(this.secret, "list", "*", timestamp);

    const response = await this.fetchFn(`${this.baseUrl}/index.php?action=list`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Storage-Timestamp": String(timestamp),
        "X-Storage-Signature": signature,
      },
      body: JSON.stringify({ prefix: this.envPrefix }),
      signal: AbortSignal.timeout(20_000),
    });

    const parsed = await this.parseBridgeResponse(response);
    if (!response.ok || !parsed.ok) {
      throw new Error(
        response.status === 404
          ? "Endpoint daftar file (?action=list) belum tersedia di Hostinger. Perbarui index.php ke v2.1."
          : `Gagal mengambil daftar file Hostinger (HTTP ${response.status}): ${parsed.error || "Unknown error"}`,
      );
    }

    return Array.isArray(parsed.objects) ? parsed.objects : [];
  }

  getPublicUrl(key: string): string {
    const objectKey = buildStorageKey([stripHostedKeyPrefix(key)]);
    const prefixed = addHostedKeyPrefix(objectKey);
    if (!this.publicBaseUrl) {
      return prefixed;
    }
    return `${this.publicBaseUrl}/${prefixed}`;
  }

  getSignedDownloadUrl(
    key: string,
    options?: { ttlSeconds?: number; download?: boolean; fileName?: string },
  ): string {
    this.assertConfigured();
    return buildHostedSignedDownloadUrl({
      baseUrl: this.baseUrl,
      secret: this.secret,
      objectKey: key,
      ttlSeconds: options?.ttlSeconds ?? this.signTtlSeconds,
      download: options?.download,
      fileName: options?.fileName,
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
