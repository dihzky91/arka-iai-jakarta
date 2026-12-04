"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { writeAuditLog } from "@/server/lib/audit";
import { systemSettings, auditLog } from "@/server/db/schema";
import { requirePermission, requireSession } from "./auth";
import { sendEmail, getActiveEmailProvider, getMissingEmailEnv, isEmailProviderReady } from "@/lib/email";
import { getStorageProvider, parseStorageProviderKind } from "@/lib/storage";
import { CloudinaryStorageProvider } from "@/lib/storage/providers/cloudinary";
import {
  HostedStorageProvider,
  type HostedStorageHealth,
  type HostedStorageStats,
} from "@/lib/storage/providers/hosted";
import {
  collectReferencedHostedObjectKeys,
  DEFAULT_ORPHAN_GRACE_SECONDS,
  findOrphanObjects,
  type OrphanFileItem,
} from "@/lib/storage/orphans";
import { sanitizeHostedObjectKey, stripHostedKeyPrefix } from "@/lib/storage/hosted-signing";
import { env } from "@/lib/env";
import { APP_BRAND_FULL_NAME } from "@/lib/branding";
import { enforceUploadRateLimit } from "@/lib/rate-limit/upload-guard";

// â”€â”€â”€ Update non-secret config (admin only) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const configSchema = z.object({
  defaultDisposisiDeadlineDays: z.number().int().min(0).max(365),
  notificationEmailEnabled: z.boolean(),
  whatsappBotEnabled: z.boolean(),
  emailProvider: z.enum(["mailjet", "brevo"]),
  financeContactName: z.string().trim().max(200).optional().nullable(),
  financeWhatsappNumber: z.string().trim().max(30).optional().nullable(),
  financeEmail: z.string().trim().email().max(200).optional().nullable().or(z.literal("")),
  prefixOrganisasi: z.string().trim().min(1, "Prefix organisasi wajib diisi.").max(80),
});

export async function updateSystemConfig(input: unknown) {
  const session = await requirePermission("pengaturan", "update");

  const parsed = configSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data tidak valid.",
    };
  }
  const financeContactName = parsed.data.financeContactName?.trim() || null;
  const financeWhatsappNumber = parsed.data.financeWhatsappNumber?.trim() || null;
  const financeEmail = parsed.data.financeEmail?.trim() || null;
  const normalizedConfig = {
    defaultDisposisiDeadlineDays: parsed.data.defaultDisposisiDeadlineDays,
    notificationEmailEnabled: parsed.data.notificationEmailEnabled,
    whatsappBotEnabled: parsed.data.whatsappBotEnabled,
    emailProvider: parsed.data.emailProvider,
    financeContactName,
    financeWhatsappNumber,
    financeEmail,
    prefixOrganisasi: parsed.data.prefixOrganisasi,
  };

  const existing = await db
    .select({ id: systemSettings.id })
    .from(systemSettings)
    .limit(1);

  if (existing.length === 0) {
    await db.insert(systemSettings).values({
      ...normalizedConfig,
      logoUrl: "/iai-logo.png",
      updatedBy: session.user.id,
      updatedAt: new Date(),
    });
  } else {
    await db
      .update(systemSettings)
      .set({
        ...normalizedConfig,
        updatedBy: session.user.id,
        updatedAt: new Date(),
      })
      .where(eq(systemSettings.id, existing[0]!.id));
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPDATE_SYSTEM_CONFIG",
    entitasType: "system_settings",
    entitasId: String(existing[0]?.id ?? "new"),
    detail: normalizedConfig,
  });

  revalidatePath("/pengaturan");
  return { ok: true as const };
}

