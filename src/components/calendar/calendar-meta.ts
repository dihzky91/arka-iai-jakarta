import type { CalendarFeedCategory } from "@/server/actions/calendar";

export interface CategoryMeta {
  label: string;
  shortLabel: string;
  dotClass: string;
  badgeClass: string;
  pillClass: string;
  borderAccentClass: string;
  scoped?: boolean;
  defaultVisible: boolean;
}

export const CALENDAR_CATEGORY_ORDER: CalendarFeedCategory[] = [
  "hari_libur",
  "ujian",
  "ujian_pengawas",
  "admin_jaga",
  "kelas_pelatihan",
  "cuti",
  "lembur",
  "penugasan",
  "project",
  "disposisi_deadline",
  "surat_deadline",
  "rapat",
  "reminder",
  "other",
];

export const CALENDAR_CATEGORY_META: Record<CalendarFeedCategory, CategoryMeta> = {
  hari_libur: {
    label: "Libur & Cuti Bersama",
    shortLabel: "Libur",
    dotClass: "bg-red-500",
    badgeClass: "bg-red-500 text-white",
    pillClass:
      "bg-red-500/12 text-red-700 dark:bg-red-500/20 dark:text-red-300 border-red-500/25",
    borderAccentClass: "border-l-red-500",
    defaultVisible: true,
  },
  ujian: {
    label: "Ujian",
    shortLabel: "Ujian",
    dotClass: "bg-rose-500",
    badgeClass: "bg-rose-500 text-white",
    pillClass:
      "bg-rose-500/12 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 border-rose-500/25",
    borderAccentClass: "border-l-rose-500",
    defaultVisible: true,
  },
  ujian_pengawas: {
    label: "Pengawas",
    shortLabel: "Pengawas",
    dotClass: "bg-orange-500",
    badgeClass: "bg-orange-500 text-white",
    pillClass:
      "bg-orange-500/12 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300 border-orange-500/25",
    borderAccentClass: "border-l-orange-500",
    defaultVisible: true,
  },
  admin_jaga: {
    label: "Admin Jaga",
    shortLabel: "Admin Jaga",
    dotClass: "bg-cyan-500",
    badgeClass: "bg-cyan-600 text-white",
    pillClass:
      "bg-cyan-500/12 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300 border-cyan-500/25",
    borderAccentClass: "border-l-cyan-500",
    defaultVisible: true,
  },
  kelas_pelatihan: {
    label: "Jadwal Kelas",
    shortLabel: "Kelas",
    dotClass: "bg-teal-500",
    badgeClass: "bg-teal-600 text-white",
    pillClass:
      "bg-teal-500/12 text-teal-800 dark:bg-teal-500/20 dark:text-teal-300 border-teal-500/25",
    borderAccentClass: "border-l-teal-500",
    defaultVisible: true,
  },
  cuti: {
    label: "Cuti Pegawai",
    shortLabel: "Cuti",
    dotClass: "bg-emerald-500",
    badgeClass: "bg-emerald-600 text-white",
    pillClass:
      "bg-emerald-500/12 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 border-emerald-500/25",
    borderAccentClass: "border-l-emerald-500",
    defaultVisible: true,
  },
  lembur: {
    label: "Lembur",
    shortLabel: "Lembur",
    dotClass: "bg-violet-500",
    badgeClass: "bg-violet-600 text-white",
    pillClass:
      "bg-violet-500/12 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300 border-violet-500/25",
    borderAccentClass: "border-l-violet-500",
    scoped: true,
    defaultVisible: true,
  },
  penugasan: {
    label: "Penugasan",
    shortLabel: "Penugasan",
    dotClass: "bg-fuchsia-500",
    badgeClass: "bg-fuchsia-600 text-white",
    pillClass:
      "bg-fuchsia-500/12 text-fuchsia-800 dark:bg-fuchsia-500/20 dark:text-fuchsia-300 border-fuchsia-500/25",
    borderAccentClass: "border-l-fuchsia-500",
    scoped: true,
    defaultVisible: true,
  },
  project: {
    label: "Project & Milestone",
    shortLabel: "Project",
    dotClass: "bg-indigo-500",
    badgeClass: "bg-indigo-600 text-white",
    pillClass:
      "bg-indigo-500/12 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300 border-indigo-500/25",
    borderAccentClass: "border-l-indigo-500",
    defaultVisible: true,
  },
  disposisi_deadline: {
    label: "Deadline Disposisi",
    shortLabel: "Disposisi",
    dotClass: "bg-amber-500",
    badgeClass: "bg-amber-500 text-white",
    pillClass:
      "bg-amber-500/12 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 border-amber-500/25",
    borderAccentClass: "border-l-amber-500",
    defaultVisible: true,
  },
  surat_deadline: {
    label: "Deadline Surat",
    shortLabel: "Surat",
    dotClass: "bg-blue-500",
    badgeClass: "bg-blue-600 text-white",
    pillClass:
      "bg-blue-500/12 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300 border-blue-500/25",
    borderAccentClass: "border-l-blue-500",
    defaultVisible: true,
  },
  rapat: {
    label: "Rapat",
    shortLabel: "Rapat",
    dotClass: "bg-purple-500",
    badgeClass: "bg-purple-600 text-white",
    pillClass:
      "bg-purple-500/12 text-purple-800 dark:bg-purple-500/20 dark:text-purple-300 border-purple-500/25",
    borderAccentClass: "border-l-purple-500",
    defaultVisible: true,
  },
  reminder: {
    label: "Pengingat",
    shortLabel: "Pengingat",
    dotClass: "bg-green-500",
    badgeClass: "bg-green-600 text-white",
    pillClass:
      "bg-green-500/12 text-green-800 dark:bg-green-500/20 dark:text-green-300 border-green-500/25",
    borderAccentClass: "border-l-green-500",
    defaultVisible: true,
  },
  other: {
    label: "Lainnya",
    shortLabel: "Lainnya",
    dotClass: "bg-slate-500",
    badgeClass: "bg-slate-600 text-white",
    pillClass:
      "bg-slate-500/12 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300 border-slate-500/25",
    borderAccentClass: "border-l-slate-500",
    defaultVisible: true,
  },
};
