// Helper pembacaan env yang memberi warning jelas bila kosong saat development.
// Server-side only — jangan impor dari komponen client.

const IS_PRODUCTION = process.env.NODE_ENV === "production";

function readEnv(key: string, required = false): string {
  const v = process.env[key];
  if (!v) {
    if (required) {
      throw new Error(`[env] FATAL: ${key} wajib di-set.`);
    }
    if (!IS_PRODUCTION) {
      console.warn(`[env] ${key} kosong — fitur terkait akan non-fungsional.`);
    }
    return "";
  }
  return v;
}

function readEnvOptional(key: string): string {
  return process.env[key] ?? "";
}

// ─── PRODUCTION FAIL-FAST ─────────────────────────────────────────────────────
// Di production RUNTIME, env kritis WAJIB ada. App harus crash saat startup,
// bukan saat query pertama gagal dengan error yang tidak jelas.
// Skip saat build phase (NEXT_PHASE=phase-production-build) supaya next build tetap jalan.
const IS_BUILD_PHASE = process.env.NEXT_PHASE === "phase-production-build";

if (IS_PRODUCTION && !IS_BUILD_PHASE) {
  const REQUIRED_IN_PRODUCTION = [
    "DATABASE_URL",
    "BETTER_AUTH_SECRET",
    "BETTER_AUTH_URL",
  ] as const;

  const missing = REQUIRED_IN_PRODUCTION.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(
      `[env] FATAL: Env vars berikut WAJIB di-set di production: ${missing.join(", ")}`,
    );
  }

  // Storage provider tidak boleh "local" di production (ephemeral di serverless)
  const storageProvider = (process.env.STORAGE_PROVIDER || "").toLowerCase();
  if (
    !storageProvider ||
    !["cloudinary", "hosted", "hybrid"].includes(storageProvider)
  ) {
    throw new Error(
      `[env] FATAL: STORAGE_PROVIDER tidak valid atau "local" di production. ` +
        `Set ke "cloudinary", "hosted", atau "hybrid".`,
    );
  }

  if (storageProvider === "hosted" || storageProvider === "hybrid") {
    const missingHosted = ["HOSTED_STORAGE_BASE_URL", "HOSTED_STORAGE_SECRET"].filter(
      (key) => !process.env[key],
    );
    if (missingHosted.length > 0) {
      throw new Error(
        `[env] FATAL: STORAGE_PROVIDER="${storageProvider}" membutuhkan env: ${missingHosted.join(", ")}`,
      );
    }
  }
}

