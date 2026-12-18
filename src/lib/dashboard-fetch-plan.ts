import type { Capability } from "@/lib/rbac/capabilities";

export type DashboardTab = "ringkasan" | "persuratan" | "kepegawaian" | "sertifikat" | "keuangan" | "ujian" | "analitik";
const TAB_CAPS: Record<Exclude<DashboardTab, "ringkasan">, Capability[]> = {
  persuratan: ["surat_masuk:view", "surat_keluar:view", "disposisi:view"],
  kepegawaian: ["absensi:view", "cuti:view"],
  sertifikat: ["sertifikat:view"],
  keuangan: ["keuangan:view"],
  ujian: ["jadwal_ujian:view"],
  analitik: ["surat_masuk:view", "surat_keluar:view", "disposisi:view", "pegawai:view"],
};

export function canOpenDashboardTab(tab: DashboardTab, capabilities: Capability[], isSuperAdmin: boolean) {
  if (tab === "ringkasan" || isSuperAdmin) return true;
  return tab === "analitik"
    ? TAB_CAPS.analitik.every(cap => capabilities.includes(cap))
    : TAB_CAPS[tab].some(cap => capabilities.includes(cap));
}

export function resolveDashboardTab(value: unknown, capabilities: Capability[], isSuperAdmin: boolean): DashboardTab {
  if (typeof value !== "string") return "ringkasan";
  if (value === "ringkasan") return value;
  if (!Object.prototype.hasOwnProperty.call(TAB_CAPS, value)) return "ringkasan";
  const tab = value as DashboardTab;
  return canOpenDashboardTab(tab, capabilities, isSuperAdmin) ? tab : "ringkasan";
}

export type RoleDashboardSelection = {
  persuratan: boolean; kepegawaian: boolean; sertifikat: boolean; keuangan: boolean;
  stats: boolean; ujian: boolean; recentSuratMasuk: boolean; recentDisposisi: boolean;
  pendingCuti: boolean; pendingBatches: boolean; announcements: boolean;
};

export function roleDashboardSelection(tab: DashboardTab, visible: readonly string[]): RoleDashboardSelection {
  const summary = tab === "ringkasan";
  const has = (key: string) => summary && visible.includes(key);
  return {
    persuratan: tab === "persuratan" || has("metric_persuratan") || has("needs_attention"),
    kepegawaian: tab === "kepegawaian" || has("metric_kepegawaian") || has("needs_attention") || has("quick_actions"),
    sertifikat: tab === "sertifikat" || has("metric_sertifikat"),
    keuangan: tab === "keuangan" || has("metric_keuangan") || has("needs_attention"),
    stats: tab === "analitik", ujian: tab === "ujian",
    recentSuratMasuk: tab === "persuratan" || has("antrean_persuratan"),
    recentDisposisi: tab === "persuratan", pendingCuti: tab === "kepegawaian",
    pendingBatches: tab === "keuangan", announcements: has("needs_attention") || has("quick_stats"),
  };
}

/** `agenda` = hanya hari ini (quick_stats/today_agenda); `upcoming` = rentang 8 hari WIB (upcoming_events). */
export type ProjectDashboardSelection = { tasks: boolean; projects: boolean; myTasks: boolean; agenda: boolean; upcoming: boolean; announcements: boolean };
export function projectDashboardSelection(visible: readonly string[]): ProjectDashboardSelection {
  const has = (key: string) => visible.includes(key);
  return {
    tasks: has("quick_stats") || has("tasks_overview") || has("needs_attention"),
    projects: has("projects_overview"), myTasks: has("my_tasks"),
    agenda: has("quick_stats") || has("today_agenda"),
    upcoming: has("upcoming_events"),
    announcements: has("quick_stats") || has("needs_attention"),
  };
}