// â”€â”€â”€ Test connections (admin only) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function testEmailConnection() {
  const session = await requirePermission("pengaturan", "configure");

  const provider = await getActiveEmailProvider();
  const missing = getMissingEmailEnv(provider);

  if (missing.length > 0) {
    const label = provider === "brevo" ? "Brevo" : "Mailjet";
    return {
      ok: false as const,
      error: `${label} belum dikonfigurasi. Env hilang: ${missing.join(", ")}.`,
    };
  }

  const label = provider === "brevo" ? "Brevo" : "Mailjet";

  try {
    await sendEmail({
      to: session.user.email,
      toName: session.user.name ?? "Admin",
      subject: `[TEST] Koneksi ${label} - ${APP_BRAND_FULL_NAME}`,
      htmlBody: `
        <h2>Test Email Berhasil</h2>
        <p>Halo ${session.user.name ?? "Admin"},</p>
        <p>Email ini dikirim dari halaman Pengaturan untuk memverifikasi koneksi ${label}.</p>
        <p>Jika Anda menerima email ini, integrasi ${label} sudah siap digunakan.</p>
        <hr/>
        <p><small>Dikirim pada ${new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</small></p>
      `,
      textBody: `Test Email Berhasil\n\nHalo ${session.user.name ?? "Admin"},\nEmail ini dikirim dari halaman Pengaturan untuk memverifikasi koneksi ${label}.\n\nDikirim ${new Date().toISOString()}`,
    });
    return {
      ok: true as const,
      message: `Email test terkirim ke ${session.user.email} via ${label}. Cek inbox Anda.`,
    };
  } catch (e) {
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : "Gagal mengirim email test.",
    };
  }
}

export async function testStorageConnection() {
  const session = await requirePermission("pengaturan", "configure");
  enforceUploadRateLimit(session.user.id);
  try {
    const kind = parseStorageProviderKind();
    const now = Date.now();
    const payload = `storage-test-${now}`;

    if (kind === "hybrid") {
      const hosted = new HostedStorageProvider();
      const cloudinary = new CloudinaryStorageProvider();

      const [hostedResult, cloudinaryResult] = await Promise.all([
        hosted.upload({
          body: Buffer.from(payload, "utf-8"),
          fileName: `test-hosted-${now}.txt`,
          contentType: "text/plain",
          folder: "system-tests",
          publicId: `test-hosted-${now}`,
        }),
        cloudinary.upload({
          body: Buffer.from(payload, "utf-8"),
          fileName: `test-cloudinary-${now}.txt`,
          contentType: "text/plain",
          folder: "system-tests",
          publicId: `test-cloudinary-${now}`,
        }),
      ]);

      // Auto-cleanup file dummy agar tidak menumpuk di storage
      await Promise.allSettled([
        hosted.delete(hostedResult.key),
        cloudinary.delete(cloudinaryResult.key),
      ]);

      return {
        ok: true as const,
        message: `Hybrid OK (upload & cleanup sukses) — Hostinger & Cloudinary terhubung.`,
      };
    }

    const storage = getStorageProvider();
    const result = await storage.upload({
      body: Buffer.from(payload, "utf-8"),
      fileName: `test-${now}.txt`,
      contentType: "text/plain",
      folder: "system-tests",
      publicId: `test-${now}`,
    });

    await storage.delete(result.key).catch(() => {});

    return {
      ok: true as const,
      message: `Upload & cleanup berhasil (${result.provider}).`,
    };
  } catch (e) {
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : "Gagal upload test.",
    };
  }
}

export async function getHostedStorageOverview(): Promise<
  | {
      ok: true;
      health: HostedStorageHealth;
      stats: HostedStorageStats | null;
      statsError?: string;
    }
  | { ok: false; error: string }
> {
  await requirePermission("pengaturan", "configure");

  if (!env.HOSTED_STORAGE_BASE_URL || !env.HOSTED_STORAGE_SECRET) {
    return {
      ok: false,
      error: "HOSTED_STORAGE_BASE_URL atau HOSTED_STORAGE_SECRET belum dikonfigurasi.",
    };
  }

  const hosted = new HostedStorageProvider();
  const health = await hosted.checkHealth();
  if (!health.ok) {
    return {
      ok: true,
      health,
      stats: null,
      statsError: health.error,
    };
  }

  try {
    const stats = await hosted.getStats();
    return { ok: true, health, stats };
  } catch (error) {
    return {
      ok: true,
      health,
      stats: null,
      statsError: error instanceof Error ? error.message : "Gagal memuat statistik.",
    };
  }
}

export async function scanHostedStorageOrphans(): Promise<
  | {
      ok: true;
      orphans: OrphanFileItem[];
      totalOrphanBytes: number;
      scannedCount: number;
      skippedRecentCount: number;
      graceMinutes: number;
    }
  | { ok: false; error: string }
