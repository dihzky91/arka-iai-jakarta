"use client";

import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { id } from "date-fns/locale";
import {
  Award,
  Banknote,
  Briefcase,
  CalendarDays,
  CalendarOff,
  CheckSquare,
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
import { StatsSummary } from "@/components/dashboard/StatsCharts";
import { LazyStatsCharts } from "@/components/dashboard/LazyStatsCharts";
import { PersuratanWidget } from "@/components/dashboard/PersuratanWidget";
import { KepegawaianWidget } from "@/components/dashboard/KepegawaianWidget";
import { SertifikatWidget } from "@/components/dashboard/SertifikatWidget";
import { KeuanganWidget } from "@/components/dashboard/KeuanganWidget";
import { UjianDashboardWidget } from "@/components/jadwal-ujian/UjianDashboardWidget";
import { DashboardTabs } from "@/components/dashboard/DashboardTabs";
import { DashboardHeader } from "@/components/dashboard/DashboardHeader";
import { DashboardActivityList } from "@/components/dashboard/DashboardActivityList";
import { MetricCard } from "@/components/dashboard/MetricCard";
import { ProjectCentricRingkasan } from "@/components/dashboard/ProjectCentricRingkasan";
import { DashboardCustomizeDrawer } from "@/components/dashboard/DashboardCustomizeDrawer";
import { DashboardAttendanceCard } from "@/components/dashboard/DashboardAttendanceCard";
import type { TodayClockStatus } from "@/server/actions/absensi-clock";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import {
  resolveVisibleWidgets,
  type UserWidgetPreference,
} from "@/lib/dashboard-widgets";
import {
  resolveDashboardQuickActions,
  type QuickActionIconKey,
} from "@/lib/dashboard-quick-actions";
import type {
  RoleDashboardData,
  RecentSuratMasukItem,
  ProjectCentricData,
} from "@/server/actions/statistics";

interface DashboardContentProps {
  data: RoleDashboardData;
  projectData?: ProjectCentricData | null;
  preferences?: UserWidgetPreference[] | null;
  clockStatus?: TodayClockStatus | null;
  userName: string | null;
}

export function DashboardContent({
  data,
  projectData,
  preferences,
  clockStatus,
  userName,
}: DashboardContentProps) {
  const { capabilities, isSuperAdmin } = useDashboard();
  const isProjectCentric = !!projectData;

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex items-start justify-between gap-4">
        <DashboardHeader userName={userName} />
        <DashboardCustomizeDrawer
          preferences={preferences ?? null}
          capabilities={capabilities}
          isSuperAdmin={isSuperAdmin}
          isProjectCentric={isProjectCentric}
        />
      </div>
      <DashboardTabs
        ringkasan={
          <RingkasanTab
            data={data}
            projectData={projectData ?? null}
            preferences={preferences ?? null}
            clockStatus={clockStatus ?? null}
            userName={userName}
          />
        }
        persuratan={
          data.persuratan ? (
            <PersuratanWidget
              metrics={data.persuratan}
              recentSuratMasuk={data.recentSuratMasuk ?? []}
              recentDisposisi={data.recentDisposisi ?? []}
            />
          ) : undefined
        }
        kepegawaian={
          data.kepegawaian ? (
            <KepegawaianWidget
              metrics={data.kepegawaian}
              pendingCuti={data.pendingCuti ?? []}
            />
          ) : undefined
        }
        sertifikat={
          data.sertifikat ? (
            <SertifikatWidget metrics={data.sertifikat} />
          ) : undefined
        }
        keuangan={
          data.keuangan ? (
            <KeuanganWidget
              metrics={data.keuangan}
              pendingBatches={data.pendingBatches ?? []}
            />
          ) : undefined
        }
        ujian={
          data.statistikUjian ? (
            <UjianDashboardWidget data={data.statistikUjian} />
          ) : undefined
        }
        analitik={
          data.stats ? (
            <>
              <StatsSummary stats={data.stats} />
              <LazyStatsCharts stats={data.stats} />
            </>
          ) : undefined
        }
      />
    </div>
  );
}

