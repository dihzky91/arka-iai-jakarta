import type { Capability } from "@/lib/rbac/capabilities";

export type QuickActionId =
  | "catat_surat_masuk"
  | "buat_surat_keluar"
  | "buka_disposisi"
  | "generate_nomor_surat"
  | "cek_absensi"
  | "ajukan_cuti"
  | "approval_cuti"
  | "penugasan_lembur"
  | "kelola_projects"
  | "kelola_kegiatan"
  | "proses_honorarium"
  | "ajukan_honorarium"
  | "kelola_jadwal_ujian"
  | "atur_pengawas_ujian"
  | "pengaturan_ujian";

export type QuickActionIconKey =
  | "inbox"
  | "send"
  | "mail"
  | "file_text"
  | "timer"
  | "calendar_off"
  | "check_square"
  | "briefcase"
  | "folder_kanban"
  | "award"
  | "banknote"
  | "calendar_days"
  | "users"
  | "settings";

export interface DashboardQuickActionItem {
  id: QuickActionId;
  href: string;
  label: string;
  description: string;
  iconKey: QuickActionIconKey;
  category:
    | "kepegawaian"
    | "persuratan"
    | "projects"
    | "sertifikat"
    | "keuangan"
    | "ujian";
}

interface QuickActionRule extends DashboardQuickActionItem {
  /** User wajib memiliki minimal salah satu capability dalam daftar ini (atau Super Admin). */
  anyOfCapabilities: readonly Capability[];
  /** Jika true, disembunyikan ketika action dengan ID `supersededBy` sudah aktif (mencegah duplikasi). */
  supersededBy?: QuickActionId;
}

const RINGKASAN_QUICK_ACTION_RULES: readonly QuickActionRule[] = [
  {
    id: "cek_absensi",
    href: "/absensi",
    label: "Absensi & Rekap",
    description: "Cek kehadiran efektif atau ajukan koreksi.",
    iconKey: "timer",
    category: "kepegawaian",
    anyOfCapabilities: ["absensi:view", "absensi:report_all"],
  },
  {
    id: "ajukan_cuti",
    href: "/cuti",
    label: "Ajukan Cuti",
    description: "Buat atau pantau pengajuan cuti pribadi.",
    iconKey: "calendar_off",
    category: "kepegawaian",
    anyOfCapabilities: ["cuti:create"],
  },
  {
    id: "approval_cuti",
    href: "/cuti?tab=approval",
    label: "Persetujuan Cuti",
    description: "Tinjau permohonan cuti yang menunggu.",
    iconKey: "check_square",
    category: "kepegawaian",
    anyOfCapabilities: ["cuti:approve"],
  },
  {
    id: "penugasan_lembur",
    href: "/lembur",
    label: "Penugasan & Lembur",
    description: "Kelola penugasan luar jadwal dan lembur.",
    iconKey: "briefcase",
    category: "kepegawaian",
    anyOfCapabilities: ["lembur:create", "lembur:approve", "lembur:view"],
  },
  {
    id: "catat_surat_masuk",
    href: "/surat-masuk",
    label: "Catat Surat Masuk",
    description: "Input dan arsipkan surat masuk baru.",
    iconKey: "inbox",
    category: "persuratan",
    anyOfCapabilities: ["surat_masuk:create"],
  },
  {
    id: "buat_surat_keluar",
    href: "/surat-keluar",
    label: "Buat Surat Keluar",
    description: "Susun draft dan proses persetujuan.",
    iconKey: "send",
    category: "persuratan",
    anyOfCapabilities: ["surat_keluar:create"],
  },
  {
    id: "buka_disposisi",
    href: "/disposisi",
    label: "Buka Disposisi",
    description: "Tindak lanjuti instruksi disposisi aktif.",
    iconKey: "mail",
    category: "persuratan",
    anyOfCapabilities: ["disposisi:view", "disposisi:create", "disposisi:manage"],
  },
  {
    id: "kelola_projects",
    href: "/projects",
    label: "Buka Projects",
    description: "Pantau task dan progres project.",
    iconKey: "folder_kanban",
    category: "projects",
    anyOfCapabilities: ["projects:view", "projects:create"],
  },
  {
    id: "kelola_kegiatan",
    href: "/sertifikat/kegiatan",
    label: "Kelola Kegiatan",
    description: "Atur kegiatan dan peserta sertifikat.",
    iconKey: "award",
    category: "sertifikat",
    anyOfCapabilities: ["sertifikat:manage"],
  },
  {
    id: "proses_honorarium",
    href: "/keuangan/honorarium",
    label: "Proses Honorarium",
    description: "Verifikasi dan proses pembayaran batch.",
    iconKey: "banknote",
    category: "keuangan",
    anyOfCapabilities: [
      "keuangan:process",
      "keuangan:pay",
      "honorarium:verify",
      "honorarium:pay",
    ],
  },
  {
    id: "ajukan_honorarium",
    href: "/jadwal-otomatis/honorarium",
    label: "Pengajuan Honorarium",
    description: "Siapkan dan kirim batch honorarium.",
    iconKey: "banknote",
    category: "keuangan",
    anyOfCapabilities: ["honorarium:submit"],
    supersededBy: "proses_honorarium",
  },
];

