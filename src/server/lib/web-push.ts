import "server-only";

import crypto from "node:crypto";
import { isIP } from "node:net";
import { sendNotification } from "web-push";

export const DEFAULT_ALLOWED_PUSH_ORIGINS = [
  "https://fcm.googleapis.com",
  "https://updates.push.services.mozilla.com",
  "https://web.push.apple.com",
  "https://*.push.apple.com",
  "https://*.notify.windows.com",
] as const;

export const MAX_PUSH_ENDPOINT_LENGTH = 2048;
export const MAX_PUSH_KEY_LENGTH = 256;
export const MAX_PUSH_AUTH_LENGTH = 128;

export interface VapidKeySet {
  keyId: string;
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface WebPushConfig {
  current: VapidKeySet | null;
  previous: VapidKeySet | null;
  allowedOrigins: string[];
}

export interface GenericPushPayload {
  v: 1;
  eventId: string;
  bindingId: string;
  occurredAt: string;
  expiresAt: string | null;
  title: "ARKA";
  body: "Anda memiliki notifikasi baru";
  url: string;
}

export type PushSendOutcome =
  | { outcome: "accepted"; statusCode: number }
  | { outcome: "invalid_device"; statusCode: number; errorCode: string }
  | { outcome: "provider_config_error"; statusCode: number; errorCode: string }
  | {
      outcome: "retry";
      statusCode: number;
      errorCode: string;
      retryAfterSeconds?: number;
    }
  | { outcome: "retry_pre_send"; errorCode: string }
  | { outcome: "unknown"; statusCode?: number; errorCode: string };

export interface PushTransportSender {
  sendNotification(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options: {
      vapidDetails: { subject: string; publicKey: string; privateKey: string };
      TTL: number;
      timeout: number;
    },
  ): Promise<{ statusCode: number }>;
}

const defaultTransportSender: PushTransportSender = {
  async sendNotification(subscription, payload, options) {
    const result = await sendNotification(subscription, payload, {
      vapidDetails: options.vapidDetails,
      TTL: options.TTL,
      timeout: options.timeout,
    });
    return { statusCode: result.statusCode };
  },
};

function readTrimmedEnv(key: string): string {
  return (process.env[key] ?? "").trim();
}

function isValidVapidSubject(subject: string): boolean {
  return subject.startsWith("mailto:") || subject.startsWith("https://");
}

function isValidBase64Url(value: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(value);
}

function decodeBase64Url(value: string): Buffer | null {
  if (!isValidBase64Url(value)) return null;
  try {
    return Buffer.from(value, "base64url");
  } catch {
    return null;
  }
}

export function parseAllowedPushOrigins(raw?: string): string[] {
  const source = raw ?? readTrimmedEnv("WEB_PUSH_ALLOWED_ORIGINS");
  if (!source) {
    return [...DEFAULT_ALLOWED_PUSH_ORIGINS];
  }
  return source
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function getWebPushConfig(): WebPushConfig {
  const publicKey = readTrimmedEnv("WEB_PUSH_VAPID_PUBLIC_KEY");
  const privateKey = readTrimmedEnv("WEB_PUSH_VAPID_PRIVATE_KEY");
  const subject = readTrimmedEnv("WEB_PUSH_VAPID_SUBJECT");
  const keyId = readTrimmedEnv("WEB_PUSH_VAPID_KEY_ID");

  const current: VapidKeySet | null =
    publicKey &&
    privateKey &&
    subject &&
    keyId &&
    isValidVapidSubject(subject) &&
    isValidBase64Url(publicKey) &&
    isValidBase64Url(privateKey)
      ? { keyId, publicKey, privateKey, subject }
      : null;

  const prevPublicKey = readTrimmedEnv("WEB_PUSH_VAPID_PREVIOUS_PUBLIC_KEY");
  const prevPrivateKey = readTrimmedEnv("WEB_PUSH_VAPID_PREVIOUS_PRIVATE_KEY");
  const prevSubject = readTrimmedEnv("WEB_PUSH_VAPID_PREVIOUS_SUBJECT") || subject;
  const prevKeyId = readTrimmedEnv("WEB_PUSH_VAPID_PREVIOUS_KEY_ID");

  const previous: VapidKeySet | null =
    prevPublicKey &&
    prevPrivateKey &&
    prevSubject &&
    prevKeyId &&
    isValidVapidSubject(prevSubject) &&
    isValidBase64Url(prevPublicKey) &&
    isValidBase64Url(prevPrivateKey)
      ? {
          keyId: prevKeyId,
          publicKey: prevPublicKey,
          privateKey: prevPrivateKey,
          subject: prevSubject,
        }
      : null;

  return {
    current,
    previous,
    allowedOrigins: parseAllowedPushOrigins(),
  };
}

export function isWebPushConfigured(): boolean {
  return getWebPushConfig().current !== null;
}

export function getVapidKeySetById(keyId: string): VapidKeySet | null {
  const config = getWebPushConfig();
  if (config.current && config.current.keyId === keyId) {
    return config.current;
  }
  if (config.previous && config.previous.keyId === keyId) {
    return config.previous;
  }
  return null;
}

export function hashPushEndpoint(endpoint: string): string {
  return crypto.createHash("sha256").update(endpoint).digest("hex");
}

function isDisallowedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  const stripped =
    lower.startsWith("[") && lower.endsWith("]")
      ? lower.slice(1, -1)
      : lower;

  if (!stripped) return true;
  if (isIP(stripped) !== 0) return true;
  if (
    stripped === "localhost" ||
    stripped.endsWith(".localhost") ||
    stripped.endsWith(".local") ||
    stripped.endsWith(".internal") ||
    stripped.endsWith(".home.arpa")
  ) {
    return true;
  }
  return false;
}

function matchesAllowedOriginPattern(url: URL, pattern: string): boolean {
  const normalizedPattern = pattern.trim().toLowerCase();
  if (!normalizedPattern.startsWith("https://")) return false;

  const rest = normalizedPattern.slice("https://".length);
  if (rest.includes("/") || rest.includes("@")) return false;

  const [patternHostRaw, patternPortRaw] = rest.split(":");
  const patternHost = patternHostRaw ?? "";
  const patternPort = patternPortRaw ?? "";
  const urlPort = url.port ?? "";

  if (patternPort !== urlPort) return false;

  const urlHost = url.hostname.toLowerCase();
  if (patternHost.startsWith("*.")) {
    const suffix = patternHost.slice(1); // ".push.apple.com"
    return urlHost.length > suffix.length && urlHost.endsWith(suffix);
  }

  return urlHost === patternHost;
}

export function validatePushEndpoint(
  endpoint: string,
  allowedOrigins?: readonly string[],
): { ok: true; normalizedEndpoint: string } | { ok: false; error: string } {
  const trimmed = endpoint.trim();
  if (!trimmed || trimmed.length > MAX_PUSH_ENDPOINT_LENGTH) {
    return { ok: false, error: "Endpoint push tidak valid atau melebihi batas panjang." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Format URL endpoint push tidak valid." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Endpoint push wajib menggunakan HTTPS." };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "Endpoint push tidak boleh memuat kredensial URL." };
  }

