import { env } from "@/lib/env";
import {
  addHostedKeyPrefix,
  isHostedKey,
  sanitizeHostedObjectKey,
  stripHostedKeyPrefix,
} from "@/lib/storage/hosted-signing";
import type { HostedStorageObjectEntry } from "@/lib/storage/providers/hosted";
import { db } from "@/server/db";
import {
  announcements,
  certificateTemplates,
  honorariumPaymentProofs,
  invoices,
  jawabanTft,
  kuitansi,
  pegawaiKelengkapan,
  pegawaiPendidikan,
  pegawaiPernyataanIntegritas,
  pejabatPenandatangan,
  pendaftarTft,
  pengajuanCuti,
  projectExpenses,
  projectFiles,
  suratKeluar,
  suratMasuk,
  systemSettings,
  users,
} from "@/server/db/schema";

export const DEFAULT_ORPHAN_GRACE_SECONDS = 15 * 60; // 15 menit

export interface OrphanFileItem {
  objectKey: string;
  hostedKey: string;
  folder: string;
  fileName: string;
  size: number;
  mtime: number;
}

/**
 * Normalisasi referensi URL/storageKey dari database menjadi objectKey Hostinger (tanpa prefix "hosted/").
 * Mengembalikan null untuk URL eksternal (http/https) atau path legacy (/templates/...).
 */
export function extractHostedObjectKeyFromRef(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/templates/")
  ) {
    return null;
  }

  const withoutQuery = trimmed.split("?")[0] ?? "";
  const publicBase = (env.STORAGE_PUBLIC_BASE_URL || "/api/files").replace(/\/+$/, "");
  const hostedUrlPrefix = `${publicBase}/hosted/`;
  const localUrlPrefix = `${publicBase}/`;

  let candidate: string;
  if (withoutQuery.startsWith(hostedUrlPrefix)) {
    candidate = withoutQuery.slice(hostedUrlPrefix.length);
  } else if (withoutQuery.startsWith(localUrlPrefix)) {
    candidate = withoutQuery.slice(localUrlPrefix.length);
  } else if (isHostedKey(withoutQuery)) {
    candidate = stripHostedKeyPrefix(withoutQuery);
  } else if (!withoutQuery.startsWith("/")) {
    candidate = withoutQuery;
  } else {
    return null;
  }

  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    return null;
  }

  return sanitizeHostedObjectKey(candidate);
}

/**
 * Mengumpulkan seluruh objectKey Hostinger yang masih direferensikan di database ARKA.
 */
