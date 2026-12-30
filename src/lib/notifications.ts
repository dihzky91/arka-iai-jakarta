import { APP_TIME_ZONE } from "@/lib/utils";
import type { Notification } from "@/server/db/schema";

export type NotificationType = Notification["type"];

export const NOTIFICATION_TYPES = [
  "disposisi_baru",
  "disposisi_deadline",
  "surat_keluar_approval",
  "surat_keluar_revisi",
  "surat_keluar_selesai",
  "surat_masuk_baru",
  "project_invitation",
  "mention",
  "project_update",
  "honorarium_status",
  "cuti_approval",
  "cuti_status",
  "absensi_correction_requested",
  "absensi_correction_status",
  "absensi_reminder",
  "system",
] as const satisfies readonly NotificationType[];

/**
 * Daftar tipe notifikasi yang saat ini memiliki pengiriman email aktual
 * di jalur engine / producer existing. Tipe lain ditampilkan "Belum tersedia"
 * di UI agar toggle tidak menjanjikan perilaku yang belum ada.
 */
export const EMAIL_SUPPORTED_NOTIFICATION_TYPES: ReadonlySet<NotificationType> =
  new Set<NotificationType>([
    "disposisi_baru",
    "surat_keluar_approval",
    "surat_keluar_revisi",
    "surat_keluar_selesai",
    "system",
  ]);

export function isEmailSupportedForNotificationType(
  type: NotificationType,
): boolean {
  return EMAIL_SUPPORTED_NOTIFICATION_TYPES.has(type);
}

const SAFE_INTERNAL_ORIGIN = "https://arka.local";

/**
 * Memvalidasi dan menormalisasi target redirect agar dipastikan same-origin relatif yang aman.
 * Menerima input `unknown` (menolak array/query berulang, non-string, whitespace pembuka/penutup,
 * karakter kontrol, backslash, protocol-relative, dan scheme eksternal), mem-parse terhadap
 * origin tepercaya, lalu memvalidasi origin serta pathname hasil normalisasi.
 */
export function normalizeSafeInternalPath(candidate: unknown): string | null {
  if (typeof candidate !== "string") return null;
  if (candidate.length === 0 || candidate.length > 2048) return null;
  if (candidate !== candidate.trim()) return null;
  for (let i = 0; i < candidate.length; i += 1) {
    const code = candidate.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) return null;
  }
  if (!candidate.startsWith("/") || candidate.startsWith("//")) return null;

  let parsed: URL;
  try {
    parsed = new URL(candidate, SAFE_INTERNAL_ORIGIN);
  } catch {
    return null;
  }

  if (
    parsed.origin !== SAFE_INTERNAL_ORIGIN ||
    parsed.protocol !== "https:" ||
    parsed.host !== "arka.local" ||
    parsed.username !== "" ||
    parsed.password !== ""
  ) {
    return null;
  }

  // Pastikan normalisasi segmen (mis. `/a/..//evil.com`) tidak menghasilkan protocol-relative path.
  if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
    return null;
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/**
 * Validasi bahwa target redirect adalah path same-origin relatif yang aman.
 */
export function isSafeInternalPath(candidate: unknown): candidate is string {
  return normalizeSafeInternalPath(candidate) !== null;
}

export type NotificationCategoryKey =
  | "all"
  | "action_required"
  | "persuratan"
  | "kepegawaian"
  | "project"
  | "honorarium";

export type NotificationDomainCategory =
  | "persuratan"
  | "kepegawaian"
  | "project"
  | "honorarium"
  | "system";

export type NotificationPriority = "urgent" | "action" | "info";

export interface NotificationMeta {
  category: NotificationDomainCategory;
  categoryLabel: string;
  actionRequired: boolean;
  priority: NotificationPriority;
  badgeLabel: string;
  ctaLabel: string;
}

export const NOTIFICATION_SYNC_EVENT = "arka:notifications-updated";

export function emitNotificationsUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(NOTIFICATION_SYNC_EVENT));
  }
}

