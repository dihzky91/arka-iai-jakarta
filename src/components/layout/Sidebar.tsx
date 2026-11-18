"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChevronDown,
  Landmark,
  LockKeyhole,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import {
  getNavigationItem,
  navigationSections,
  type NavRole,
  type NavigationSection,
} from "@/components/layout/navigation";
import { APP_BRAND_DESCRIPTION, APP_BRAND_NAME } from "@/lib/branding";
import type { Capability } from "@/lib/rbac/capabilities";

const SIDEBAR_COLLAPSED_KEY = "iai-sidebar-collapsed";
const EMPTY_CAPABILITIES: Capability[] = [];

function findActiveSectionTitle(
  sections: NavigationSection[],
  pathname: string,
): string | null {
  let bestTitle: string | null = null;
  let bestLength = -1;

  for (const section of sections) {
    for (const item of section.items) {
      if (
        pathname === item.href ||
        pathname.startsWith(`${item.href}/`)
      ) {
        if (item.href.length > bestLength) {
          bestLength = item.href.length;
          bestTitle = section.title;
        }
      }
    }
  }

  return bestTitle;
}
const MODULE_STRIP_WIDTH = 76;
const SUBMENU_PANEL_WIDTH = 220;

interface SidebarProps {
  unreadDisposisiCount?: number;
  unreadAnnouncementCount?: number;
  systemIdentity?: { namaSistem: string; logoUrl: string | null };
  userRole?: NavRole | null;
  userCapabilities?: Capability[];
  isSuperAdmin?: boolean;
  mobileOpen?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
  pathname?: string;
}

