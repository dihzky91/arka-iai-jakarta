"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  LogOut,
  MessageSquare,
  Palette,
  LayoutGrid,
  ShieldCheck,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatTanggalLengkapJakarta } from "@/lib/utils";
import { ArkaModuleIcon, moduleIconPaths } from "@/components/layout/ArkaModuleIcon";
import { getNavigationBreadcrumb } from "@/components/layout/navigation";
import { COLOR_THEME_PRESETS, type ColorThemeId } from "@/lib/color-themes";
import { setUserColorTheme } from "@/server/actions/color-theme";
import {
  cleanupPushOnLogout,
  reconcileActiveSessionPushBinding,
} from "@/lib/pwa-push";

const NotificationBell = dynamic(
  () => import("@/components/notifications/NotificationBell").then((mod) => mod.NotificationBell),
  { ssr: false }
);

interface HeaderProps {
  userName?: string | null;
  userId?: string;
  userAvatarUrl?: string | null;
  userRole?: string | null;
  isSuperAdmin?: boolean;
  colorTheme?: ColorThemeId;
  onOpenSearch?: () => void;
  unreadChatCount?: number;
}

export function Header({
  userName,
  userId,
  userAvatarUrl,
  userRole,
  isSuperAdmin,
  colorTheme = "ocean",
  unreadChatCount = 0,
}: HeaderProps) {
  const [pending, startTransition] = useTransition();
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const { setTheme, theme } = useTheme();
  const showAvatar = Boolean(userAvatarUrl && failedAvatarUrl !== userAvatarUrl);
  const pathname = usePathname();
  const breadcrumb = useMemo(
    () => getNavigationBreadcrumb(pathname),
    [pathname],
  );
  const isHome = pathname === "/dashboard" || pathname === "/";
  const mobileTitle = isHome ? "ARKA" : breadcrumb.sectionTitle === "Utama" || breadcrumb.sectionTitle === "Workspace" ? breadcrumb.itemLabel : breadcrumb.sectionTitle;
  const todayLabel = useMemo(
    () => formatTanggalLengkapJakarta(new Date()),
    [],
  );

  const name = userName || "Pengguna";
  const initials = name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();

  const roleLabel = isSuperAdmin
    ? "Super Admin"
    : userRole === "admin"
      ? "Admin"
      : userRole === "staff"
        ? "Staff"
        : userRole === "pejabat"
          ? "Pejabat"
          : (userRole ?? "Member");

  function handleThemeChange(themeId: ColorThemeId) {
    setTheme(themeId);
    startTransition(async () => {
      await setUserColorTheme(themeId);
    });
  }

  useEffect(() => {
    if (!userId) return;
    void reconcileActiveSessionPushBinding(userId);
    const handleFocus = () => {
      void reconcileActiveSessionPushBinding(userId);
    };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [userId]);

  async function handleLogout() {
    await cleanupPushOnLogout().catch(() => undefined);
    await fetch("/api/auth/sign-out", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    // Hard redirect — pastikan semua cache server component ter-clear
    window.location.href = "/login";
  }

  return (
    <header
      className="sticky top-0 z-30 flex min-h-14 shrink-0 items-center border-b border-border/70 bg-card px-4 max-lg:min-h-16 lg:bg-card/85 lg:px-6 lg:backdrop-blur-md"
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      <div className="flex w-full items-center justify-between gap-2 lg:gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2 lg:hidden" aria-label={`Modul ${mobileTitle}`}>
          {isHome ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/iai-logo.png" alt="IAI" className="size-9 shrink-0 rounded-full bg-white object-contain" />
          ) : moduleIconPaths[breadcrumb.sectionTitle] ? (
            <ArkaModuleIcon title={breadcrumb.sectionTitle} className="size-[26px] shrink-0 text-primary" />
          ) : <LayoutGrid className="size-[26px] shrink-0 text-primary" aria-hidden="true" />}
          <span className="min-w-0 break-words text-base font-semibold leading-tight min-[400px]:text-lg" title={mobileTitle}>{mobileTitle}</span>
        </div>
        <nav
          aria-label="Breadcrumb"
          className="hidden min-w-0 items-center gap-1.5 text-sm lg:flex"
        >
          {breadcrumb.sectionHref && breadcrumb.sectionHref !== pathname ? (
            <Link
              href={breadcrumb.sectionHref}
              className="hidden shrink-0 text-muted-foreground transition-colors hover:text-foreground sm:inline"
            >
              {breadcrumb.sectionTitle}
            </Link>
          ) : (
            <span className="hidden shrink-0 text-muted-foreground sm:inline">
              {breadcrumb.sectionTitle}
            </span>
          )}

          <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground/50 sm:inline" />

          {breadcrumb.subLabel && breadcrumb.itemHref ? (
            <>
              <Link
                href={breadcrumb.itemHref}
                className="truncate text-muted-foreground transition-colors hover:text-foreground"
              >
                {breadcrumb.itemLabel}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50" />
              <span className="truncate font-medium text-foreground">
                {breadcrumb.subLabel}
              </span>
            </>
          ) : (
            <span className="truncate font-medium text-foreground">
              {breadcrumb.itemLabel}
            </span>
          )}
        </nav>

        {/* Right: Date + Quick Actions + Profile */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden items-center gap-1.5 text-xs text-muted-foreground xl:flex">
            <CalendarDays className="h-3.5 w-3.5 text-muted-foreground/70" />
            <span>{todayLabel}</span>
          </div>

          <div className="mx-1 hidden h-4 w-px bg-border xl:block" />

          <Button asChild variant="ghost" size="icon" className="relative size-[44px] text-muted-foreground hover:text-foreground active:bg-muted lg:hidden">
            <Link href="/chat" aria-label={unreadChatCount > 0 ? `Chat Internal, ${unreadChatCount} pesan belum dibaca` : "Buka Chat Internal"} aria-current={pathname === "/chat" ? "page" : undefined} title="Chat Internal">
              <MessageSquare className="!size-[22px]" />
              {unreadChatCount > 0 && (
                <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-semibold text-destructive-foreground ring-2 ring-background">
                  {unreadChatCount > 99 ? "99+" : unreadChatCount}
                </span>
              )}
            </Link>
          </Button>
          {userId && <NotificationBell userId={userId} />}
          <div className="mx-0.5 hidden h-5 w-px bg-border lg:block" />

          {/* Profile Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" aria-label={`Menu akun ${name}`} className="h-8 gap-2 rounded-full px-1.5 max-lg:min-h-[44px] pointer-coarse:min-h-[44px] max-lg:min-w-[44px] sm:px-2">
                {showAvatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={userAvatarUrl!}
                    alt={name}
                    className="h-7 w-7 max-lg:size-9 shrink-0 rounded-full border border-border object-cover"
                    onError={() => setFailedAvatarUrl(userAvatarUrl ?? null)}
                  />
                ) : (
                  <div className="flex h-7 w-7 max-lg:size-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                    {initials}
                  </div>
                )}
                <span className="hidden max-w-[120px] truncate text-sm font-normal text-foreground lg:inline">
                  {name}
                </span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-muted-foreground lg:block" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="font-normal">
                <div className="flex items-center gap-3 py-1">
                  {showAvatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={userAvatarUrl!}
                      alt={name}
                      className="h-10 w-10 shrink-0 rounded-full border border-border object-cover"
                      onError={() => setFailedAvatarUrl(userAvatarUrl ?? null)}
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                      {initials}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{name}</p>
                    <p className="text-xs text-muted-foreground">IAI Jakarta</p>
                  </div>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <div className="px-2 py-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <User className="h-3.5 w-3.5" />
                    Peran
                  </span>
                  <span className="font-medium text-foreground">{roleLabel}</span>
                </div>
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Status
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
                    TERVERIFIKASI
                  </span>
                </div>
              </div>
              <DropdownMenuSeparator />
              {/* Color Theme Picker */}
              <div className="px-2 py-2">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-2">
                  <Palette className="h-3.5 w-3.5" />
                  Tema
                </div>
                <TooltipProvider delayDuration={200}>
                  <div className="flex flex-wrap gap-2">
                    {COLOR_THEME_PRESETS.map((preset) => {
                      const isActive = (theme ?? colorTheme) === preset.id;
                      return (
                        <Tooltip key={preset.id}>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => handleThemeChange(preset.id)}
                              className={"relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-1" + (isActive ? " border-white ring-1 ring-primary shadow-sm" : " border-transparent")}
                              style={{ backgroundColor: preset.previewHex }}
                            >
                              {isActive && (
                                <svg className="h-3 w-3 text-white drop-shadow-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              )}
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="bottom" className="text-xs">
                            {preset.label}
                          </TooltipContent>
                        </Tooltip>
                      );
                    })}
                  </div>
                </TooltipProvider>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/profil" className="cursor-pointer">
                  <User className="mr-2 h-4 w-4" />
                  Profil Saya
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
                <LogOut className="mr-2 h-4 w-4" />
                Keluar
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