export const NOTIFICATION_META: Record<NotificationType, NotificationMeta> = {
  disposisi_baru: {
    category: "persuratan",
    categoryLabel: "Persuratan",
    actionRequired: true,
    priority: "action",
    badgeLabel: "Perlu Aksi",
    ctaLabel: "Lihat Disposisi",
  },
  disposisi_deadline: {
    category: "persuratan",
    categoryLabel: "Persuratan",
    actionRequired: true,
    priority: "urgent",
    badgeLabel: "Deadline",
    ctaLabel: "Tindak Lanjuti",
  },
  surat_keluar_approval: {
    category: "persuratan",
    categoryLabel: "Persuratan",
    actionRequired: true,
    priority: "action",
    badgeLabel: "Perlu Persetujuan",
    ctaLabel: "Review Surat",
  },
  surat_keluar_revisi: {
    category: "persuratan",
    categoryLabel: "Persuratan",
    actionRequired: true,
    priority: "urgent",
    badgeLabel: "Perlu Revisi",
    ctaLabel: "Revisi Surat",
  },
  surat_keluar_selesai: {
    category: "persuratan",
    categoryLabel: "Persuratan",
    actionRequired: false,
    priority: "info",
    badgeLabel: "Persuratan",
    ctaLabel: "Lihat Surat",
  },
  surat_masuk_baru: {
    category: "persuratan",
    categoryLabel: "Persuratan",
    actionRequired: false,
    priority: "info",
    badgeLabel: "Persuratan",
    ctaLabel: "Buka Surat",
  },
  project_invitation: {
    category: "project",
    categoryLabel: "Project",
    actionRequired: false,
    priority: "info",
    badgeLabel: "Project",
    ctaLabel: "Buka Project",
  },
  mention: {
    category: "project",
    categoryLabel: "Project",
    actionRequired: true,
    priority: "action",
    badgeLabel: "Mention",
    ctaLabel: "Lihat Komentar",
  },
  project_update: {
    category: "project",
    categoryLabel: "Project",
    actionRequired: false,
    priority: "info",
    badgeLabel: "Project",
    ctaLabel: "Buka Project",
  },
  honorarium_status: {
    category: "honorarium",
    categoryLabel: "Honorarium",
    actionRequired: false,
    priority: "info",
    badgeLabel: "Honorarium",
    ctaLabel: "Lihat Batch",
  },
  cuti_approval: {
    category: "kepegawaian",
    categoryLabel: "Kepegawaian",
    actionRequired: true,
    priority: "action",
    badgeLabel: "Approval Cuti",
    ctaLabel: "Proses Cuti",
  },
  cuti_status: {
    category: "kepegawaian",
    categoryLabel: "Kepegawaian",
    actionRequired: false,
    priority: "info",
    badgeLabel: "Cuti",
    ctaLabel: "Lihat Cuti",
  },
  absensi_correction_requested: {
    category: "kepegawaian",
    categoryLabel: "Kepegawaian",
    actionRequired: true,
    priority: "action",
    badgeLabel: "Koreksi Absensi",
    ctaLabel: "Tinjau Koreksi",
  },
  absensi_correction_status: {
    category: "kepegawaian",
    categoryLabel: "Kepegawaian",
    actionRequired: false,
    priority: "info",
    badgeLabel: "Status Koreksi",
    ctaLabel: "Lihat Koreksi",
  },
  absensi_reminder: {
    category: "kepegawaian",
    categoryLabel: "Kepegawaian",
    actionRequired: false,
    priority: "action",
    badgeLabel: "Pengingat Absensi",
    ctaLabel: "Buka Absensi",
  },
  system: {
    category: "system",
    categoryLabel: "Sistem",
    actionRequired: false,
    priority: "info",
    badgeLabel: "Sistem",
    ctaLabel: "Lihat Detail",
  },
};

export function getNotificationMeta(type: NotificationType): NotificationMeta {
  return NOTIFICATION_META[type] ?? NOTIFICATION_META.system;
}

export function matchesNotificationCategory(
  notification: Pick<Notification, "type">,
  category: NotificationCategoryKey,
): boolean {
  if (category === "all") return true;
  const meta = getNotificationMeta(notification.type);
  if (category === "action_required") return meta.actionRequired;
  return meta.category === category;
}

/**
 * Mengembalikan URL tujuan yang valid dan direct untuk setiap tipe notifikasi.
 * Menghindari route 404 untuk entitas yang tidak memiliki halaman detail /[id].
 */