  if (isDisallowedHostname(parsed.hostname)) {
    return { ok: false, error: "Endpoint push tidak boleh mengarah ke IP atau host lokal." };
  }

  const allowlist = allowedOrigins ?? getWebPushConfig().allowedOrigins;
  const matched = allowlist.some((pattern) =>
    matchesAllowedOriginPattern(parsed, pattern),
  );
  if (!matched) {
    return {
      ok: false,
      error: "Origin provider Web Push tidak termasuk dalam daftar yang diizinkan.",
    };
  }

  return { ok: true, normalizedEndpoint: parsed.toString() };
}

export function validatePushSubscriptionKeys(keys: {
  p256dh: string;
  auth: string;
}): { ok: true } | { ok: false; error: string } {
  const p256dh = keys.p256dh.trim();
  const auth = keys.auth.trim();

  if (!p256dh || p256dh.length > MAX_PUSH_KEY_LENGTH) {
    return { ok: false, error: "Kunci p256dh tidak valid." };
  }
  if (!auth || auth.length > MAX_PUSH_AUTH_LENGTH) {
    return { ok: false, error: "Kunci auth tidak valid." };
  }

  const p256dhBytes = decodeBase64Url(p256dh);
  if (!p256dhBytes || p256dhBytes.length !== 65 || p256dhBytes[0] !== 0x04) {
    return { ok: false, error: "Format kunci p256dh tidak sesuai standar Web Push." };
  }

  const authBytes = decodeBase64Url(auth);
  if (!authBytes || authBytes.length !== 16) {
    return { ok: false, error: "Format kunci auth tidak sesuai standar Web Push." };
  }

  return { ok: true };
}

/**
 * Payload push selalu generik tanpa PII, nama pegawai, isi chat, lokasi, atau jam.
 */
export function buildGenericPushPayload(params: {
  eventId: string;
  bindingId: string;
  occurredAt: Date;
  expiresAt: Date | null;
}): GenericPushPayload {
  return {
    v: 1,
    eventId: params.eventId,
    bindingId: params.bindingId,
    occurredAt: params.occurredAt.toISOString(),
    expiresAt: params.expiresAt ? params.expiresAt.toISOString() : null,
    title: "ARKA",
    body: "Anda memiliki notifikasi baru",
    url: `/notifikasi/buka/${encodeURIComponent(params.eventId)}`,
  };
}

