import {
  AlertTriangle,
  ArrowLeftRight,
  Award,
  Banknote,
  BadgeCheck,
  BarChart2,
  BarChart3,
  BookOpen,
  Building2,
  Calendar,
  CalendarDays,
  CalendarOff,
  ClipboardList,
  Clock,
  Columns3,
  Copy,
  FileSignature,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  FolderOpen,
  Hash,
  Inbox,
  Landmark,
  LayoutDashboard,
  Link2,
  Mail,
  Megaphone,
  MessageSquare,
  Presentation,
  ScrollText,
  Send,
  Settings,
  Trash2,
  ShieldCheck,
  Timer,
  UserCheck,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Capability } from "@/lib/rbac/capabilities";

export type NavRole = "admin" | "staff" | "pejabat" | "viewer";

export interface NavigationItem {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  statusLabel?: string;
  /** Jika diset, hanya role yang terdaftar di sini yang akan melihat item ini. */
  allowedRoles?: NavRole[];
  requiredCapability?: Capability;
  fallbackCapabilities?: Capability[];
  /** Hanya identitas di performance_access; super admin tidak otomatis melihat. */
  performanceOnly?: boolean;
  /** Sub-group label — ditampilkan sebagai separator di atas item pertama dalam group */
  group?: string;
}

export interface NavigationSection {
  title: string;
  icon: LucideIcon;
  collapsedHref?: string;
  items: NavigationItem[];
}

export interface NavigationAccess {
  userRole?: NavRole | null;
  userCapabilities: readonly Capability[];
  isSuperAdmin: boolean;
  logbookViewAllowed?: boolean;
  performanceAccess?: boolean;
}

export function getVisibleNavigationSections({
  userRole,
  userCapabilities,
  isSuperAdmin,
  logbookViewAllowed,
  performanceAccess,
}: NavigationAccess): NavigationSection[] {
  const capabilities = new Set(userCapabilities);

  return navigationSections
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) =>
          item.performanceOnly
            ? performanceAccess === true
            : (item.requiredCapability === "course_logbook:view" && logbookViewAllowed !== undefined)
            ? logbookViewAllowed
            : isSuperAdmin ||
          (item.requiredCapability
            ? capabilities.has(item.requiredCapability) ||
              item.fallbackCapabilities?.some((capability) =>
                capabilities.has(capability),
              ) === true
            : !item.allowedRoles ||
              (userRole && item.allowedRoles.includes(userRole))),
      ),
    }))
    .filter((section) => section.items.length > 0);
}