export function getNotificationTargetUrl(
  notification: Pick<Notification, "type" | "entitasType" | "entitasId">,
): string | null {
  const { type, entitasType, entitasId } = notification;
  if (!entitasType || !entitasId) return null;

  switch (entitasType) {
    case "surat_keluar":
      if (type === "surat_keluar_approval") {
        return `/surat-keluar/review/${entitasId}`;
      }
      return `/surat-keluar?highlight=${encodeURIComponent(entitasId)}`;
    case "disposisi":
      return `/disposisi?highlight=${encodeURIComponent(entitasId)}`;
    case "surat_masuk":
      return `/surat-masuk/${entitasId}`;
    case "honorarium_batch":
      return `/keuangan/honorarium/pengajuan/${entitasId}`;
    case "project":
      return `/projects/${entitasId}`;
    case "project_list":
      return "/projects";
    case "announcement":
      return `/pengumuman?open=${encodeURIComponent(entitasId)}`;
    case "weekday_briefing":
      return `/jadwal-ujian/catatan-weekend?period=weekdays&date=${encodeURIComponent(entitasId)}`;
    case "weekend_briefing":
      return `/jadwal-ujian/catatan-weekend?weekend=${encodeURIComponent(entitasId)}`;
    case "jadwal_ujian":
      return `/jadwal-ujian/${entitasId}`;
    case "jadwal_admin_jaga":
      return "/jadwal-ujian/admin-jaga";
    case "kalender":
      return "/kalender";
    case "pengajuan_penugasan":
      return `/lembur?highlight=${encodeURIComponent(entitasId)}`;
    case "pengajuan_cuti":
      if (type === "cuti_approval") {
        return `/cuti?tab=approval&highlight=${encodeURIComponent(entitasId)}`;
      }
      return `/cuti?tab=mine&highlight=${encodeURIComponent(entitasId)}`;
    case "partial_absence_review":
      return "/absensi/ketidakhadiran/izin-jam-kerja?view=review";
    case "partial_absence":
      return "/absensi/ketidakhadiran/izin-jam-kerja";
    case "attendance_correction":
      return `/absensi/koreksi/${encodeURIComponent(entitasId)}`;
    case "attendance_reminder":
      return `/absensi?date=${encodeURIComponent(entitasId)}`;
    case "internal_chat":
      return `/chat?peer=${encodeURIComponent(entitasId)}`;
    case "performance":
      return `/penilaian?periode=${encodeURIComponent(entitasId)}`;
    case "tukar_jadwal":
      return "/jadwal-ujian/tukar-jadwal";
    default:
      return null;
  }
}

/**
 * Memperjelas format pesan notifikasi lama (yang belum memiliki markup **bold**)
 * agar pelaku dan nama entitas langsung menonjol saat di-scan.
 */
export function formatNotificationMessageForDisplay(message: string): string {
  if (!message || message.includes("**")) {
    return message;
  }

  const patterns: Array<[RegExp, string]> = [
    [
      /^Anda diundang ke project (.+) oleh (.+)$/,
      "**$2** mengundang Anda ke project **$1**",
    ],
    [
      /^(.+) mention Anda di project (.+)$/,
      "**$1** me-mention Anda di project **$2**",
    ],
    [
      /^(.+) meng-assign task "(.+)" di project (.+)$/,
      '**$1** menugaskan **"$2"** di project **$3**',
    ],
    [
      /^(.+) menyelesaikan task "(.+)" di project (.+)$/,
      '**$1** menyelesaikan **"$2"** di project **$3**',
    ],
    [
      /^Anda menerima disposisi dari (.+) untuk surat: (.+)$/,
      "**$1** mengirim disposisi untuk surat **$2**",
    ],
    [
      /^Disposisi untuk "(.+)" akan berakhir dalam (\d+ hari)$/,
      'Disposisi **"$1"** akan berakhir dalam **$2**',
    ],
    [
      /^(.+) meminta persetujuan untuk surat: (.+)$/,
      "**$1** meminta persetujuan surat **$2**",
    ],
    [
      /^(.+) meminta revisi untuk "(.+)"\. Catatan: (.+)$/,
      '**$1** meminta revisi **"$2"** — $3',
    ],
    [
      /^Surat "(.+)" telah selesai dengan nomor (.+)$/,
      'Surat **"$1"** telah selesai dengan nomor **$2**',
    ],
    [
      /^Surat "(.+)" telah selesai$/,
      'Surat **"$1"** telah selesai',
    ],
    [
      /^Surat masuk baru "(.+)" dari (.+)$/,
      'Surat masuk **"$1"** dari **$2**',
    ],
    [
      /^Batch ([^\s]+) (.+) oleh ([^.]+)\. Status: (.+)\.$/,
      "Batch **$1** $2 oleh **$3** · **$4**",
    ],
  ];

  for (const [regex, replacement] of patterns) {
    if (regex.test(message)) {
      return message.replace(regex, replacement);
    }
  }

  return message;
}

export function buildProjectInvitationNotification(
  actorName: string,
  invitedProjects: Array<{ id: string; title: string }>,
): {
  title: string;
  message: string;
  entitasType: "project" | "project_list";
  entitasId: string;
} {
  if (invitedProjects.length === 1) {
    const first = invitedProjects[0]!;
    return {
      title: "Undangan Project",
      message: `**${actorName}** mengundang Anda ke project **${first.title}**`,
      entitasType: "project",
      entitasId: first.id,
    };
  }

  const titles = invitedProjects.map((item) => item.title);
  const preview =
    titles.length === 2
      ? `**${titles[0]}** dan **${titles[1]}**`
      : `**${titles[0]}**, **${titles[1]}**, dan ${titles.length - 2} lainnya`;

  return {
    title: "Undangan Project",
    message: `**${actorName}** mengundang Anda ke **${invitedProjects.length} project**: ${preview}`,
    entitasType: "project_list",
    entitasId: "bulk",
  };
}

export function formatFullJakartaDateTime(date: string | Date): string {
  const target = typeof date === "string" ? new Date(date) : date;
  return `${new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: APP_TIME_ZONE,
  }).format(target)} WIB`;
}
