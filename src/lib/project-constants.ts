export const PROJECT_TYPES = [
  "Workshop",
  "Seminar",
  "Lokakarya",
  "Pelatihan",
  "Lainnya",
  "brevet_ab",
  "brevet_c",
  "bfa",
] as const;

export const PROJECT_STATUSES = [
  "not_started",
  "in_progress",
  "on_hold",
  "completed",
  "cancelled",
] as const;

export const PROJECT_MEMBER_ROLES = [
  "owner",
  "manager",
  "member",
  "viewer",
] as const;

export const PROJECT_TASK_STATUSES = ["todo", "in_progress", "done"] as const;

export const TIPE_PELAKSANAAN = ["online", "offline", "hybrid"] as const;

export const PROJECT_TYPE_LABELS: Record<string, string> = {
  Workshop: "Workshop",
  Seminar: "Seminar",
  Lokakarya: "Lokakarya",
  Pelatihan: "Pelatihan",
  Lainnya: "Lainnya",
  brevet_ab: "Brevet AB",
  brevet_c: "Brevet C",
  bfa: "BFA",
};

export const PROJECT_FILE_CATEGORIES = [
  "materi",
  "administrasi",
  "keuangan",
  "dokumentasi",
  "lainnya",
] as const;

export type ProjectFileCategory = (typeof PROJECT_FILE_CATEGORIES)[number];

export const PROJECT_FILE_CATEGORY_LABELS: Record<ProjectFileCategory, string> = {
  materi: "Materi",
  administrasi: "Administrasi / TOR",
  keuangan: "Keuangan / Bukti Bayar",
  dokumentasi: "Dokumentasi",
  lainnya: "Lainnya",
};

export type ProjectType = (typeof PROJECT_TYPES)[number];
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export type ProjectMemberRole = (typeof PROJECT_MEMBER_ROLES)[number];
export type ProjectTaskStatus = (typeof PROJECT_TASK_STATUSES)[number];
export type TipePelaksanaan = (typeof TIPE_PELAKSANAAN)[number];
