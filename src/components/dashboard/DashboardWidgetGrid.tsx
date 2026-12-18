"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { id } from "date-fns/locale";
import {
  AlertTriangle,
  Award,
  Banknote,
  Bell,
  Briefcase,
  CalendarDays,
  CalendarOff,
  CheckSquare,
  ClipboardList,
  FileText,
  FolderKanban,
  Inbox,
  Mail,
  Send,
  Settings,
  Timer,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { DashboardActivityList } from "@/components/dashboard/DashboardActivityList";
import { DashboardAttendanceCard } from "@/components/dashboard/DashboardAttendanceCard";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { MetricCard } from "@/components/dashboard/MetricCard";
import { MyTasksWidget } from "@/components/dashboard/MyTasksWidget";
import { NeedsAttentionWidget } from "@/components/dashboard/NeedsAttentionWidget";
import { ProjectsOverviewWidget } from "@/components/dashboard/ProjectsOverviewWidget";
import { TasksOverviewWidget } from "@/components/dashboard/TasksOverviewWidget";
import { TodayAgendaWidget } from "@/components/dashboard/TodayAgendaWidget";
import { UpcomingEventsWidget } from "@/components/dashboard/UpcomingEventsWidget";
import { resolveVisibleWidgets, type UserWidgetPreference } from "@/lib/dashboard-widgets";
import { packWidgetBlocks } from "@/lib/dashboard-layout";
import {
  resolveDashboardQuickActions,
  type QuickActionIconKey,
} from "@/lib/dashboard-quick-actions";
import type { TodayClockStatus } from "@/server/actions/absensi-clock";
import type {
  ProjectCentricData,
  RecentSuratMasukItem,
  RoleDashboardData,
} from "@/server/actions/statistics";

const AUTO_FIT = "grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))]";

/** Satu renderer untuk kedua mode: urutan dan visibilitas mengikuti preferensi. */
export function DashboardWidgetGrid({
  data,
  projectData,
  preferences,
  clockStatus,
  attendanceRequired,
}: {
  data: RoleDashboardData;
  projectData: ProjectCentricData | null;
  preferences: UserWidgetPreference[] | null;
  clockStatus: TodayClockStatus | null;
  attendanceRequired: boolean;
}) {
  const { capabilities, isSuperAdmin } = useDashboard();
  const can = (capability: (typeof capabilities)[number]) =>
    isSuperAdmin || capabilities.includes(capability);

  const widgets = resolveVisibleWidgets(
    preferences,
    capabilities,
    isSuperAdmin,
    Boolean(projectData),
    { attendanceRequired },
  );

  const metricCardsMap: Record<string, React.ReactNode> = {
    metric_persuratan:
      data.persuratan && data.persuratan.canSuratMasuk ? (
        <MetricCard
          key="metric_persuratan"
          heroLayout
          label="Surat Masuk"
          value={String(data.persuratan.suratMasukBaru)}
          hint={`${data.persuratan.suratMasukDiproses} sedang diproses`}
          href="/surat-masuk"
          icon={Inbox}
          tone="blue"
        />
      ) : null,
    metric_kepegawaian:
      data.kepegawaian && data.kepegawaian.attendanceScope !== null ? (
        <MetricCard
          key="metric_kepegawaian"
          heroLayout
          label={
            data.kepegawaian.attendanceScope === "all"
              ? "Hadir Hari Ini"
              : "Kehadiran Saya"
          }
          value={
            data.kepegawaian.attendanceScope === "all"
              ? String(data.kepegawaian.absensiHadirHariIni)
              : data.kepegawaian.absensiHadirHariIni > 0
                ? "Hadir"
                : "Belum"
          }
          hint={
            data.kepegawaian.attendanceScope === "all"
              ? `Seluruh pegawai${
                  data.kepegawaian.cutiScope === "approval"
                    ? ` · ${data.kepegawaian.cutiMenungguApproval} cuti menunggu`
                    : ""
                }`
              : `Absensi pribadi${
                  data.kepegawaian.cutiScope === "mine"
                    ? ` · ${data.kepegawaian.ownCutiMenunggu ?? 0} cuti diajukan`
                    : data.kepegawaian.cutiScope === "approval"
                      ? ` · ${data.kepegawaian.cutiMenungguApproval} cuti menunggu approval`
                      : ""
                }`
          }
          href="/dashboard?tab=kepegawaian"
          icon={Users}
          tone="emerald"
        />
      ) : null,
    metric_sertifikat: data.sertifikat ? (
      <MetricCard
        key="metric_sertifikat"
        heroLayout
        label="Sertifikat"
        value={data.sertifikat.totalPeserta.toLocaleString("id-ID")}
        hint={`${data.sertifikat.kegiatanAktif} kegiatan aktif`}
        href="/dashboard?tab=sertifikat"
        icon={Award}
        tone="violet"
      />
    ) : null,
    metric_keuangan: data.keuangan ? (
      <MetricCard
        key="metric_keuangan"
        heroLayout
        label="Keuangan"
        value={`Rp ${data.keuangan.totalNominalDibayar.toLocaleString("id-ID")}`}
        hint={`${data.keuangan.batchDikirimKeuangan + data.keuangan.batchDiprosesKeuangan} batch aktif`}
        href="/dashboard?tab=keuangan"
        icon={Banknote}
        tone="amber"
      />
    ) : null,
  };

  const quickActions = resolveDashboardQuickActions({
    capabilities,
    isSuperAdmin,
    hasActiveAttendance: clockStatus !== null || Boolean(data.kepegawaian?.attendanceScope),
  });

  // null = widget tidak punya data/akses, sehingga tidak memakan tempat di grid.
  function render(key: string): ReactNode {
    if (key in metricCardsMap) return metricCardsMap[key];
    switch (key) {
      case "clock_in_out":
        return clockStatus ? <DashboardAttendanceCard initialStatus={clockStatus} /> : null;
      case "quick_actions":
        return quickActions.length > 0 ? <QuickActionsCard actions={quickActions} /> : null;
      case "needs_attention":
        return <NeedsAttentionWidget data={data} projectData={projectData} />;
      case "antrean_persuratan":
        return data.recentSuratMasuk ? <AntreanPersuratanCard items={data.recentSuratMasuk} /> : null;
    }
    if (!projectData) return null;
    switch (key) {
      case "quick_stats":
        return (
          <div className={AUTO_FIT}>
            <MetricCard compact label="Task Terlambat" value={String(projectData.overdueTasks)} hint="Pribadi · melewati deadline" icon={AlertTriangle} tone="red" />
            <MetricCard compact label="Task Saya" value={String(projectData.myOpenTasks)} hint="Pribadi · belum selesai" href="/projects" icon={ClipboardList} tone="blue" />
            {can("calendar:view") && (
              <MetricCard compact label="Agenda Hari Ini" value={projectData.agenda.todayCountExact ? String(projectData.eventsToday) : `${projectData.eventsToday}+`} hint={projectData.agenda.todayCountExact ? "Sesuai akses kalender Anda" : "Minimal; buka kalender untuk daftar lengkap"} href="/kalender" icon={CalendarDays} tone="emerald" />
            )}
            {can("announcement:view") && (
              <MetricCard compact label="Pengumuman Baru" value={String(projectData.unreadAnnouncements)} hint="Belum dibaca / butuh konfirmasi" href="/pengumuman" icon={Bell} tone="amber" />
            )}
          </div>
        );
      case "today_agenda":
        return <TodayAgendaWidget agenda={projectData.agenda} />;
      case "upcoming_events":
        return <UpcomingEventsWidget agenda={projectData.agenda} />;
      case "my_tasks":
        return <MyTasksWidget tasks={projectData.myTasks} />;
      case "projects_overview":
        return <ProjectsOverviewWidget stats={projectData.projectStats} />;
      case "tasks_overview":
        return <TasksOverviewWidget stats={projectData.taskStats} />;
      default:
        return null;
    }
  }

  const items = widgets
    .filter((widget) => widget.visible)
    .map((widget) => ({ key: widget.key, node: render(widget.key) }))
    .filter((item) => Boolean(item.node));
  const nodes = new Map(items.map((item) => [item.key, item.node]));

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {packWidgetBlocks(items.map((item) => item.key)).map((block) => (
        <div
          key={block.keys.join("+")}
          data-widget={block.keys.join(" ")}
          data-span={block.span}
          className={`min-w-0 ${block.span === "full" ? "lg:col-span-2" : ""} ${block.keys.length > 1 ? AUTO_FIT : ""}`}
        >
          {block.keys.map((key) => (
            <div key={key} className="h-full">{nodes.get(key)}</div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ─── Antrean Persuratan ───────────────────────────────────────────────────────

function statusInfo(status: string | null): { label: string; className: string } {
  switch (status) {
    case "diterima":
      return {
        label: "Diterima",
        className: "bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-300",
      };
    case "diproses":
      return {
        label: "Diproses",
        className: "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300",
      };
    case "selesai":
      return {
        label: "Selesai",
        className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300",
      };
    case "ditolak":
      return {
        label: "Ditolak",
        className: "bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300",
      };
    default:
      return { label: status ?? "—", className: "bg-muted text-muted-foreground" };
  }
}

function AntreanPersuratanCard({ items }: { items: RecentSuratMasukItem[] }) {
  return (
    <DashboardActivityList
      title="Antrean Persuratan"
      description="Daftar surat masuk, disposisi, dan surat keluar."
      detailHref="/surat-masuk"
      detailLabel="Lihat detail"
      hasItems={items.length > 0}
      emptyIcon={FileText}
      emptyTitle="Tidak ada surat masuk terbaru"
      emptyDescription="Surat masuk terbaru akan muncul di sini setelah ada aktivitas persuratan."
    >
      {items.slice(0, 5).map((item) => {
        const info = statusInfo(item.status);
        const timeAgo = item.createdAt
          ? formatDistanceToNow(new Date(item.createdAt), {
              addSuffix: true,
              locale: id,
            })
          : "-";

        return (
          <div
            key={item.id}
            className="flex items-start gap-3 rounded-xl border border-border/60 bg-muted/20 p-3.5 transition-colors hover:bg-muted/40"
          >
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/30 dark:text-blue-400">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">
                {item.perihal}
              </p>
              <div className="mt-1 flex items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase ${info.className}`}
                >
                  {info.label}
                </span>
                <span className="text-xs text-muted-foreground">{timeAgo}</span>
              </div>
            </div>
          </div>
        );
      })}
    </DashboardActivityList>
  );
}

// ─── Quick Actions Card ───────────────────────────────────────────────────────

const QUICK_ACTION_ICONS: Record<QuickActionIconKey, LucideIcon> = {
  inbox: Inbox,
  send: Send,
  mail: Mail,
  file_text: FileText,
  timer: Timer,
  calendar_off: CalendarOff,
  check_square: CheckSquare,
  briefcase: Briefcase,
  folder_kanban: FolderKanban,
  award: Award,
  banknote: Banknote,
  calendar_days: CalendarDays,
  users: Users,
  settings: Settings,
};

function QuickActionsCard({ actions }: { actions: ReturnType<typeof resolveDashboardQuickActions> }) {
  return (
    <section className="h-full rounded-3xl border border-border/60 bg-card p-5 text-card-foreground shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <UserCheck className="h-4 w-4 text-muted-foreground" />
        <h3 className="text-sm font-medium text-foreground">Aksi Cepat</h3>
      </div>
      <div className="grid gap-1.5 grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))]">
        {actions.map((action) => {
          const ActionIcon = QUICK_ACTION_ICONS[action.iconKey];
          return (
            <Link
              key={action.id}
              href={action.href}
              className="flex min-h-[44px] items-center gap-3 rounded-xl px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
            >
              <ActionIcon className="h-4 w-4 shrink-0 text-primary/80" />
              <span className="truncate font-medium text-foreground">
                {action.label}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
