"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { FloatingChatButton } from "@/components/chat/FloatingChatButton";
import { ThemeApplicator } from "@/components/theme/ThemeApplicator";
import type { NavRole } from "@/components/layout/navigation";
import type { Capability } from "@/lib/rbac/capabilities";
import type { ColorThemeId } from "@/lib/color-themes";

const GlobalSearch = dynamic(
  () => import("@/components/search/GlobalSearch").then((mod) => mod.GlobalSearch),
  { ssr: false }
);

interface DashboardShellProps {
  children: React.ReactNode;
  unreadDisposisiCount: number;
  unreadAnnouncementCount: number;
  unreadChatCount?: number;
  systemIdentity: { namaSistem: string; logoUrl: string | null };
  userRole: NavRole | null;
  userCapabilities: Capability[];
  isSuperAdmin: boolean;
  logbookViewAllowed?: boolean;
  performanceAccess?: boolean;
  userName?: string | null;
  userId?: string;
  userAvatarUrl?: string | null;
  pathname?: string;
  colorTheme?: ColorThemeId;
}

export function DashboardShell({
  children,
  unreadDisposisiCount,
  unreadAnnouncementCount,
  unreadChatCount = 0,
  systemIdentity,
  userRole,
  userCapabilities,
  isSuperAdmin,
  logbookViewAllowed,
  performanceAccess,
  userName,
  userId,
  userAvatarUrl,
  pathname,
  colorTheme = "ocean",
}: DashboardShellProps) {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Global shortcut Ctrl+K / Cmd+K untuk buka pencarian cepat
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setMobileSidebarOpen(false);
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <>
    <ThemeApplicator initialTheme={colorTheme} />
    <a
      href="#konten-utama"
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-md focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
    >
      Lewati ke konten utama
    </a>
    <div className="min-h-screen bg-sidebar-bg lg:flex">
      <Sidebar
        unreadDisposisiCount={unreadDisposisiCount}
        unreadAnnouncementCount={unreadAnnouncementCount}
        systemIdentity={systemIdentity}
        userRole={userRole}
        userCapabilities={userCapabilities}
        isSuperAdmin={isSuperAdmin}
        logbookViewAllowed={logbookViewAllowed}
        performanceAccess={performanceAccess}
        mobileOpen={mobileSidebarOpen}
        onMobileOpenChange={setMobileSidebarOpen}
        onOpenSearch={() => setSearchOpen(true)}
        pathname={pathname}
      />
      {/* Inset Workspace Frame */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col lg:py-2.5 lg:pr-2.5">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-clip bg-background lg:overflow-clip lg:rounded-2xl lg:border lg:border-border/80 lg:shadow-[0_2px_16px_-4px_rgba(15,23,42,0.08)]">
          <Header
            unreadChatCount={unreadChatCount}
            userName={userName}
            userId={userId}
            userAvatarUrl={userAvatarUrl}
            userRole={userRole}
            isSuperAdmin={isSuperAdmin}
            colorTheme={colorTheme}
            onOpenSearch={() => setSearchOpen(true)}
          />
          <main
            id="konten-utama"
            tabIndex={-1}
            className="min-w-0 flex-1 overflow-x-clip bg-linear-to-b from-background via-muted/25 to-background px-4 pt-5 pb-(--mobile-nav-clearance) outline-none sm:px-5 sm:pt-6 lg:px-6 lg:pb-6"
          >
            {children}
          </main>
        </div>
      </div>
    </div>
    <MobileBottomNav
      capabilities={userCapabilities}
      isSuperAdmin={isSuperAdmin}
      menuOpen={false}
      onMenuToggle={() => setMobileSidebarOpen(true)}
    />
    <FloatingChatButton unreadCount={unreadChatCount} />
    <GlobalSearch
      open={searchOpen}
      onOpenChange={setSearchOpen}
      userRole={userRole}
      userCapabilities={userCapabilities}
      isSuperAdmin={isSuperAdmin}
      logbookViewAllowed={logbookViewAllowed}
      performanceAccess={performanceAccess}
    />
    </>
  );
}