export function Sidebar({
  unreadDisposisiCount = 0,
  unreadAnnouncementCount = 0,
  systemIdentity,
  userRole,
  userCapabilities,
  isSuperAdmin = false,
  mobileOpen = false,
  onMobileOpenChange,
  pathname: pathnameProp,
}: SidebarProps) {
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [hasLoadedCollapsedState, setHasLoadedCollapsedState] = useState(false);
  const pathnameFromHook = usePathname();
  // Always prefer the client-side pathname (usePathname) as it's always accurate.
  // The prop is only used as SSR fallback but can be stale (defaults to /dashboard).
  const pathname = pathnameFromHook ?? pathnameProp ?? "/dashboard";
  const appName =
    systemIdentity?.namaSistem ??
    process.env.NEXT_PUBLIC_APP_NAME ??
    APP_BRAND_NAME;
  const logoUrl = systemIdentity?.logoUrl ?? "/iai-logo.png";
  
  const userCapabilityList = userCapabilities ?? EMPTY_CAPABILITIES;
  const capabilitySet = useMemo(
    () => new Set(userCapabilityList),
    [userCapabilityList],
  );

  // Filter section + item berdasarkan role
  const visibleSections = useMemo(
    () =>
      navigationSections
        .map((section) => ({
          ...section,
          items: section.items.filter(
            (item) =>
              isSuperAdmin ||
              (item.requiredCapability
                ? capabilitySet.has(item.requiredCapability) ||
                  item.fallbackCapabilities?.some((capability) =>
                    capabilitySet.has(capability),
                  ) === true
                : !item.allowedRoles ||
                  (userRole && item.allowedRoles.includes(userRole))),
          ),
        }))
        .filter((section) => section.items.length > 0),
    [capabilitySet, isSuperAdmin, userRole],
  );

  // Tier 1 Active Section State
  const [activeSectionTitle, setActiveSectionTitle] = useState<string | null>(() => {
    // Initialize from pathname to avoid flash on refresh
    return (
      findActiveSectionTitle(visibleSections, pathname) ??
      visibleSections[0]?.title ??
      null
    );
  });

  // Auto-select active section based on pathname
  useEffect(() => {
    const title = findActiveSectionTitle(visibleSections, pathname);
    if (title) {
      setActiveSectionTitle(title);
    }
  }, [pathname, visibleSections]);

  const activeSection = visibleSections.find((s) => s.title === activeSectionTitle) || visibleSections[0];

  useEffect(() => {
    try {
      setDesktopCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1");
    } catch {
      setDesktopCollapsed(false);
    } finally {
      setHasLoadedCollapsedState(true);
    }
  }, []);

  useEffect(() => {
    if (!hasLoadedCollapsedState) return;
    try {
      if (desktopCollapsed) {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "1");
      } else {
        window.localStorage.removeItem(SIDEBAR_COLLAPSED_KEY);
      }
    } catch {
      // ignore
    }
  }, [desktopCollapsed, hasLoadedCollapsedState]);

  if (!hasLoadedCollapsedState) return null;

  return (
    <>
      {/* DESKTOP SIDEBAR - DUAL TIER */}
      <aside className="relative sticky top-0 hidden h-screen shrink-0 border-r border-border bg-card lg:flex">
        <div
          className="flex h-full transition-[width] duration-300 ease-in-out"
          style={{
            width: desktopCollapsed
              ? MODULE_STRIP_WIDTH
              : MODULE_STRIP_WIDTH + SUBMENU_PANEL_WIDTH,
          }}
        >
          {/* TIER 1: Module Strip */}
          <div className="z-10 flex w-[76px] shrink-0 flex-col items-center border-r border-sidebar-accent/30 bg-sidebar-bg pt-4 pb-14 backdrop-blur-xl">
            {/* Logo */}
            <Link
              href="/dashboard"
              title={`${appName} — Dashboard`}
              className={cn(
                "mb-5 flex h-11 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl transition-transform hover:scale-105",
                logoUrl
                  ? "border border-border/80 bg-white p-1 shadow-xs ring-1 ring-primary/10"
                  : "bg-primary text-primary-foreground shadow-sm",
              )}
            >
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logoUrl}
                  alt={appName}
                  className="h-full w-full scale-125 object-contain"
                />
              ) : (
                <Landmark className="h-5 w-5" />
              )}
            </Link>

            <div className="mb-3 h-px w-8 bg-border/70" />

            {/* Icons List */}
            <div className="no-scrollbar flex w-full flex-1 flex-col items-center gap-2 overflow-y-auto px-2.5">
              {visibleSections.map((section) => {
                const isActive = section.title === activeSectionTitle;
                return (
                  <button
                    key={section.title}
                    onClick={() => {
                      setActiveSectionTitle(section.title);
                      if (desktopCollapsed) setDesktopCollapsed(false);
                    }}
                    className={cn(
                      "group relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-all duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar-bg focus-visible:outline-none",
                      isActive
                        ? "bg-primary text-white shadow-sm shadow-primary/25"
                        : "text-sidebar-foreground/55 hover:bg-sidebar-accent/40 hover:text-sidebar-foreground",
                    )}
                    title={section.title}
                    aria-label={section.title}
                    aria-current={isActive ? "true" : undefined}
                  >
                    <section.icon
                      className="h-[19px] w-[19px]"
                      strokeWidth={isActive ? 2.4 : 1.9}
                    />
                  </button>
                );
              })}
            </div>

            {/* Expand Button when collapsed */}
            {desktopCollapsed && (
              <div className="mt-3 px-2.5">
                <button
                  onClick={() => setDesktopCollapsed(false)}
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-card text-primary shadow-xs ring-1 ring-border transition-colors hover:bg-primary hover:text-white"
                  title="Tampilkan sub-menu"
                  aria-label="Tampilkan sub-menu"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          {/* TIER 2: Sub-menu Panel */}
          <AnimatePresence initial={false}>
            {!desktopCollapsed && (
              <motion.div
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: SUBMENU_PANEL_WIDTH, opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={{ duration: 0.3, ease: "easeInOut" }}
                className="z-0 flex h-full flex-col overflow-hidden bg-sidebar-bg"
              >
                <div className="flex h-full w-[220px] flex-col">
                  <div className="flex items-center justify-between px-5 py-4">
                    <h2 className="font-outfit text-lg font-semibold tracking-tight text-sidebar-foreground">
                      {activeSection?.title}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setDesktopCollapsed(true)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-sidebar-foreground/45 transition-colors hover:bg-sidebar-accent/40 hover:text-sidebar-foreground"
                      title="Sembunyikan sub-menu"
                      aria-label="Sembunyikan sub-menu"
                    >
                      <PanelLeftClose className="h-4 w-4" />
                    </button>
                  </div>
                  <nav className="flex-1 overflow-y-auto px-4 pb-5">
                    <ul className="space-y-1">
                      {(() => {
                        // Compute best matching item once (longest href match)
                        const matchingItems = (activeSection?.items ?? []).filter(
                          (i) => i.active && (pathname === i.href || pathname.startsWith(`${i.href}/`))
                        );
                        const bestMatchHref = [...matchingItems].sort((a, b) => b.href.length - a.href.length)[0]?.href ?? null;

                        let lastGroup: string | undefined;
                        return activeSection?.items.map((item) => {
                          const isActive = bestMatchHref !== null && bestMatchHref === item.href;
                          const unreadCount =
                            (item.href === "/disposisi" ? unreadDisposisiCount : 0) +
                            (item.href === "/pengumuman" ? unreadAnnouncementCount : 0);

                          // Render group separator if group changed
                          const showGroupLabel = item.group && item.group !== lastGroup;
                          if (item.group) lastGroup = item.group;

                        if (!item.active) {
                          return (
                            <li key={item.href}>
                              {showGroupLabel && (
                                <p className="mb-0.5 mt-2 px-4 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground first:mt-0">
                                  {item.group}
                                </p>
                              )}
                              <div className="flex items-center gap-3 rounded-2xl px-4 py-2.5 text-sm text-muted-foreground opacity-80">
                                <item.icon className="h-[18px] w-[18px]" strokeWidth={2} />
                                <span className="flex-1 font-normal">{item.label}</span>
                                <LockKeyhole className="h-3.5 w-3.5" />
                              </div>
                            </li>
                          );
                        }

                        return (
                          <li key={item.href}>
                              {showGroupLabel && (
                                <p className="mb-0.5 mt-2 px-4 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground first:mt-0">
                                  {item.group}
                                </p>
                              )}
                            <Link
                              href={item.href}
                              aria-current={isActive ? "page" : undefined}
                              className={cn(
                                "group flex items-center gap-3 rounded-2xl px-4 py-2.5 text-sm font-normal transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar-bg",
                                isActive
                                  ? "bg-muted/80 font-medium text-primary"
                                  : "text-sidebar-foreground/70 hover:bg-sidebar-accent/20 hover:text-sidebar-foreground"
                              )}
                            >
                              <item.icon
                                className={cn(
                                  "h-[18px] w-[18px] transition-transform group-hover:scale-110",
                                  isActive ? "text-primary" : "text-muted-foreground"
                                )}
                                strokeWidth={isActive ? 2.5 : 2}
                              />
                              <span className="flex-1">{item.label}</span>
                              {unreadCount > 0 && (
                                <Badge
                                  variant={isActive ? "default" : "secondary"}
                                  className={cn(
                                    "rounded-full px-1.5 h-5 min-w-5 flex items-center justify-center text-[10px]",
                                    isActive ? "bg-primary text-white" : ""
                                  )}
                                >
                                  {unreadCount > 99 ? "99+" : unreadCount}
                                </Badge>
                              )}
                            </Link>
                          </li>
                        );
                      });
                      })()}
                    </ul>
                  </nav>
                  
                  {/* Footer Identitas Sistem */}
                  <div className="mt-auto border-t border-sidebar-accent/20 px-5 py-3.5">
                    <div className="flex items-center justify-between text-xs text-sidebar-foreground/60">
                      <span className="truncate font-medium text-sidebar-foreground/80">
                        {appName}
                      </span>
                      <span className="font-mono text-[11px]">IAI Jakarta</span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-sidebar-foreground/50">
                      {APP_BRAND_DESCRIPTION}
                    </p>
                  </div>

                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </aside>

      {/* MOBILE DRAWER */}
      <Drawer open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <DrawerContent side="left" aria-describedby={undefined}>
          <DrawerTitle className="sr-only">Navigasi utama</DrawerTitle>
          <div className="flex h-full min-h-0 flex-col">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "flex h-8 w-9 items-center justify-center overflow-hidden rounded-xl",
                    logoUrl
                      ? "border border-border/80 bg-white p-0.5 shadow-2xs"
                      : "bg-primary text-primary-foreground",
                  )}
                >
                  {logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logoUrl} alt={appName} className="h-full w-full scale-125 object-contain" />
                  ) : (
                    <Landmark className="h-4 w-4" />
                  )}
                </div>
                <span className="font-outfit text-sm font-medium text-foreground">{appName}</span>
              </div>
              <button
                type="button"
                onClick={() => onMobileOpenChange?.(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                aria-label="Tutup navigasi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Collapsible Sections */}
            <nav className="flex-1 overflow-y-auto py-3">
              {visibleSections.map((section) => {
                const sectionHasActiveItem = section.items.some(
                  (i) => i.active && (pathname === i.href || pathname.startsWith(`${i.href}/`))
                );
                return (
                  <MobileNavSection
                    key={section.title}
                    section={section}
                    pathname={pathname}
                    defaultOpen={sectionHasActiveItem}
                    unreadDisposisiCount={unreadDisposisiCount}
                    unreadAnnouncementCount={unreadAnnouncementCount}
                    onNavigate={() => onMobileOpenChange?.(false)}
                  />
                );
              })}
            </nav>

            {/* Footer */}
            <div className="border-t border-border/60 px-4 py-3">
              <div className="flex items-center gap-2.5 rounded-xl bg-muted/50 px-3 py-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground text-xs font-medium">
                  {userRole?.charAt(0).toUpperCase() || "A"}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-foreground truncate capitalize">{userRole || "Administrator"}</p>
                </div>
              </div>
            </div>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}

// --- Collapsible section for mobile navigation ---

interface MobileNavSectionProps {
  section: NavigationSection;
  pathname: string;
  defaultOpen: boolean;
  unreadDisposisiCount: number;
  unreadAnnouncementCount: number;
  onNavigate: () => void;
}

function MobileNavSection({
  section,
  pathname,
  defaultOpen,
  unreadDisposisiCount,
  unreadAnnouncementCount,
  onNavigate,
}: MobileNavSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  // Compute best matching item for active state
  const matchingItems = section.items.filter(
    (i) => i.active && (pathname === i.href || pathname.startsWith(`${i.href}/`))
  );
  const bestMatchHref = [...matchingItems].sort((a, b) => b.href.length - a.href.length)[0]?.href ?? null;

  return (
    <div className="px-2">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors",
          open ? "bg-muted/50" : "hover:bg-muted/30",
        )}
        aria-expanded={open}
      >
        <section.icon
          className={cn(
            "h-4 w-4 shrink-0",
            bestMatchHref ? "text-primary" : "text-muted-foreground",
          )}
          strokeWidth={bestMatchHref ? 2.5 : 2}
        />
        <span className="flex-1 text-sm font-medium text-foreground">{section.title}</span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 text-muted-foreground transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <ul className="mt-1 space-y-0.5 pb-2 pl-3">
          {section.items.map((item) => {
            const isActive = bestMatchHref === item.href;
            const unreadCount =
              (item.href === "/disposisi" ? unreadDisposisiCount : 0) +
              (item.href === "/pengumuman" ? unreadAnnouncementCount : 0);

            if (!item.active) {
              return (
                <li key={item.href}>
                  <div className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-muted-foreground/60">
                    <item.icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span className="flex-1 truncate">{item.label}</span>
                    <LockKeyhole className="h-3 w-3" />
                  </div>
                </li>
              );
            }

            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive
                      ? "bg-primary/10 font-medium text-primary"
                      : "text-foreground/70 hover:bg-muted/50 hover:text-foreground",
                  )}
                >
                  <item.icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      isActive ? "text-primary" : "text-muted-foreground",
                    )}
                    strokeWidth={isActive ? 2.5 : 2}
                  />
                  <span className="flex-1 truncate">{item.label}</span>
                  {unreadCount > 0 && (
                    <Badge
                      variant={isActive ? "default" : "secondary"}
                      className="rounded-full px-1.5 h-4.5 min-w-4.5 flex items-center justify-center text-[10px]"
                    >
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </Badge>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