export const navigationSections: NavigationSection[] = [
  {
    title: "Utama",
    icon: LayoutDashboard,
    collapsedHref: "/dashboard",
    items: [
      {
        href: "/dashboard",
        label: "Dashboard",
        icon: LayoutDashboard,
        active: true,
      },
      {
        href: "/kalender",
        label: "Kalender",
        icon: CalendarDays,
        active: true,
        requiredCapability: "calendar:view",
      },
      {
        href: "/pengumuman",
        label: "Pengumuman",
        icon: Megaphone,
        active: true,
        requiredCapability: "announcement:view",
      },
      {
        href: "/chat",
        label: "Chat Internal",
        icon: MessageSquare,
        active: true,
      },
    ],
  },
  {
    title: "Projects",
    icon: FolderKanban,
    collapsedHref: "/projects",
    items: [
      {
        href: "/projects",
        label: "Semua Project",
        icon: FolderKanban,
        active: true,
        allowedRoles: ["admin", "staff", "pejabat"],
        requiredCapability: "projects:view",
      },
      {
        href: "/projects/kanban",
        label: "Kanban Board",
        icon: Columns3,
        active: true,
        allowedRoles: ["admin", "staff", "pejabat"],
        requiredCapability: "projects:view",
      },
      {
        href: "/projects/templates",
        label: "Templates",
        icon: Copy,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "projects:view",
      },
      {
        href: "/projects/timesheets",
        label: "Timesheets",
        icon: Timer,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "projects:view",
      },
      {
        href: "/projects/laporan",
        label: "Laporan",
        icon: BarChart3,
        active: true,
        allowedRoles: ["admin", "staff", "pejabat"],
        requiredCapability: "projects:view",
      },
    ],
  },
  {
    title: "Dokumen & Sheets",
    icon: FolderOpen,
    collapsedHref: "/dokumen",
    items: [
      {
        href: "/dokumen",
        label: "Repository Dokumen",
        icon: FolderOpen,
        active: true,
        requiredCapability: "dokumen:view",
      },
      {
        href: "/google-sheets",
        label: "Google Sheets",
        icon: FileSpreadsheet,
        active: true,
        requiredCapability: "sheets:view",
      },
    ],
  },
  {
    title: "Kepegawaian",
    icon: Users,
    collapsedHref: "/pegawai",
    items: [
      {
        href: "/pegawai",
        label: "Pegawai",
        icon: Users,
        active: true,
        allowedRoles: ["admin"],
        requiredCapability: "pegawai:view",
      },
      {
        href: "/divisi",
        label: "Divisi",
        icon: Building2,
        active: true,
        allowedRoles: ["admin"],
        requiredCapability: "divisi:view",
      },
      {
        href: "/absensi",
        label: "Absensi Karyawan",
        icon: Clock,
        active: true,
        requiredCapability: "absensi:view",
      },
      {
        href: "/cuti",
        label: "Pengajuan Cuti",
        icon: CalendarOff,
        active: true,
        requiredCapability: "cuti:view",
      },
      {
        href: "/lembur",
        label: "Penugasan",
        icon: Timer,
        active: true,
        requiredCapability: "lembur:view",
      },
      {
        href: "/cuti/kelola",
        label: "Kelola Saldo Cuti",
        icon: CalendarOff,
        active: true,
        allowedRoles: ["admin"],
        requiredCapability: "saldo_cuti:manage",
      },
      {
        href: "/penilaian",
        label: "Penilaian Kinerja",
        icon: ClipboardList,
        active: true,
        performanceOnly: true,
      },
      {
        href: "/people",
        label: "Direktori Pengajar",
        icon: UserCheck,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "ppl_evaluasi:view",
        fallbackCapabilities: ["jadwal_pelatihan:view"],
      },
    ],
  },
  {
    title: "Persuratan",
    icon: Mail,
    collapsedHref: "/surat-keluar",
    items: [
      {
        href: "/surat-keluar",
        label: "Surat Keluar",
        icon: Send,
        active: true,
        requiredCapability: "surat_keluar:view",
        // semua role yang login bisa lihat arsip
      },
      {
        href: "/surat-masuk",
        label: "Surat Masuk",
        icon: Inbox,
        active: true,
        requiredCapability: "surat_masuk:view",
      },
      {
        href: "/disposisi",
        label: "Disposisi",
        icon: Mail,
        active: true,
        requiredCapability: "disposisi:view",
      },
    ],
  },
  {
    title: "Sertifikat & Kegiatan",
    icon: Award,
    collapsedHref: "/sertifikat/kegiatan",
    items: [
      {
        href: "/sertifikat/kegiatan",
        label: "Kegiatan",
        icon: Award,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "sertifikat:view",
      },
      {
        href: "/sertifikat/nomor",
        label: "Penomoran Sertifikat",
        icon: Hash,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "sertifikat:manage",
      },
      {
        href: "/sertifikat/nomor/rekap",
        label: "Rekap Tahunan",
        icon: BarChart2,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "sertifikat:export",
      },
      {
        href: "/sertifikat/peserta",
        label: "Cari Peserta",
        icon: Users,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "sertifikat:view",
      },
      {
        href: "/sertifikat/penandatangan",
        label: "Penandatangan",
        icon: BadgeCheck,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "sertifikat:manage",
      },
      {
        href: "/sertifikat/template",
        label: "Template Sertifikat",
        icon: FileImage,
        active: true,
        allowedRoles: ["admin"],
        requiredCapability: "sertifikat:configure",
      },
      {
        href: "/sertifikat/analytics",
        label: "Analytics",
        icon: BarChart3,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "sertifikat:view",
      },
      {
        href: "/sertifikat/audit-log",
        label: "Audit Log",
        icon: ScrollText,
        active: true,
        allowedRoles: ["staff"],
        requiredCapability: "audit_log:manage",
      },
      {
        href: "/sertifikat/sampah",
        label: "Sampah",
        icon: Trash2,
        active: true,
        allowedRoles: ["admin"],
        requiredCapability: "sertifikat:configure",
      },
    ],
  },
  {
    title: "Program & Ujian",
    icon: CalendarDays,
    collapsedHref: "/jadwal-otomatis",
    items: [
      // — Operasional
      {
        href: "/jadwal-otomatis",
        label: "Kelas & Sesi",
        icon: Calendar,
        active: true,
        group: "Operasional",
        allowedRoles: ["admin", "staff"],
        requiredCapability: "jadwal_pelatihan:view",
      },
      {
        href: "/jadwal-ujian",
        label: "Jadwal Ujian",
        icon: ClipboardList,
        active: true,
        group: "Operasional",
        allowedRoles: ["admin", "staff"],
        requiredCapability: "jadwal_ujian:view",
      },
      {
        href: "/jadwal-ujian/penugasan",
        label: "Penugasan Pengawas",
        icon: UserCheck,
        active: true,
        group: "Operasional",
        requiredCapability: "jadwal_ujian:view",
      },
      {
        href: "/jadwal-ujian/admin-jaga",
        label: "Admin Jaga",
        icon: ShieldCheck,
        active: true,
        group: "Operasional",
        allowedRoles: ["admin", "staff"],
        requiredCapability: "jadwal_ujian:manage",
      },
      {
        href: "/jadwal-ujian/catatan-weekend",
        label: "Logbook Kursus",
        icon: BookOpen,
        active: true,
        group: "Operasional",
        allowedRoles: ["admin", "staff", "pejabat", "viewer"],
        requiredCapability: "course_logbook:view",
      },
      {
        href: "/jadwal-ujian/tukar-jadwal",
        label: "Tukar Jadwal",
        icon: ArrowLeftRight,
        active: true,
        group: "Operasional",
        allowedRoles: ["admin", "staff"],
        requiredCapability: "jadwal_ujian:view",
      },
      // — Monitoring
      {
        href: "/kalender",
        label: "Kalender",
        icon: CalendarDays,
        active: true,
        group: "Monitoring",
        requiredCapability: "calendar:view",
      },
      {
        href: "/jadwal-ujian/kesiapan",
        label: "Konflik & Kesiapan",
        icon: AlertTriangle,
        active: true,
        group: "Monitoring",
        allowedRoles: ["admin", "staff"],
        requiredCapability: "jadwal_ujian:view",
      },
      {
        href: "/jadwal-ujian/beban-kerja",
        label: "Beban Kerja",
        icon: BarChart2,
        active: true,
        group: "Monitoring",
        allowedRoles: ["admin", "staff"],
        requiredCapability: "jadwal_ujian:view",
      },
      // — Referensi
      {
        href: "/jadwal-otomatis/instruktur",
        label: "Instruktur",
        icon: Users,
        active: true,
        group: "Data Pengajar",
        allowedRoles: ["admin", "staff"],
        requiredCapability: "jadwal_pelatihan:manage",
      },
      {
        href: "/jadwal-ujian/pengawas",
        label: "Data Pengawas",
        icon: Users,
        active: true,
        group: "Data Pengajar",
        allowedRoles: ["admin", "staff"],
        requiredCapability: "jadwal_ujian:manage",
      },
      // — Master Data
      {
        href: "/jadwal-otomatis/master-data",
        label: "Master Data",
        icon: BookOpen,
        active: true,
        group: "Master Data",
        allowedRoles: ["admin", "staff"],
        requiredCapability: "jadwal_pelatihan:manage",
      },
    ],
  },
  {
    title: "Rekrutmen",
    icon: UserCheck,
    collapsedHref: "/jadwal-otomatis/tft",
    items: [
      {
        href: "/jadwal-otomatis/tft",
        label: "TFT / Rekrutmen",
        icon: UserCheck,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "tft:view",
      },
    ],
  },
  {
    title: "PPL & Evaluasi",
    icon: Presentation,
    collapsedHref: "/ppl-evaluasi",
    items: [
      {
        href: "/ppl-evaluasi",
        label: "Kegiatan PPL",
        icon: Presentation,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "ppl_evaluasi:view",
      },
      {
        href: "/ppl-evaluasi/narasumber",
        label: "Narasumber",
        icon: Users,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "ppl_evaluasi:view",
      },
      {
        href: "/ppl-evaluasi/kuesioner",
        label: "Kuesioner",
        icon: ClipboardList,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "ppl_evaluasi:manage",
      },
      {
        href: "/ppl-evaluasi/analytics",
        label: "Analytics Kehadiran",
        icon: BarChart3,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "ppl_evaluasi:view",
      },
      {
        href: "/ppl-evaluasi/analytics/perencanaan",
        label: "Perencanaan Program",
        icon: Calendar,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "ppl_evaluasi:view",
      },
      {
        href: "/ppl-evaluasi/analytics/narasumber",
        label: "Performa Narasumber",
        icon: UserCheck,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "ppl_evaluasi:view",
      },
      {
        href: "/ppl-evaluasi/tema",
        label: "Bank Tema",
        icon: BookOpen,
        active: true,
        allowedRoles: ["admin", "staff"],
        requiredCapability: "ppl_evaluasi:view",
      },
    ],
  },
  {
    title: "Keuangan",
    icon: Landmark,
    collapsedHref: "/keuangan",
    items: [
      {
        href: "/keuangan",
        label: "Dashboard Keuangan",
        icon: Landmark,
        active: true,
        requiredCapability: "keuangan:view",
        fallbackCapabilities: ["honorarium:view"],
      },
      {
        href: "/keuangan/honorarium/pengajuan",
        label: "Pengajuan Honorarium",
        icon: Banknote,
        active: true,
        requiredCapability: "honorarium:view",
        fallbackCapabilities: [
          "honorarium:submit",
          "jadwal_pelatihan:view",
          "keuangan:view",
        ],
      },
      {
        href: "/keuangan/honorarium",
        label: "Antrian Pembayaran",
        icon: Banknote,
        active: true,
        requiredCapability: "keuangan:view",
        fallbackCapabilities: [
          "honorarium:view",
          "honorarium:verify",
          "honorarium:pay",
        ],
      },
      {
        href: "/keuangan/honorarium/pengaturan-tarif",
        label: "Pengaturan Tarif",
        icon: Settings,
        active: true,
        requiredCapability: "honorarium:rate_manage",
        fallbackCapabilities: ["jadwal_pelatihan:manage", "keuangan:process"],
      },
    ],
  },
  {
    title: "Administrasi",
    icon: Settings,
    collapsedHref: "/nomor-surat",
    items: [
      {
        href: "/nomor-surat",
        label: "Nomor Surat",
        icon: Hash,
        active: true,
        allowedRoles: ["admin", "pejabat"],
        requiredCapability: "nomor_surat:view",
      },
      {
        href: "/pejabat",
        label: "Pejabat",
        icon: UserCog,
        active: true,
        allowedRoles: ["admin"],
        requiredCapability: "pejabat:view",
      },
      {
        href: "/pengaturan",
        label: "Pengaturan",
        icon: Settings,
        active: true,
        allowedRoles: ["admin"],
        requiredCapability: "pengaturan:view",
      },
      {
        href: "/pengaturan/mail-templates",
        label: "Mail Templates",
        icon: Mail,
        active: true,
        allowedRoles: ["admin"],
        requiredCapability: "mail_template:view",
      },
      {
        href: "/pengaturan/integrasi",
        label: "Integrasi Google",
        icon: Link2,
        active: true,
        allowedRoles: ["admin"],
        requiredCapability: "sheets:configure",
        fallbackCapabilities: ["pengaturan:manage"],
      },
      {
        href: "/audit-log",
        label: "Audit Log",
        icon: ShieldCheck,
        active: true,
        allowedRoles: ["admin"],
        requiredCapability: "audit_log:view",
      },
    ],
  },
];