const PERSURATAN_TAB_ACTION_RULES: readonly QuickActionRule[] = [
  {
    id: "catat_surat_masuk",
    href: "/surat-masuk",
    label: "Catat surat masuk",
    description: "Input dan arsipkan surat baru.",
    iconKey: "inbox",
    category: "persuratan",
    anyOfCapabilities: ["surat_masuk:create"],
  },
  {
    id: "buat_surat_keluar",
    href: "/surat-keluar",
    label: "Buat surat keluar",
    description: "Susun draft dan proses persetujuan.",
    iconKey: "send",
    category: "persuratan",
    anyOfCapabilities: ["surat_keluar:create"],
  },
  {
    id: "buka_disposisi",
    href: "/disposisi",
    label: "Buka disposisi",
    description: "Tindak lanjuti instruksi aktif.",
    iconKey: "mail",
    category: "persuratan",
    anyOfCapabilities: ["disposisi:view", "disposisi:create", "disposisi:manage"],
  },
  {
    id: "generate_nomor_surat",
    href: "/nomor-surat",
    label: "Generate nomor surat",
    description: "Kelola counter dan penomoran.",
    iconKey: "file_text",
    category: "persuratan",
    anyOfCapabilities: ["nomor_surat:generate", "nomor_surat:manage"],
  },
];

const UJIAN_TAB_ACTION_RULES: readonly QuickActionRule[] = [
  {
    id: "kelola_jadwal_ujian",
    href: "/jadwal-ujian",
    label: "Kelola jadwal ujian",
    description: "Buka daftar jadwal dan detail pelaksanaan.",
    iconKey: "calendar_days",
    category: "ujian",
    anyOfCapabilities: ["jadwal_ujian:view", "jadwal_ujian:manage"],
  },
  {
    id: "atur_pengawas_ujian",
    href: "/jadwal-ujian/pengawas",
    label: "Atur pengawas",
    description: "Kelola pengawas dan kapasitas penugasan.",
    iconKey: "users",
    category: "ujian",
    anyOfCapabilities: ["jadwal_ujian:manage"],
  },
  {
    id: "pengaturan_ujian",
    href: "/jadwal-otomatis/master-data?tab=pengaturan-ujian",
    label: "Pengaturan ujian",
    description: "Cek konfigurasi operasional ujian.",
    iconKey: "settings",
    category: "ujian",
    anyOfCapabilities: ["jadwal_ujian:configure", "jadwal_pelatihan:configure"],
  },
];

function evaluateQuickActionRules(
  rules: readonly QuickActionRule[],
  params: {
    capabilities: readonly Capability[];
    isSuperAdmin: boolean;
    /** Bila false, tombol absensi disembunyikan untuk akun nonaktif. Default true. */
    hasActiveAttendance?: boolean;
  },
): DashboardQuickActionItem[] {
  const { capabilities, isSuperAdmin, hasActiveAttendance = true } = params;
  const capSet = new Set(capabilities);

  const permitted = rules.filter((rule) => {
    if (rule.id === "cek_absensi" && !hasActiveAttendance) {
      return false;
    }
    if (isSuperAdmin) return true;
    return rule.anyOfCapabilities.some((cap) => capSet.has(cap));
  });

  const activeIds = new Set(permitted.map((r) => r.id));

  return permitted
    .filter((rule) => !rule.supersededBy || !activeIds.has(rule.supersededBy))
    .map(({ id, href, label, description, iconKey, category }) => ({
      id,
      href,
      label,
      description,
      iconKey,
      category,
    }));
}

export function resolveDashboardQuickActions(params: {
  capabilities: readonly Capability[];
  isSuperAdmin: boolean;
  hasActiveAttendance?: boolean;
}): DashboardQuickActionItem[] {
  return evaluateQuickActionRules(RINGKASAN_QUICK_ACTION_RULES, params);
}

export function resolvePersuratanQuickActions(params: {
  capabilities: readonly Capability[];
  isSuperAdmin: boolean;
}): DashboardQuickActionItem[] {
  return evaluateQuickActionRules(PERSURATAN_TAB_ACTION_RULES, params);
}

export function resolveUjianQuickActions(params: {
  capabilities: readonly Capability[];
  isSuperAdmin: boolean;
}): DashboardQuickActionItem[] {
  return evaluateQuickActionRules(UJIAN_TAB_ACTION_RULES, params);
}
