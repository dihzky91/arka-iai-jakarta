export type ColorThemeId =
  | "ocean"
  | "emerald"
  | "violet"
  | "rose"
  | "amber"
  | "teal"
  | "indigo"
  | "solarized"
  | "pine"
  | "kimbie"
  | "midnight"
  | "obsidian"
  | "coral"
  | "sage"
  | "slate"
  | "sky"
  | "magenta"
  | "crimson"
  | "dracula"
  | "nord"
  | "espresso"
  | "lavender"
  | "peach"
  | "mint"
  | "sand"
  | "tokyo"
  | "monokai"
  | "graphite"
  | "abyss";

export interface ColorThemePreset {
  id: ColorThemeId;
  label: string;
  /** Hex color used for the dot preview in the picker UI */
  previewHex: string;
  /** Whether this preset activates dark mode */
  isDark: boolean;
}

export const COLOR_THEME_PRESETS: ColorThemePreset[] = [
  { id: "ocean", label: "Ocean", previewHex: "#3b82f6", isDark: false },
  { id: "emerald", label: "Emerald", previewHex: "#10b981", isDark: false },
  { id: "violet", label: "Violet", previewHex: "#8b5cf6", isDark: false },
  { id: "rose", label: "Rose", previewHex: "#f43f5e", isDark: false },
  { id: "amber", label: "Amber", previewHex: "#f59e0b", isDark: false },
  { id: "teal", label: "Teal", previewHex: "#14b8a6", isDark: false },
  { id: "indigo", label: "Indigo", previewHex: "#1e3a5f", isDark: false },
  { id: "solarized", label: "Solarized", previewHex: "#fdf6e3", isDark: false },
  { id: "coral", label: "Coral", previewHex: "#ea580c", isDark: false },
  { id: "sage", label: "Sage", previewHex: "#4d7c0f", isDark: false },
  { id: "slate", label: "Slate", previewHex: "#475569", isDark: false },
  { id: "sky", label: "Sky", previewHex: "#0ea5e9", isDark: false },
  { id: "magenta", label: "Magenta", previewHex: "#c026d3", isDark: false },
  { id: "lavender", label: "Lavender", previewHex: "#818cf8", isDark: false },
  { id: "peach", label: "Peach", previewHex: "#fb923c", isDark: false },
  { id: "mint", label: "Mint", previewHex: "#34d399", isDark: false },
  { id: "sand", label: "Sand", previewHex: "#a89078", isDark: false },
  { id: "pine", label: "Pine", previewHex: "#1a3a3a", isDark: true },
  { id: "kimbie", label: "Kimbie", previewHex: "#221a0f", isDark: true },
  { id: "midnight", label: "Midnight", previewHex: "#6366f1", isDark: true },
  { id: "obsidian", label: "Obsidian", previewHex: "#64748b", isDark: true },
  { id: "crimson", label: "Crimson", previewHex: "#9f1239", isDark: true },
  { id: "dracula", label: "Dracula", previewHex: "#282a36", isDark: true },
  { id: "nord", label: "Nord", previewHex: "#2e3440", isDark: true },
  { id: "espresso", label: "Espresso", previewHex: "#2d1f18", isDark: true },
  { id: "tokyo", label: "Tokyo Night", previewHex: "#1a1b26", isDark: true },
  { id: "monokai", label: "Monokai", previewHex: "#272822", isDark: true },
  { id: "graphite", label: "Graphite", previewHex: "#18181b", isDark: true },
  { id: "abyss", label: "Abyss", previewHex: "#0b192c", isDark: true },
];

export const DEFAULT_COLOR_THEME: ColorThemeId = "ocean";

export const COLOR_THEME_IDS = COLOR_THEME_PRESETS.map((p) => p.id);

export function getColorThemePreset(id: ColorThemeId): ColorThemePreset | undefined {
  return COLOR_THEME_PRESETS.find((p) => p.id === id);
}

export function isValidColorThemeId(value: string): value is ColorThemeId {
  return COLOR_THEME_IDS.includes(value as ColorThemeId);
}