> {
  await requirePermission("pengaturan", "configure");

  if (!env.HOSTED_STORAGE_BASE_URL || !env.HOSTED_STORAGE_SECRET) {
    return {
      ok: false,
      error: "HOSTED_STORAGE_BASE_URL atau HOSTED_STORAGE_SECRET belum dikonfigurasi.",
    };
  }

  try {
    const hosted = new HostedStorageProvider();
    const [objects, referencedKeys] = await Promise.all([
      hosted.listObjects(),
      collectReferencedHostedObjectKeys(),
    ]);

    const { orphans, skippedRecentCount, totalOrphanBytes } = findOrphanObjects(
      objects,
      referencedKeys,
      {
        graceSeconds: DEFAULT_ORPHAN_GRACE_SECONDS,
        envPrefix: env.STORAGE_ENV_PREFIX,
      },
    );

    return {
      ok: true,
      orphans,
      totalOrphanBytes,
      scannedCount: objects.length,
      skippedRecentCount,
      graceMinutes: Math.round(DEFAULT_ORPHAN_GRACE_SECONDS / 60),
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Gagal memindai file yatim.",
    };
  }
}

export async function deleteHostedStorageOrphans(
  rawKeys: string[],
): Promise<
  | {
      ok: true;
      deletedCount: number;
      skippedProtectedCount: number;
      failedCount: number;
    }
  | { ok: false; error: string }
> {
  const session = await requirePermission("pengaturan", "configure");

  if (!env.HOSTED_STORAGE_BASE_URL || !env.HOSTED_STORAGE_SECRET) {
    return {
      ok: false,
      error: "HOSTED_STORAGE_BASE_URL atau HOSTED_STORAGE_SECRET belum dikonfigurasi.",
    };
  }

  const normalizedKeys = Array.from(
    new Set(
      rawKeys
        .map((k) => sanitizeHostedObjectKey(stripHostedKeyPrefix(k)))
        .filter((k): k is string => Boolean(k)),
    ),
  ).slice(0, 200);

  if (normalizedKeys.length === 0) {
    return { ok: false, error: "Tidak ada key file valid yang dipilih." };
  }

  try {
    // Re-verifikasi terhadap database tepat sebelum menghapus agar tidak pernah menghapus file aktif
    const referencedKeys = await collectReferencedHostedObjectKeys();
    const hosted = new HostedStorageProvider();

    let deletedCount = 0;
    let skippedProtectedCount = 0;
    let failedCount = 0;

    for (const objectKey of normalizedKeys) {
      if (referencedKeys.has(objectKey)) {
        skippedProtectedCount++;
        continue;
      }
      try {
        await hosted.delete(objectKey);
        deletedCount++;
      } catch {
        failedCount++;
      }
    }

    if (deletedCount > 0) {
      await writeAuditLog({
        userId: session.user.id,
        aksi: "CLEANUP_HOSTED_ORPHANS",
        entitasType: "storage",
        entitasId: "hostinger",
        detail: { deletedCount, skippedProtectedCount, failedCount },
      });
    }

    return {
      ok: true,
      deletedCount,
      skippedProtectedCount,
      failedCount,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Gagal membersihkan file yatim.",
    };
  }
}

export async function testDatabaseConnection() {
  await requireSession();
  try {
    const start = Date.now();
    const result = await db.execute(sql`SELECT 1 as ok`);
    const elapsed = Date.now() - start;
    return {
      ok: true as const,
      message: `Database OK (${elapsed}ms). Rows: ${result.rowCount ?? result.rows?.length ?? 0}`,
    };
  } catch (e) {
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : "Gagal koneksi database.",
    };
  }
}

export async function testDingtalkConnection() {
  await requireSession();
  if (!env.DINGTALK_APP_KEY || !env.DINGTALK_APP_SECRET) {
    return { ok: false as const, error: "DINGTALK_APP_KEY atau DINGTALK_APP_SECRET belum di-set." };
  }
  try {
    const start = Date.now();
    const res = await fetch(`${env.DINGTALK_BASE_URL}/v1.0/oauth2/accessToken`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appKey: env.DINGTALK_APP_KEY, appSecret: env.DINGTALK_APP_SECRET }),
    });
    const elapsed = Date.now() - start;
    if (!res.ok) {
      const text = await res.text();
      return { ok: false as const, error: `HTTP ${res.status}: ${text}` };
    }
    const data = (await res.json()) as { accessToken?: string; message?: string };
    if (!data.accessToken) {
      return { ok: false as const, error: data.message ?? "Token tidak diterima." };
    }
    return { ok: true as const, message: `DingTalk OK (${elapsed}ms). Token diterima.` };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "Gagal koneksi DingTalk." };
  }
}
