import { CompactCoursePauseBanner } from "@/components/jadwal-otomatis/CoursePauseNotice";
import type { Metadata } from "next";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";
import { getRoleDashboardData, getProjectCentricData } from "@/server/actions/statistics";
import { getUserDashboardPreferences } from "@/server/actions/dashboard-preferences";
import { getTodayClockStatus } from "@/server/actions/absensi-clock";
import { isAttendanceRequired } from "@/server/lib/dashboard-attendance-requirement";
import { DashboardContent } from "@/components/dashboard/DashboardContent";

export const metadata: Metadata = {
  title: "Dashboard | ARKA",
};

export default async function DashboardPage() {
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

  const [data, projectData, preferences, clockStatus] = await Promise.all([
    getRoleDashboardData(),
    isProjectCentric && userId
      ? getProjectCentricData()
      : Promise.resolve(null),
    getUserDashboardPreferences(),
    userId && canViewAttendance
      ? getTodayClockStatus()
      : Promise.resolve(null),
  ]);

  const attendanceRequired = userId
    ? await isAttendanceRequired({ userId, role: access?.role ?? null, clockStatus })
    : false;

  return (
    <DashboardContent
      banner={<CompactCoursePauseBanner />}
      attendanceRequired={attendanceRequired}
      data={data}
      projectData={projectData}
      preferences={preferences}
      clockStatus={clockStatus}
      userName={userName}
    />
  );
}
