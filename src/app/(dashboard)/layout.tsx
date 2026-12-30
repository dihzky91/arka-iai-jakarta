import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { normalizeSafeInternalPath } from "@/lib/notifications";
import { canViewCourseLogbook, getCurrentUserAccess, getSession } from "@/server/actions/auth";
import { countUnreadAnnouncements } from "@/server/actions/announcements";
import { countUnreadDisposisi } from "@/server/actions/disposisi";
import { countUnreadChatMessages } from "@/server/actions/internal-chat";
import { getSystemSettings } from "@/server/actions/systemSettings";
import { getUserColorTheme } from "@/server/actions/color-theme";
import { getMyAvatarUrl } from "@/server/actions/profile";
import { hasPerformanceAccess } from "@/server/lib/performance/access";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { AnnouncementToastNotifier } from "@/components/announcements/AnnouncementToastNotifier";
import { DashboardProvider } from "@/components/dashboard/DashboardContext";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const headersList = await headers();
  const session = await getSession();
  if (!session) {
    const rawReturnPath =
      headersList.get("x-return-path") ??
      headersList.get("x-pathname") ??
      headersList.get("next-url");
    const normalizedReturnPath = normalizeSafeInternalPath(rawReturnPath);
    const returnPath =
      normalizedReturnPath &&
      normalizedReturnPath !== "/login" &&
      !normalizedReturnPath.startsWith("/login?") &&
      !normalizedReturnPath.startsWith("/login/") &&
      !normalizedReturnPath.startsWith("/login#")
        ? normalizedReturnPath
        : null;
    redirect(
      returnPath
        ? `/login?redirect=${encodeURIComponent(returnPath)}`
        : "/login",
    );
  }

  const access = await getCurrentUserAccess();
  const userRole =
    access?.role ?? (session.user as { role?: string } | undefined)?.role ?? null;

  const [
    unreadDisposisiCount,
    unreadAnnouncementCount,
    unreadChatCount,
    systemIdentity,
    colorTheme,
    userAvatarUrl,
    logbookViewAllowed,
    performanceAccess,
  ] = await Promise.all([
    countUnreadDisposisi(),
    countUnreadAnnouncements(),
    countUnreadChatMessages(),
    getSystemSettings(),
    getUserColorTheme(),
    getMyAvatarUrl(),
    canViewCourseLogbook(),
    hasPerformanceAccess(),
  ]);

  // Ambil pathname dari header agar SSR match dengan client hydration
  const pathname = headersList.get("x-pathname")
    ?? headersList.get("next-url")
    ?? "/dashboard";

  return (
    <DashboardShell
      unreadDisposisiCount={unreadDisposisiCount}
      unreadAnnouncementCount={unreadAnnouncementCount}
      unreadChatCount={unreadChatCount}
      systemIdentity={systemIdentity}
      userRole={userRole as "admin" | "staff" | "pejabat" | "viewer" | null}
      userCapabilities={access?.capabilities ?? []}
      isSuperAdmin={access?.isSuperAdmin ?? false}
      logbookViewAllowed={logbookViewAllowed}
      performanceAccess={performanceAccess}
      userName={session.user.name}
      userId={session.user.id}
      userAvatarUrl={userAvatarUrl}
      pathname={pathname}
      colorTheme={colorTheme}
    >
      <DashboardProvider
        capabilities={access?.capabilities ?? []}
        isSuperAdmin={access?.isSuperAdmin ?? false}
        userRole={userRole}
      >
        <AnnouncementToastNotifier unreadCount={unreadAnnouncementCount} />
        {children}
      </DashboardProvider>
    </DashboardShell>
  );
}