export async function collectReferencedHostedObjectKeys(): Promise<Set<string>> {
  const referenced = new Set<string>();

  const addRef = (value?: string | null) => {
    const key = extractHostedObjectKeyFromRef(value);
    if (key) referenced.add(key);
  };

  const [
    userRows,
    kelengkapanRows,
    pendidikanRows,
    integritasRows,
    pejabatRows,
    skRows,
    smRows,
    settingsRows,
    templateRows,
    projectFileRows,
    expenseRows,
    announcementRows,
    invoiceRows,
    kuitansiRows,
    honorariumProofRows,
    cutiRows,
    pendaftarRows,
    jawabanRows,
  ] = await Promise.all([
    db.select({ avatarUrl: users.avatarUrl, qrContactUrl: users.qrContactUrl }).from(users),
    db
      .select({
        fotoUrl: pegawaiKelengkapan.fotoUrl,
        ktpUrl: pegawaiKelengkapan.ktpUrl,
        npwpUrl: pegawaiKelengkapan.npwpUrl,
        bpjsUrl: pegawaiKelengkapan.bpjsUrl,
        ijazahUrl: pegawaiKelengkapan.ijazahUrl,
        dokumenLainUrl: pegawaiKelengkapan.dokumenLainUrl,
      })
      .from(pegawaiKelengkapan),
    db.select({ ijazahUrl: pegawaiPendidikan.ijazahUrl }).from(pegawaiPendidikan),
    db.select({ fileUrl: pegawaiPernyataanIntegritas.fileUrl }).from(pegawaiPernyataanIntegritas),
    db.select({ ttdUrl: pejabatPenandatangan.ttdUrl }).from(pejabatPenandatangan),
    db
      .select({
        fileDraftUrl: suratKeluar.fileDraftUrl,
        fileFinalUrl: suratKeluar.fileFinalUrl,
        lampiranUrl: suratKeluar.lampiranUrl,
        qrCodeUrl: suratKeluar.qrCodeUrl,
      })
      .from(suratKeluar),
    db.select({ fileUrl: suratMasuk.fileUrl }).from(suratMasuk),
    db
      .select({ logoUrl: systemSettings.logoUrl, faviconUrl: systemSettings.faviconUrl })
      .from(systemSettings),
    db.select({ imageUrl: certificateTemplates.imageUrl }).from(certificateTemplates),
    db
      .select({ fileUrl: projectFiles.fileUrl, storageKey: projectFiles.storageKey })
      .from(projectFiles),
    db.select({ buktiUrl: projectExpenses.buktiUrl }).from(projectExpenses),
    db.select({ attachments: announcements.attachments }).from(announcements),
    db.select({ fileUrl: invoices.fileUrl }).from(invoices),
    db.select({ fileUrl: kuitansi.fileUrl }).from(kuitansi),
    db
      .select({
        fileUrl: honorariumPaymentProofs.fileUrl,
        storageKey: honorariumPaymentProofs.storageKey,
      })
      .from(honorariumPaymentProofs),
    db.select({ lampiranUrl: pengajuanCuti.lampiranUrl }).from(pengajuanCuti),
    db.select({ cvStorageKey: pendaftarTft.cvStorageKey }).from(pendaftarTft),
    db.select({ fileStorageKey: jawabanTft.fileStorageKey }).from(jawabanTft),
  ]);

  for (const r of userRows) {
    addRef(r.avatarUrl);
    addRef(r.qrContactUrl);
  }
  for (const r of kelengkapanRows) {
    addRef(r.fotoUrl);
    addRef(r.ktpUrl);
    addRef(r.npwpUrl);
    addRef(r.bpjsUrl);
    addRef(r.ijazahUrl);
    addRef(r.dokumenLainUrl);
  }
  for (const r of pendidikanRows) addRef(r.ijazahUrl);
  for (const r of integritasRows) addRef(r.fileUrl);
  for (const r of pejabatRows) addRef(r.ttdUrl);
  for (const r of skRows) {
    addRef(r.fileDraftUrl);
    addRef(r.fileFinalUrl);
    addRef(r.lampiranUrl);
    addRef(r.qrCodeUrl);
  }
  for (const r of smRows) addRef(r.fileUrl);
  for (const r of settingsRows) {
    addRef(r.logoUrl);
    addRef(r.faviconUrl);
  }
  for (const r of templateRows) addRef(r.imageUrl);
  for (const r of projectFileRows) {
    addRef(r.fileUrl);
    addRef(r.storageKey);
  }
  for (const r of expenseRows) addRef(r.buktiUrl);
  for (const r of announcementRows) {
    for (const att of r.attachments ?? []) {
      addRef(att?.url);
    }
  }
  for (const r of invoiceRows) addRef(r.fileUrl);
  for (const r of kuitansiRows) addRef(r.fileUrl);
  for (const r of honorariumProofRows) {
    addRef(r.fileUrl);
    addRef(r.storageKey);
  }
  for (const r of cutiRows) addRef(r.lampiranUrl);
  for (const r of pendaftarRows) addRef(r.cvStorageKey);
  for (const r of jawabanRows) addRef(r.fileStorageKey);

  return referenced;
}

function resolveDisplayFolder(objectKey: string, envPrefix: string): string {
  const parts = objectKey.split("/");
  if (envPrefix && parts[0] === envPrefix && parts[1]) {
    return parts[1];
  }
  return parts[0] ?? "root";
}

function isSystemTestKey(objectKey: string): boolean {
  return objectKey.startsWith("system-tests/") || objectKey.includes("/system-tests/");
}

/**
 * Pure comparator: memisahkan file yatim (tidak ada di DB dan melewati grace period)
 * dari file aktif atau file yang baru saja diunggah.
 */
export function findOrphanObjects(
  objects: HostedStorageObjectEntry[],
  referencedKeys: Set<string>,
  options: {
    nowUnix?: number;
    graceSeconds?: number;
    envPrefix?: string;
  } = {},
): {
  orphans: OrphanFileItem[];
  skippedRecentCount: number;
  totalOrphanBytes: number;
} {
  const nowUnix = options.nowUnix ?? Math.floor(Date.now() / 1000);
  const graceSeconds = options.graceSeconds ?? DEFAULT_ORPHAN_GRACE_SECONDS;
  const envPrefix = options.envPrefix ?? env.STORAGE_ENV_PREFIX;

  const orphans: OrphanFileItem[] = [];
  let skippedRecentCount = 0;
  let totalOrphanBytes = 0;

  for (const obj of objects) {
    const cleanKey = sanitizeHostedObjectKey(obj.key);
    if (!cleanKey) continue;
    if (referencedKeys.has(cleanKey)) continue;

    const ageSeconds = nowUnix - obj.mtime;
    if (!isSystemTestKey(cleanKey) && ageSeconds < graceSeconds) {
      skippedRecentCount++;
      continue;
    }

    const size = Math.max(0, Number(obj.size) || 0);
    totalOrphanBytes += size;
    orphans.push({
      objectKey: cleanKey,
      hostedKey: addHostedKeyPrefix(cleanKey),
      folder: resolveDisplayFolder(cleanKey, envPrefix),
      fileName: cleanKey.split("/").pop() || cleanKey,
      size,
      mtime: obj.mtime,
    });
  }

  orphans.sort((a, b) => b.size - a.size);
  return { orphans, skippedRecentCount, totalOrphanBytes };
}
