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
  // needs_attention: isinya sudah disaring server per capability, tanpa gate tunggal.
  { key: "needs_attention", label: "Perlu Perhatian", category: "general", mode: "both" },
  { key: "today_agenda", label: "Agenda Hari Ini", category: "general", mode: "project", requiredCapability: "calendar:view" },
  { key: "clock_in_out", label: "Absensi Harian (Clock In/Out)", category: "kepegawaian", mode: "both", requiredCapability: "absensi:view" },
  { key: "quick_actions", label: "Aksi Cepat", category: "general", mode: "both" },
];

export type WidgetKey = (typeof DASHBOARD_WIDGETS)[number]["key"];

/**
 * Default widget keys untuk project-centric view (staff/pejabat).
 * Urutan array = urutan tampil default.
 */
export const DEFAULT_PROJECT_CENTRIC_WIDGETS: string[] = [
  "clock_in_out",
  "quick_actions",
  "quick_stats",
  "needs_attention",
  "today_agenda",
  "upcoming_events",
  "my_tasks",
  "projects_overview",
  "tasks_overview",
];

/**
 * Default widget keys untuk admin/superadmin view.
 */
export const DEFAULT_ADMIN_WIDGETS: string[] = [
  "clock_in_out",
  "quick_actions",
  "metric_persuratan",
  "metric_kepegawaian",
  "metric_sertifikat",
  "metric_keuangan",
  "needs_attention",
  "antrean_persuratan",
];

/** Widget yang belum ada sebelum DV-03; absennya menandai preferensi lama. */
const DV03_WIDGET_KEYS = new Set(["needs_attention", "today_agenda"]);

export interface UserWidgetPreference {
  widgetKey: string;
  visible: boolean;
  sortOrder: number;
}

export interface ResolvedWidget {
  key: string;
  visible: boolean;
  sortOrder: number;
  alwaysVisible: boolean;
}

export function canAccessWidget(
  widget: DashboardWidgetDef,
  capabilities: Capability[],
  isSuperAdmin: boolean,
): boolean {
  return isSuperAdmin || !widget.requiredCapability || capabilities.includes(widget.requiredCapability);
}

/**
 * Preferensi pra-DV-03 yang urutannya masih sama dengan registry lama tidak pernah
 * diurutkan pengguna (dulu posisi absensi tetap di atas). Urutan default dipakai.
 */
function isUntouchedLegacyOrder(preferences: UserWidgetPreference[]): boolean {
  if (preferences.some((p) => DV03_WIDGET_KEYS.has(p.widgetKey))) return false;
  const registry = DASHBOARD_WIDGETS.map((w) => w.key);
  const positions = [...preferences]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((p) => registry.indexOf(p.widgetKey));
  return positions.every((pos, i) => pos >= 0 && (i === 0 || pos > positions[i - 1]!));
}

/**
 * Resolve widget mana yang tampil berdasarkan:
 * 1. Mode dashboard (project-centric vs admin overview)
 * 2. User preference (jika ada), tanpa mengubah data tersimpan
 * 3. Default berdasarkan role & capability user
 * 4. PO-02: `clock_in_out` wajib tampil bila pengguna wajib absen
 */
export function resolveVisibleWidgets(
  preferences: UserWidgetPreference[] | null,
  capabilities: Capability[],
  isSuperAdmin: boolean,
  isProjectCentric: boolean,
  options: { attendanceRequired?: boolean } = {},
): ResolvedWidget[] {
  const targetMode = isProjectCentric ? "project" : "admin";
  const defaultKeys = isProjectCentric ? DEFAULT_PROJECT_CENTRIC_WIDGETS : DEFAULT_ADMIN_WIDGETS;
  const defaultRank = (key: string) => {
    const rank = defaultKeys.indexOf(key);
    return rank === -1 ? defaultKeys.length : rank;
  };

  const accessible = DASHBOARD_WIDGETS.filter(
    (w) =>
      (w.mode === targetMode || w.mode === "both") &&
      canAccessWidget(w, capabilities, isSuperAdmin),
  ).sort((a, b) => defaultRank(a.key) - defaultRank(b.key));

  const hasPreferences = Boolean(preferences && preferences.length > 0);
  const prefMap = new Map((preferences ?? []).map((p) => [p.widgetKey, p]));

  let ordered = accessible;
  if (hasPreferences && !isUntouchedLegacyOrder(preferences!)) {
    ordered = accessible
      .filter((w) => prefMap.has(w.key))
      .sort((a, b) => prefMap.get(a.key)!.sortOrder - prefMap.get(b.key)!.sortOrder);
    // Widget tanpa preferensi disisipkan setelah pendahulu default-nya,
    // tanpa mengubah urutan relatif pilihan lama.
    for (const widget of accessible) {
      if (prefMap.has(widget.key)) continue;
      const earlier = new Set(accessible.slice(0, accessible.indexOf(widget)).map((w) => w.key));
      let at = 0;
      ordered.forEach((w, i) => {
        if (earlier.has(w.key)) at = i + 1;
      });
      ordered.splice(at, 0, widget);
    }
  }

  return ordered.map((w, index) => {
    const alwaysVisible =
      Boolean(w.alwaysVisible) || (w.key === "clock_in_out" && Boolean(options.attendanceRequired));
    return {
      key: w.key,
      alwaysVisible,
      visible:
        alwaysVisible ||
        (hasPreferences ? (prefMap.get(w.key)?.visible ?? true) : defaultKeys.includes(w.key)),
      sortOrder: index,
    };
  });
}
