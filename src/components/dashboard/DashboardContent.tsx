"use client";

import { StatsSummary } from "@/components/dashboard/StatsSummary";
import { LazyStatsCharts } from "@/components/dashboard/LazyStatsCharts";
import { PersuratanWidget } from "@/components/dashboard/PersuratanWidget";
import { KepegawaianWidget } from "@/components/dashboard/KepegawaianWidget";
import { SertifikatWidget } from "@/components/dashboard/SertifikatWidget";
import { KeuanganWidget } from "@/components/dashboard/KeuanganWidget";
import { UjianDashboardWidget } from "@/components/jadwal-ujian/UjianDashboardWidget";
import { DashboardTabs } from "@/components/dashboard/DashboardTabs";
import { DashboardHeader } from "@/components/dashboard/DashboardHeader";
import { DashboardWidgetGrid } from "@/components/dashboard/DashboardWidgetGrid";
import { DashboardCustomizeDrawer } from "@/components/dashboard/DashboardCustomizeDrawer";
import type { TodayClockStatus } from "@/server/actions/absensi-clock";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import type { DashboardTab } from "@/lib/dashboard-fetch-plan";
import type { UserWidgetPreference } from "@/lib/dashboard-widgets";
import type {
  RoleDashboardData,
  ProjectCentricData,
} from "@/server/actions/statistics";

interface DashboardContentProps {
  data: RoleDashboardData;
  projectData?: ProjectCentricData | null;
  preferences?: UserWidgetPreference[] | null;
  clockStatus?: TodayClockStatus | null;
  userName: string | null;
  banner?: React.ReactNode;
  attendanceRequired?: boolean;
  activeTab: DashboardTab;
  isProjectCentric: boolean;
}

export function DashboardContent({
  data,
  projectData,
  preferences,
  clockStatus,
  userName,
  banner,
  attendanceRequired = false,
  activeTab,
  isProjectCentric,
}: DashboardContentProps) {
  const { capabilities, isSuperAdmin } = useDashboard();

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex items-start justify-between gap-4">
        <DashboardHeader userName={userName} />
        {activeTab === "ringkasan" && <DashboardCustomizeDrawer
          preferences={preferences ?? null}
          capabilities={capabilities}
          isSuperAdmin={isSuperAdmin}
          isProjectCentric={isProjectCentric}
          attendanceRequired={attendanceRequired}
        />}
      </div>
      {banner}
      <DashboardTabs
        activeTab={activeTab}
        ringkasan={
          activeTab === "ringkasan" ? <DashboardWidgetGrid
            data={data}
            projectData={projectData ?? null}
            preferences={preferences ?? null}
            clockStatus={clockStatus ?? null}
            attendanceRequired={attendanceRequired}
          /> : undefined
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
