import { createHmac, timingSafeEqual } from "node:crypto";
import {
  sanitizeDownloadFileName,
  stripTimestampPrefix,
} from "@/lib/storage/file-url";

export const HOSTED_KEY_PREFIX = "hosted/";

export type HostedStorageAction = "upload" | "download" | "delete" | "stats" | "list";

const SAFE_SEGMENT_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * Validasi ketat object key untuk Hostinger storage (anti path traversal).
 * Mengembalikan key yang dinormalisasi tanpa leading/trailing slash, atau null bila tidak valid.
 */
export function sanitizeHostedObjectKey(rawKey: string): string | null {
  const normalized = rawKey.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!normalized || normalized.includes("\0")) return null;

  const segments = normalized.split("/");
  if (segments.length === 0) return null;

  for (const segment of segments) {
    if (!segment || segment === "." || segment === "..") return null;
    if (!SAFE_SEGMENT_PATTERN.test(segment)) return null;
  }

  return segments.join("/");
}

export function isHostedKey(key: string): boolean {
  return key.startsWith(HOSTED_KEY_PREFIX);
}

export function stripHostedKeyPrefix(key: string): string {
  const trimmed = key.trim().replace(/^\/+/, "");
  if (trimmed.startsWith(HOSTED_KEY_PREFIX)) {
    return trimmed.slice(HOSTED_KEY_PREFIX.length);
  }
  return trimmed;
}

export function addHostedKeyPrefix(objectKey: string): string {
  const clean = stripHostedKeyPrefix(objectKey);
  return `${HOSTED_KEY_PREFIX}${clean}`;
}

/**
 * Buat signature HMAC-SHA256 (hex) untuk komunikasi ARKA <-> Hostinger PHP Bridge.
 * Format payload harus identik dengan implementasi PHP: "{action}\n{objectKey}\n{timestampOrExp}"
 */
export function signHostedPayload(
  secret: string,
  action: HostedStorageAction,
  objectKey: string,
  timestampOrExp: number,
): string {
  return createHmac("sha256", secret)
    .update(`${action}\n${objectKey}\n${timestampOrExp}`)
    .digest("hex");
}

/**
 * Signature tambahan (backwards-compatible) untuk opsi download (attachment + nama file bersih).
 * Format: "download_opts\n{objectKey}\n{exp}\n{disposition}\n{fileName}"
 */
export function signHostedDownloadOptions(
  secret: string,
  objectKey: string,
  expiresAtUnix: number,
  disposition: "inline" | "attachment",
  fileName: string,
): string {
  return createHmac("sha256", secret)
    .update(`download_opts\n${objectKey}\n${expiresAtUnix}\n${disposition}\n${fileName}`)
    .digest("hex");
}

/**
 * Signature HMAC untuk Direct Upload dari browser langsung ke Hostinger.
 * Format: "direct_upload\n{objectKey}\n{maxBytes}\n{exp}"
 */
export function signHostedDirectUploadPayload(
  secret: string,
  objectKey: string,
  maxBytes: number,
  expiresAtUnix: number,
): string {
  return createHmac("sha256", secret)
    .update(`direct_upload\n${objectKey}\n${maxBytes}\n${expiresAtUnix}`)
    .digest("hex");
}

export function verifyHostedSignature(params: {
  secret: string;
  action: HostedStorageAction;
  objectKey: string;
  expiresAtUnix: number;
  signature: string;
  nowUnix?: number;
}): boolean {
  const { secret, action, objectKey, expiresAtUnix, signature } = params;
  const now = params.nowUnix ?? Math.floor(Date.now() / 1000);

  if (!secret || !signature || !Number.isFinite(expiresAtUnix)) return false;
  if (expiresAtUnix < now) return false;

  const expected = signHostedPayload(secret, action, objectKey, expiresAtUnix);
  const actualBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (actualBuf.length !== expectedBuf.length) return false;

  return timingSafeEqual(actualBuf, expectedBuf);
}