function parseRetryAfterHeader(
  headers?: Record<string, string | string[] | undefined>,
): number | undefined {
  if (!headers) return undefined;
  const raw = headers["retry-after"] ?? headers["Retry-After"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return undefined;

  const asSeconds = Number(value);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.min(Math.ceil(asSeconds), 3600);
  }

  const asDate = Date.parse(value);
  if (Number.isFinite(asDate)) {
    const diffSec = Math.ceil((asDate - Date.now()) / 1000);
    return Math.max(0, Math.min(diffSec, 3600));
  }

  return undefined;
}

const PRE_SEND_NETWORK_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENETUNREACH",
  "EHOSTUNREACH",
]);

export async function sendWebPushNotification(params: {
  endpoint: string;
  p256dh: string;
  auth: string;
  vapidKeyId: string;
  payload: GenericPushPayload;
  expiresAt: Date | null;
  now?: Date;
  timeoutMs?: number;
  sender?: PushTransportSender;
  allowedOrigins?: readonly string[];
}): Promise<PushSendOutcome> {
  const endpointCheck = validatePushEndpoint(
    params.endpoint,
    params.allowedOrigins,
  );
  if (!endpointCheck.ok) {
    return {
      outcome: "invalid_device",
      statusCode: 0,
      errorCode: "ENDPOINT_NOT_ALLOWED",
    };
  }

  const keyCheck = validatePushSubscriptionKeys({
    p256dh: params.p256dh,
    auth: params.auth,
  });
  if (!keyCheck.ok) {
    return {
      outcome: "invalid_device",
      statusCode: 0,
      errorCode: "INVALID_SUBSCRIPTION_KEYS",
    };
  }

  const vapid = getVapidKeySetById(params.vapidKeyId);
  if (!vapid) {
    return {
      outcome: "provider_config_error",
      statusCode: 0,
      errorCode: "VAPID_KEY_NOT_CONFIGURED",
    };
  }

  const now = params.now ?? new Date();
  const ttlSeconds = params.expiresAt
    ? Math.max(1, Math.min(86_400, Math.floor((params.expiresAt.getTime() - now.getTime()) / 1000)))
    : 3600;

  const sender = params.sender ?? defaultTransportSender;

  try {
    const response = await sender.sendNotification(
      {
        endpoint: endpointCheck.normalizedEndpoint,
        keys: { p256dh: params.p256dh, auth: params.auth },
      },
      JSON.stringify(params.payload),
      {
        vapidDetails: {
          subject: vapid.subject,
          publicKey: vapid.publicKey,
          privateKey: vapid.privateKey,
        },
        TTL: ttlSeconds,
        timeout: params.timeoutMs ?? 10_000,
      },
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return { outcome: "accepted", statusCode: response.statusCode };
    }

    // Tolak redirect (3xx) — outbound push tidak boleh mengikuti redirect.
    if (response.statusCode >= 300 && response.statusCode < 400) {
      return {
        outcome: "invalid_device",
        statusCode: response.statusCode,
        errorCode: `HTTP_REDIRECT_${response.statusCode}`,
      };
    }

    return {
      outcome: "unknown",
      statusCode: response.statusCode,
      errorCode: `HTTP_${response.statusCode}`,
    };
  } catch (err: unknown) {
    const errorObj = err as {
      statusCode?: number;
      code?: string;
      headers?: Record<string, string | string[] | undefined>;
    };
    const statusCode =
      typeof errorObj?.statusCode === "number" ? errorObj.statusCode : undefined;

    if (statusCode !== undefined) {
      if (statusCode === 404 || statusCode === 410) {
        return {
          outcome: "invalid_device",
          statusCode,
          errorCode: `HTTP_${statusCode}`,
        };
      }
      if (statusCode === 401 || statusCode === 403) {
        return {
          outcome: "provider_config_error",
          statusCode,
          errorCode: `HTTP_${statusCode}`,
        };
      }
      if (statusCode === 429) {
        return {
          outcome: "retry",
          statusCode,
          errorCode: "HTTP_429",
          retryAfterSeconds: parseRetryAfterHeader(errorObj.headers),
        };
      }
      if (statusCode >= 300 && statusCode < 400) {
        return {
          outcome: "invalid_device",
          statusCode,
          errorCode: `HTTP_REDIRECT_${statusCode}`,
        };
      }
      // 5xx atau status lain setelah request dikirim -> terminal unknown (sesuai D-02)
      return {
        outcome: "unknown",
        statusCode,
        errorCode: `HTTP_${statusCode}`,
      };
    }

    const code = typeof errorObj?.code === "string" ? errorObj.code : "NETWORK_AMBIGUOUS";
    if (PRE_SEND_NETWORK_CODES.has(code)) {
      return {
        outcome: "retry_pre_send",
        errorCode: code,
      };
    }

    // Timeout / ECONNRESET / kegagalan ambigu pasca-kirim -> terminal unknown (D-02)
    return {
      outcome: "unknown",
      errorCode: code,
    };
  }
}
