import type { Capability } from "@/lib/rbac/capabilities";

export interface DashboardWidgetDef {
  key: string;
  label: string;
  category: "project" | "persuratan" | "kepegawaian" | "sertifikat" | "keuangan" | "general";
  mode: "project" | "admin" | "both";
  requiredCapability?: Capability;
  /** Jika true, widget ini selalu tampil dan tidak bisa di-hide */
  alwaysVisible?: boolean;
}

/**
 * Registry semua widget yang tersedia di dashboard.
 * Urutan di sini = default sort order.
 */
export const DASHBOARD_WIDGETS: DashboardWidgetDef[] = [
  // Project-centric widgets
  { key: "quick_stats", label: "Statistik Cepat", category: "project", mode: "project", requiredCapability: "projects:view", alwaysVisible: true },
  { key: "projects_overview", label: "Projects Overview", category: "project", mode: "project", requiredCapability: "projects:view" },
  { key: "tasks_overview", label: "Semua Task", category: "project", mode: "project", requiredCapability: "projects:view" },
  { key: "my_tasks", label: "Task Saya", category: "project", mode: "project", requiredCapability: "projects:view" },
  { key: "upcoming_events", label: "Event Mendatang", category: "general", mode: "project", requiredCapability: "calendar:view" },

  // Admin/overview widgets
  { key: "metric_persuratan", label: "Kartu Surat Masuk", category: "persuratan", mode: "admin", requiredCapability: "surat_masuk:view" },
  { key: "metric_kepegawaian", label: "Kartu Kepegawaian", category: "kepegawaian", mode: "admin", requiredCapability: "absensi:view" },
  { key: "metric_sertifikat", label: "Kartu Sertifikat", category: "sertifikat", mode: "admin", requiredCapability: "sertifikat:view" },
  { key: "metric_keuangan", label: "Kartu Keuangan", category: "keuangan", mode: "admin", requiredCapability: "keuangan:view" },
  { key: "antrean_persuratan", label: "Antrean Persuratan", category: "persuratan", mode: "admin", requiredCapability: "surat_masuk:view" },

  // General widgets
  { key: "clock_in_out", label: "Absensi Harian (Clock In/Out)", category: "kepegawaian", mode: "both", requiredCapability: "absensi:view" },
  { key: "quick_actions", label: "Aksi Cepat", category: "general", mode: "both" },
];

export type WidgetKey = (typeof DASHBOARD_WIDGETS)[number]["key"];

/**
 * Default widget keys untuk project-centric view (staff/pejabat).
 */
export const DEFAULT_PROJECT_CENTRIC_WIDGETS: string[] = [
  "clock_in_out",
  "quick_stats",
  "projects_overview",
  "tasks_overview",
  "my_tasks",
  "upcoming_events",
  "quick_actions",
];

/**
 * Default widget keys untuk admin/superadmin view.
 */
export const DEFAULT_ADMIN_WIDGETS: string[] = [
  "clock_in_out",
  "metric_persuratan",
  "metric_kepegawaian",
  "metric_sertifikat",
  "metric_keuangan",
  "antrean_persuratan",
  "quick_actions",
];

export interface UserWidgetPreference {
  widgetKey: string;
  visible: boolean;
  sortOrder: number;
}

/**
 * Resolve widget mana yang tampil berdasarkan:
 * 1. Mode dashboard (project-centric vs admin overview)
 * 2. User preference (jika ada)
 * 3. Default berdasarkan role & capability user
 */
export function resolveVisibleWidgets(
  preferences: UserWidgetPreference[] | null,
  capabilities: Capability[],
  isSuperAdmin: boolean,
  isProjectCentric: boolean,
): { key: string; visible: boolean; sortOrder: number }[] {
  const capSet = new Set(capabilities);
  const targetMode = isProjectCentric ? "project" : "admin";

  // Filter widgets yang sesuai mode & user punya akses
  const accessibleWidgets = DASHBOARD_WIDGETS.filter(
    (w) =>
      (w.mode === targetMode || w.mode === "both") &&
      (isSuperAdmin ||
        !w.requiredCapability ||
        capSet.has(w.requiredCapability)),
  );

  // Jika user punya preference, pakai itu
  if (preferences && preferences.length > 0) {
    const prefMap = new Map(preferences.map((p) => [p.widgetKey, p]));

    return accessibleWidgets
      .map((w, idx) => {
        const pref = prefMap.get(w.key);
        return {
          key: w.key,
          visible: w.alwaysVisible ? true : (pref?.visible ?? true),
          sortOrder: pref?.sortOrder ?? idx,
        };
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  // Default berdasarkan role
  const defaultKeys = isProjectCentric
    ? DEFAULT_PROJECT_CENTRIC_WIDGETS
    : DEFAULT_ADMIN_WIDGETS;

  const defaultSet = new Set(defaultKeys);

  return accessibleWidgets
    .map((w, idx) => ({
      key: w.key,
      visible: defaultSet.has(w.key),
      sortOrder: idx,
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}
