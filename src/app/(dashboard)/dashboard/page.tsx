import { CompactCoursePauseBanner } from "@/components/jadwal-otomatis/CoursePauseNotice";
import type { Metadata } from "next";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";
import { getRoleDashboardData, getProjectCentricData } from "@/server/actions/statistics";
import { getUserDashboardPreferences } from "@/server/actions/dashboard-preferences";
import { getTodayClockStatus } from "@/server/actions/absensi-clock";
import { isAttendanceRequired } from "@/server/lib/dashboard-attendance-requirement";
import { resolveVisibleWidgets } from "@/lib/dashboard-widgets";
import { resolveDashboardTab, roleDashboardSelection, projectDashboardSelection } from "@/lib/dashboard-fetch-plan";
import { DashboardContent } from "@/components/dashboard/DashboardContent";

export const metadata: Metadata = {
  title: "Dashboard | ARKA",
};

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  // getSession() and getCurrentUserAccess() use React cache(),
  // so they deduplicate with the layout calls within the same request.
  const [access, session] = await Promise.all([
    getCurrentUserAccess(),
    getSession(),
  ]);
  const capabilities = access?.capabilities ?? [];
  const isSuperAdmin = access?.isSuperAdmin ?? false;
  const userName = session?.user.name ?? null;
  const userId = session?.user.id ?? null;

  const isProjectCentric =
    !isSuperAdmin && capabilities.includes("projects:view");
  const canViewAttendance =
    isSuperAdmin || capabilities.includes("absensi:view");

  const activeTab = resolveDashboardTab((await searchParams).tab, capabilities, isSuperAdmin);
  const summary = activeTab === "ringkasan";
  const [preferences, clockStatus] = await Promise.all([
    summary ? getUserDashboardPreferences() : Promise.resolve(null),
    summary && userId && canViewAttendance ? getTodayClockStatus() : Promise.resolve(null),
  ]);

  const attendanceRequired = summary && userId
    ? await isAttendanceRequired({ userId, role: access?.role ?? null, clockStatus })
    : false;
  const visible = summary ? resolveVisibleWidgets(preferences, capabilities, isSuperAdmin, isProjectCentric, { attendanceRequired })
    .filter(widget => widget.visible).map(widget => widget.key) : [];
  const [data, projectData] = await Promise.all([
    getRoleDashboardData(roleDashboardSelection(activeTab, visible)),
    summary && isProjectCentric && userId
      ? getProjectCentricData(projectDashboardSelection(visible))
      : Promise.resolve(null),
  ]);

  return (
    <DashboardContent
      banner={<CompactCoursePauseBanner />}
      activeTab={activeTab}
      isProjectCentric={isProjectCentric}
      attendanceRequired={attendanceRequired}
      data={data}
      projectData={projectData}
      preferences={preferences}
      clockStatus={clockStatus}
      userName={userName}
    />
  );
}