export const env = {
  DATABASE_URL: readEnv("DATABASE_URL"),
  BETTER_AUTH_SECRET: readEnv("BETTER_AUTH_SECRET"),
  BETTER_AUTH_URL: readEnv("BETTER_AUTH_URL"),
  STORAGE_PROVIDER: readEnv("STORAGE_PROVIDER") || "local",
  STORAGE_ENV_PREFIX:
    readEnvOptional("STORAGE_ENV_PREFIX") ||
    (process.env.NODE_ENV === "production" ? "prod" : "dev"),
  // Jangan pakai folder di bawah ./public — file harus di-serve lewat Route Handler beretentikasi.
  STORAGE_LOCAL_DIR: readEnv("STORAGE_LOCAL_DIR") || "./storage/uploads",
  STORAGE_PUBLIC_BASE_URL: readEnv("STORAGE_PUBLIC_BASE_URL") || "/api/files",
  STORAGE_MAX_FILE_MB: Number(readEnvOptional("STORAGE_MAX_FILE_MB") || "10"),
  STORAGE_ALLOWED_MIME_TYPES:
    readEnvOptional("STORAGE_ALLOWED_MIME_TYPES") ||
    [
      "application/pdf",
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ].join(","),
  STORAGE_HYBRID_CLOUDINARY_FOLDERS:
    readEnvOptional("STORAGE_HYBRID_CLOUDINARY_FOLDERS") ||
    "system-identity,avatars,certificate-templates",
  HOSTED_STORAGE_BASE_URL: readEnvOptional("HOSTED_STORAGE_BASE_URL").replace(
    /\/+$/,
    "",
  ),
  HOSTED_STORAGE_SECRET: readEnvOptional("HOSTED_STORAGE_SECRET"),
  HOSTED_STORAGE_SIGN_TTL_SECONDS: Number(
    readEnvOptional("HOSTED_STORAGE_SIGN_TTL_SECONDS") || "60",
  ),
  CLOUDINARY_CLOUD_NAME: readEnv("CLOUDINARY_CLOUD_NAME"),
  CLOUDINARY_API_KEY: readEnv("CLOUDINARY_API_KEY"),
  CLOUDINARY_API_SECRET: readEnv("CLOUDINARY_API_SECRET"),
  MAILJET_API_KEY: readEnv("MAILJET_API_KEY"),
  MAILJET_API_SECRET: readEnv("MAILJET_API_SECRET"),
  MAILJET_FROM_EMAIL: readEnv("MAILJET_FROM_EMAIL"),
  MAILJET_FROM_NAME: readEnv("MAILJET_FROM_NAME"),
  BREVO_API_KEY: readEnv("BREVO_API_KEY"),
  BREVO_FROM_EMAIL: readEnv("BREVO_FROM_EMAIL"),
  BREVO_FROM_NAME: readEnv("BREVO_FROM_NAME"),
  SMTP_HOST: readEnvOptional("SMTP_HOST"),
  SMTP_PORT: readEnvOptional("SMTP_PORT"),
  SMTP_FROM_EMAIL: readEnvOptional("SMTP_FROM_EMAIL"),
  SMTP_FROM_NAME: readEnvOptional("SMTP_FROM_NAME"),
  FONNTE_TOKEN: readEnvOptional("FONNTE_TOKEN"),
  SEMNAS_API_BASE_URL: readEnvOptional("SEMNAS_API_BASE_URL").replace(/\/+$/, ""),
  SEMNAS_INTERNAL_API_KEY: readEnvOptional("SEMNAS_INTERNAL_API_KEY"),
  SEMNAS_WEBHOOK_SECRET: readEnvOptional("SEMNAS_WEBHOOK_SECRET"),
  SEMNAS_SYSTEM_USER_ID: readEnvOptional("SEMNAS_SYSTEM_USER_ID"),
  // Web Push (VAPID) — opsional untuk startup; bila tidak lengkap kanal push nonaktif aman.
  WEB_PUSH_VAPID_PUBLIC_KEY: readEnvOptional("WEB_PUSH_VAPID_PUBLIC_KEY").trim(),
  WEB_PUSH_VAPID_PRIVATE_KEY: readEnvOptional("WEB_PUSH_VAPID_PRIVATE_KEY").trim(),
  WEB_PUSH_VAPID_SUBJECT: readEnvOptional("WEB_PUSH_VAPID_SUBJECT").trim(),
  WEB_PUSH_VAPID_KEY_ID: readEnvOptional("WEB_PUSH_VAPID_KEY_ID").trim(),
  WEB_PUSH_ALLOWED_ORIGINS: readEnvOptional("WEB_PUSH_ALLOWED_ORIGINS").trim(),
  WEB_PUSH_VAPID_PREVIOUS_PUBLIC_KEY: readEnvOptional(
    "WEB_PUSH_VAPID_PREVIOUS_PUBLIC_KEY",
  ).trim(),
  WEB_PUSH_VAPID_PREVIOUS_PRIVATE_KEY: readEnvOptional(
    "WEB_PUSH_VAPID_PREVIOUS_PRIVATE_KEY",
  ).trim(),
  WEB_PUSH_VAPID_PREVIOUS_SUBJECT: readEnvOptional(
    "WEB_PUSH_VAPID_PREVIOUS_SUBJECT",
  ).trim(),
  WEB_PUSH_VAPID_PREVIOUS_KEY_ID: readEnvOptional(
    "WEB_PUSH_VAPID_PREVIOUS_KEY_ID",
  ).trim(),
  // Gate keputusan D-02: bila "true", producer langsung (chat, pengumuman, tukar jadwal, catatan weekend)
  // menghormati toggle in-app user. Default false agar perilaku inbox existing tetap identik sebelum D-02 disetujui.
  NOTIFICATION_ENFORCE_DIRECT_INAPP_PREF:
    readEnvOptional("NOTIFICATION_ENFORCE_DIRECT_INAPP_PREF").trim().toLowerCase() ===
    "true",
};