export const navigationItems = navigationSections.flatMap((section) => section.items);

export function getNavigationItem(pathname: string) {
  return navigationItems
    .filter(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
    )
    .sort((a, b) => b.href.length - a.href.length)[0];
}

export interface NavigationBreadcrumb {
  sectionTitle: string;
  sectionHref?: string;
  itemLabel: string;
  itemHref?: string;
  subLabel?: string;
}

const SUB_SEGMENT_LABELS: Record<string, string> = {
  buat: "Buat Baru",
  baru: "Buat Baru",
  tambah: "Tambah",
  edit: "Edit",
  ubah: "Ubah",
  detail: "Detail",
  kelola: "Kelola",
};

export function getNavigationBreadcrumb(pathname: string): NavigationBreadcrumb {
  let bestSection: NavigationSection | null = null;
  let bestItem: NavigationItem | null = null;
  let bestLength = -1;

  for (const section of navigationSections) {
    for (const item of section.items) {
      if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
        if (item.href.length > bestLength) {
          bestLength = item.href.length;
          bestSection = section;
          bestItem = item;
        }
      }
    }
  }

  if (bestSection && bestItem) {
    let subLabel: string | undefined;
    if (pathname.length > bestItem.href.length) {
      const rest = pathname
        .slice(bestItem.href.length + 1)
        .split("/")
        .filter(Boolean);
      const lastSegment = rest[rest.length - 1];
      if (lastSegment) {
        const mapped = SUB_SEGMENT_LABELS[lastSegment.toLowerCase()];
        if (mapped) {
          subLabel = mapped;
        } else if (rest.length === 1 && /^[0-9a-f-]{8,}$/i.test(lastSegment)) {
          subLabel = "Detail";
        } else if (lastSegment.length <= 24 && !/^\d+$/.test(lastSegment)) {
          subLabel = lastSegment
            .replace(/-/g, " ")
            .replace(/\b\w/g, (c) => c.toUpperCase());
        } else {
          subLabel = "Detail";
        }
      }
    }

    return {
      sectionTitle: bestSection.title,
      sectionHref: bestSection.collapsedHref ?? bestSection.items[0]?.href,
      itemLabel: bestItem.label,
      itemHref: bestItem.href,
      subLabel,
    };
  }

  if (pathname === "/profil" || pathname.startsWith("/profil/")) {
    return {
      sectionTitle: "Akun",
      itemLabel: "Profil Saya",
      itemHref: "/profil",
    };
  }

  return {
    sectionTitle: "Workspace",
    itemLabel: "Beranda",
    itemHref: "/dashboard",
  };
}