// ─── Ringkasan Tab ────────────────────────────────────────────────────────────

function RingkasanTab({
  data,
  projectData,
  preferences,
  clockStatus,
  userName,
}: {
  data: RoleDashboardData;
  projectData: ProjectCentricData | null;
  preferences: UserWidgetPreference[] | null;
  clockStatus: TodayClockStatus | null;
  userName: string | null;
}) {
  const { capabilities, isSuperAdmin } = useDashboard();
  const isProjectCentric = !!projectData;

  const resolvedWidgets = resolveVisibleWidgets(
    preferences,
    capabilities,
    isSuperAdmin,
    isProjectCentric,
  );
  const visibleKeys = new Set(
    resolvedWidgets.filter((w) => w.visible).map((w) => w.key),
  );

  // Staff/Pejabat with projects:view → project-centric dashboard
  if (projectData) {
    return (
      <div className="space-y-6">
        {visibleKeys.has("clock_in_out") && clockStatus && (
          <DashboardAttendanceCard initialStatus={clockStatus} />
        )}
        <ProjectCentricRingkasan
          data={projectData}
          userName={userName}
          visibleKeys={visibleKeys}
        />

        {/* Quick Actions */}
        {visibleKeys.has("quick_actions") && (
          <QuickActionsCard
            capabilities={capabilities}
            isSuperAdmin={isSuperAdmin}
            hasActiveAttendance={
              clockStatus !== null || Boolean(data.kepegawaian?.attendanceScope)
            }
          />
        )}
      </div>
    );
  }

  // Ordered metric cards according to user's sortOrder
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

  const orderedMetrics = resolvedWidgets
    .filter((w) => w.visible && w.key in metricCardsMap && metricCardsMap[w.key])
    .map((w) => metricCardsMap[w.key]);

  const showAntrean =
    visibleKeys.has("antrean_persuratan") && data.recentSuratMasuk !== null;
  const showQuickActions = visibleKeys.has("quick_actions");

  // Admin/SuperAdmin → overview layout
  return (
    <div className="space-y-6">
      {visibleKeys.has("clock_in_out") && clockStatus && (
        <DashboardAttendanceCard initialStatus={clockStatus} />
      )}
      {/* Hero metric cards */}
      {orderedMetrics.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {orderedMetrics}
        </div>
      )}

      {/* 2-column layout: content left + sidebar right */}
      {(showAntrean || showQuickActions) && (
        <div
          className={
            showAntrean && showQuickActions
              ? "grid gap-6 lg:grid-cols-[1fr_300px]"
              : "grid gap-6"
          }
        >
          {showAntrean && (
            <div>
              <AntreanPersuratanCard items={data.recentSuratMasuk ?? []} />
            </div>
          )}

          {showQuickActions && (
            <div>
              <QuickActionsCard
                capabilities={capabilities}
                isSuperAdmin={isSuperAdmin}
                hasActiveAttendance={
                  clockStatus !== null || Boolean(data.kepegawaian?.attendanceScope)
                }
              />
            </div>
          )}
        </div>
      )}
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

function QuickActionsCard({
  capabilities,
  isSuperAdmin,
  hasActiveAttendance,
}: {
  capabilities: Parameters<typeof resolveDashboardQuickActions>[0]["capabilities"];
  isSuperAdmin: boolean;
  hasActiveAttendance: boolean;
}) {
  const actions = resolveDashboardQuickActions({
    capabilities,
    isSuperAdmin,
    hasActiveAttendance,
  });

  if (actions.length === 0) return null;

  return (
    <section className="h-full rounded-3xl border border-border/60 bg-card p-5 text-card-foreground shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <UserCheck className="h-4 w-4 text-muted-foreground" />
        <h3 className="text-sm font-medium text-foreground">Aksi Cepat</h3>
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-1">
        {actions.map((action) => {
          const ActionIcon = QUICK_ACTION_ICONS[action.iconKey];
          return (
            <Link
              key={action.id}
              href={action.href}
              className="flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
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