export function verifyHostedDirectUploadSignature(params: {
  secret: string;
  objectKey: string;
  maxBytes: number;
  expiresAtUnix: number;
  signature: string;
  nowUnix?: number;
}): boolean {
  const { secret, objectKey, maxBytes, expiresAtUnix, signature } = params;
  const now = params.nowUnix ?? Math.floor(Date.now() / 1000);

  if (!secret || !signature || !Number.isFinite(expiresAtUnix) || maxBytes <= 0) {
    return false;
  }
  if (expiresAtUnix < now) return false;

  const expected = signHostedDirectUploadPayload(secret, objectKey, maxBytes, expiresAtUnix);
  const actualBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (actualBuf.length !== expectedBuf.length) return false;

  return timingSafeEqual(actualBuf, expectedBuf);
}

export function clampSignTtlSeconds(ttlSeconds?: number): number {
  if (!ttlSeconds || !Number.isFinite(ttlSeconds)) return 60;
  return Math.min(3600, Math.max(15, Math.floor(ttlSeconds)));
}

export function buildHostedSignedDownloadUrl(params: {
  baseUrl: string;
  secret: string;
  objectKey: string;
  ttlSeconds?: number;
  nowUnix?: number;
  download?: boolean;
  fileName?: string;
}): string {
  const base = params.baseUrl.trim().replace(/\/+$/, "");
  if (!base) {
    throw new Error("HOSTED_STORAGE_BASE_URL belum dikonfigurasi.");
  }
  if (!params.secret) {
    throw new Error("HOSTED_STORAGE_SECRET belum dikonfigurasi.");
  }

  const cleanKey = sanitizeHostedObjectKey(stripHostedKeyPrefix(params.objectKey));
  if (!cleanKey) {
    throw new Error("Key file Hostinger tidak valid.");
  }

  const ttl = clampSignTtlSeconds(params.ttlSeconds);
  const now = params.nowUnix ?? Math.floor(Date.now() / 1000);
  const exp = now + ttl;
  const sig = signHostedPayload(params.secret, "download", cleanKey, exp);

  const query = new URLSearchParams({
    action: "download",
    key: cleanKey,
    exp: String(exp),
    sig,
  });

  if (params.download || params.fileName) {
    const disposition: "inline" | "attachment" = params.download ? "attachment" : "inline";
    const baseName = cleanKey.split("/").pop() || "document";
    const cleanName = sanitizeDownloadFileName(
      params.fileName ? params.fileName : stripTimestampPrefix(baseName),
    );
    const optSig = signHostedDownloadOptions(
      params.secret,
      cleanKey,
      exp,
      disposition,
      cleanName,
    );

    if (params.download) {
      query.set("download", "1");
    }
    query.set("name", cleanName);
    query.set("optsig", optSig);
  }

  return `${base}/index.php?${query.toString()}`;
}

export interface HostedDirectUploadTicket {
  uploadUrl: string;
  objectKey: string;
  key: string;
  url: string;
  maxBytes: number;
  exp: number;
  sig: string;
}

export function buildHostedDirectUploadTicket(params: {
  baseUrl: string;
  secret: string;
  objectKey: string;
  maxBytes: number;
  publicBaseUrl?: string;
  ttlSeconds?: number;
  nowUnix?: number;
}): HostedDirectUploadTicket {
  const base = params.baseUrl.trim().replace(/\/+$/, "");
  if (!base) {
    throw new Error("HOSTED_STORAGE_BASE_URL belum dikonfigurasi.");
  }
  if (!params.secret) {
    throw new Error("HOSTED_STORAGE_SECRET belum dikonfigurasi.");
  }

  const cleanKey = sanitizeHostedObjectKey(stripHostedKeyPrefix(params.objectKey));
  if (!cleanKey) {
    throw new Error("Key file Hostinger tidak valid.");
  }

  const maxBytes = Math.max(1, Math.floor(params.maxBytes));
  const ttl = clampSignTtlSeconds(params.ttlSeconds ?? 180);
  const now = params.nowUnix ?? Math.floor(Date.now() / 1000);
  const exp = now + ttl;
  const sig = signHostedDirectUploadPayload(params.secret, cleanKey, maxBytes, exp);

  const key = addHostedKeyPrefix(cleanKey);
  const publicBase = (params.publicBaseUrl ?? "/api/files").replace(/\/+$/, "");

  return {
    uploadUrl: `${base}/index.php?action=direct_upload`,
    objectKey: cleanKey,
    key,
    url: publicBase ? `${publicBase}/${key}` : key,
    maxBytes,
    exp,
    sig,
  };
}
