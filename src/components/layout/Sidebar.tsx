"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChevronDown,
  ChevronRight,
  Landmark,
  LockKeyhole,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  navigationSections,
  type NavRole,
  type NavigationItem,
  type NavigationSection,
} from "@/components/layout/navigation";
import { APP_BRAND_NAME } from "@/lib/branding";
import type { Capability } from "@/lib/rbac/capabilities";

const SIDEBAR_COLLAPSED_KEY = "iai-sidebar-collapsed";
const EMPTY_CAPABILITIES: Capability[] = [];

const EXPANDED_WIDTH = 264;
const COLLAPSED_WIDTH = 72;

const SECTION_CLUSTERS: { label: string | null; titles: string[] }[] = [
  { label: null, titles: ["Utama", "Projects"] },
  {
    label: "Operasional",
    titles: ["Kepegawaian", "Persuratan", "Sertifikat & Kegiatan"],
  },
  {
    label: "Program & Akademik",
    titles: ["Program & Ujian", "Rekrutmen", "PPL & Evaluasi"],
  },
  { label: "Keuangan & Sistem", titles: ["Keuangan", "Administrasi"] },
];

function getItemUnreadCount(
  href: string,
  unreadDisposisiCount: number,
  unreadAnnouncementCount: number,
): number {
  return (
    (href === "/disposisi" ? unreadDisposisiCount : 0) +
    (href === "/pengumuman" ? unreadAnnouncementCount : 0)
  );
}

function getSectionUnreadCount(
  section: NavigationSection,
  unreadDisposisiCount: number,
  unreadAnnouncementCount: number,
): number {
  return section.items.reduce(
    (sum, item) =>
      sum +
      getItemUnreadCount(
        item.href,
        unreadDisposisiCount,
        unreadAnnouncementCount,
      ),
    0,
  );
}

function findActiveMatch(
  sections: NavigationSection[],
  pathname: string,
): { sectionTitle: string | null; href: string | null } {
  let bestTitle: string | null = null;
  let bestHref: string | null = null;
  let bestLength = -1;

  for (const section of sections) {
    for (const item of section.items) {
      if (
        item.active &&
        (pathname === item.href || pathname.startsWith(`${item.href}/`))
      ) {
        if (item.href.length > bestLength) {
          bestLength = item.href.length;
          bestTitle = section.title;
          bestHref = item.href;
        }
      }
    }
  }

  return { sectionTitle: bestTitle, href: bestHref };
}

interface SidebarProps {
  unreadDisposisiCount?: number;
  unreadAnnouncementCount?: number;
  systemIdentity?: { namaSistem: string; logoUrl: string | null };
  userRole?: NavRole | null;
  userCapabilities?: Capability[];
  isSuperAdmin?: boolean;
  mobileOpen?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
  onOpenSearch?: () => void;
  pathname?: string;
}

interface FlyoutState {
  section: NavigationSection;
  top: number;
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
  onOpenSearch,
  pathname: pathnameProp,
}: SidebarProps) {
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const hasLoadedCollapsedRef = useRef(false);
  const [flyout, setFlyout] = useState<FlyoutState | null>(null);
  const flyoutCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const pathnameFromHook = usePathname();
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

  // Filter section + item berdasarkan role & capability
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

  // Kelompokkan section ke cluster visual agar navigasi terstruktur
  const clusteredSections = useMemo(() => {
    const sectionMap = new Map(visibleSections.map((s) => [s.title, s]));
    const assigned = new Set<string>();
    const clusters: { label: string | null; sections: NavigationSection[] }[] =
      [];

    for (const cluster of SECTION_CLUSTERS) {
      const matched = cluster.titles
        .map((title) => sectionMap.get(title))
        .filter((s): s is NavigationSection => Boolean(s));

      if (matched.length > 0) {
        matched.forEach((s) => assigned.add(s.title));
        clusters.push({ label: cluster.label, sections: matched });
      }
    }

    // Fallback jika ada section baru yang belum masuk SECTION_CLUSTERS
    const unassigned = visibleSections.filter((s) => !assigned.has(s.title));
    if (unassigned.length > 0) {
      clusters.push({ label: "Lainnya", sections: unassigned });
    }

    return clusters;
  }, [visibleSections]);

  const activeMatch = useMemo(
    () => findActiveMatch(visibleSections, pathname),
    [visibleSections, pathname],
  );

  const [openSections, setOpenSections] = useState<Record<string, boolean>>(
    () => {
      const initialTitle =
        activeMatch.sectionTitle ?? visibleSections[0]?.title ?? null;
      return initialTitle ? { [initialTitle]: true } : {};
    },
  );

  // Auto-buka section aktif ketika berpindah halaman
  useEffect(() => {
    if (activeMatch.sectionTitle) {
      setOpenSections((prev) =>
        prev[activeMatch.sectionTitle!]
          ? prev
          : { ...prev, [activeMatch.sectionTitle!]: true },
      );
    }
  }, [activeMatch.sectionTitle]);

  // Baca state collapse dari localStorage tanpa menyebabkan null flicker
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
      if (saved === "1") {
        setDesktopCollapsed(true);
      }
    } catch {
      // ignore
    } finally {
      hasLoadedCollapsedRef.current = true;
    }
  }, []);

  useEffect(() => {
    if (!hasLoadedCollapsedRef.current) return;
    try {
      if (desktopCollapsed) {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "1");
      } else {
        window.localStorage.removeItem(SIDEBAR_COLLAPSED_KEY);
      }
    } catch {
      // ignore
    }
  }, [desktopCollapsed]);

  // Tutup flyout saat berpindah rute, expand, atau tekan Escape
  useEffect(() => {
    setFlyout(null);
  }, [pathname, desktopCollapsed]);

  useEffect(() => {
    if (!flyout) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFlyout(null);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [flyout]);

  const cancelFlyoutClose = useCallback(() => {
    if (flyoutCloseTimerRef.current) {
      clearTimeout(flyoutCloseTimerRef.current);
      flyoutCloseTimerRef.current = null;
    }
  }, []);

  const scheduleFlyoutClose = useCallback(() => {
    cancelFlyoutClose();
    flyoutCloseTimerRef.current = setTimeout(() => {
      setFlyout(null);
    }, 150);
  }, [cancelFlyoutClose]);

  const openFlyoutFor = useCallback(
    (section: NavigationSection, triggerEl: HTMLElement) => {
      cancelFlyoutClose();
      const rect = triggerEl.getBoundingClientRect();
      // Estimasi tinggi flyout agar tidak keluar dari batas bawah layar
      const estimatedHeight = Math.min(section.items.length * 40 + 72, 420);
      const maxTop = Math.max(12, window.innerHeight - estimatedHeight - 16);
      const top = Math.min(Math.max(12, rect.top - 8), maxTop);
      setFlyout({ section, top });
    },
    [cancelFlyoutClose],
  );

  const toggleSection = useCallback((title: string) => {
    setOpenSections((prev) => ({ ...prev, [title]: !prev[title] }));
  }, []);

  return (
    <>
      {/* DESKTOP SIDEBAR — IMMERSIVE INSET RAIL & SMART ACCORDION */}
      <div
        aria-hidden="true"
        className="hidden shrink-0 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:block"
        style={{ width: desktopCollapsed ? COLLAPSED_WIDTH : EXPANDED_WIDTH }}
      />
      <aside
        className="fixed top-0 left-0 z-20 hidden h-screen shrink-0 select-none bg-sidebar-bg text-sidebar-foreground transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:flex lg:flex-col"
        style={{ width: desktopCollapsed ? COLLAPSED_WIDTH : EXPANDED_WIDTH }}
      >
        <TooltipProvider delayDuration={180}>
          {/* Brand Header */}
          <div
            className={cn(
              "flex h-16 shrink-0 items-center",
              desktopCollapsed
                ? "justify-center px-2"
                : "justify-between px-4",
            )}
          >
            <Link
              href="/dashboard"
              title={`${appName} — Dashboard`}
              className={cn(
                "group flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                desktopCollapsed && "justify-center",
              )}
            >
              <div
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl transition-transform duration-200 group-hover:scale-105",
                  logoUrl
                    ? "border border-sidebar-foreground/10 bg-white p-1 shadow-xs"
                    : "bg-primary text-primary-foreground shadow-sm",
                )}
              >
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoUrl}
                    alt={appName}
                    className="h-full w-full scale-110 object-contain"
                  />
                ) : (
                  <Landmark className="h-4.5 w-4.5" />
                )}
              </div>

              {!desktopCollapsed && (
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-outfit text-[15px] font-semibold tracking-tight text-sidebar-foreground">
                      {appName}
                    </span>
                  </div>
                  <p className="truncate text-[11px] leading-tight text-sidebar-foreground/55">
                    IAI Jakarta
                  </p>
                </div>
              )}
            </Link>

            {!desktopCollapsed && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setDesktopCollapsed(true)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sidebar-foreground/50 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label="Perkecil sidebar"
                  >
                    <PanelLeftClose className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" className="text-xs">
                  Perkecil sidebar
                </TooltipContent>
              </Tooltip>
            )}
          </div>

          {/* Quick Search Trigger (Ctrl+K) */}
          {onOpenSearch && (
            <div className={cn("shrink-0 pb-3", desktopCollapsed ? "px-3" : "px-3.5")}>
              {desktopCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={onOpenSearch}
                      className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-sidebar-foreground/10 bg-sidebar-accent/55 text-sidebar-foreground/70 transition-all hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label="Cari cepat (Ctrl+K)"
                    >
                      <Search className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="text-xs">
                    Cari cepat (Ctrl+K)
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  type="button"
                  onClick={onOpenSearch}
                  className="group flex w-full items-center gap-2.5 rounded-xl border border-sidebar-foreground/10 bg-sidebar-accent/50 px-3 py-2 text-left text-xs text-sidebar-foreground/60 transition-all hover:border-sidebar-foreground/20 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Search className="h-3.5 w-3.5 shrink-0 text-sidebar-foreground/50 transition-colors group-hover:text-sidebar-foreground" />
                  <span className="flex-1 truncate">Cari cepat...</span>
                  <kbd className="rounded-md border border-sidebar-foreground/15 bg-sidebar-bg/70 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sidebar-foreground/60">
                    Ctrl K
                  </kbd>
                </button>
              )}
            </div>
          )}

          {/* Main Scrollable Navigation */}
          <nav
            aria-label="Navigasi utama"
            className={cn(
              "no-scrollbar flex-1 overflow-y-auto pb-4",
              desktopCollapsed ? "px-2.5" : "px-3",
            )}
          >
            {clusteredSections.map((cluster, clusterIdx) => (
              <div
                key={cluster.label ?? `cluster-${clusterIdx}`}
                className={cn(clusterIdx > 0 && "mt-4")}
              >
                {/* Cluster Header / Divider */}
                {cluster.label &&
                  (desktopCollapsed ? (
                    <div className="mx-auto my-2.5 h-px w-7 bg-sidebar-foreground/12" />
                  ) : (
                    <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-sidebar-foreground/45">
                      {cluster.label}
                    </p>
                  ))}

                <div className="space-y-1">
                  {cluster.sections.map((section) => {
                    const isSectionActive =
                      activeMatch.sectionTitle === section.title;
                    const sectionUnread = getSectionUnreadCount(
                      section,
                      unreadDisposisiCount,
                      unreadAnnouncementCount,
                    );
                    const isSingleItem = section.items.length === 1;
                    const singleItem = isSingleItem ? section.items[0] : null;

                    // ── COLLAPSED MODE (Slim Icon Rail + Hover Flyout) ──
                    if (desktopCollapsed) {
                      if (singleItem && singleItem.active) {
                        const isItemActive =
                          isSectionActive &&
                          activeMatch.href === singleItem.href;
                        return (
                          <Tooltip key={section.title}>
                            <TooltipTrigger asChild>
                              <Link
                                href={singleItem.href}
                                aria-label={singleItem.label}
                                aria-current={isItemActive ? "page" : undefined}
                                onMouseEnter={scheduleFlyoutClose}
                                className={cn(
                                  "relative mx-auto flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                  isItemActive
                                    ? "bg-primary text-primary-foreground shadow-sm shadow-primary/25"
                                    : "text-sidebar-foreground/65 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                                )}
                              >
                                <section.icon
                                  className="h-[19px] w-[19px]"
                                  strokeWidth={isItemActive ? 2.3 : 1.9}
                                />
                                {sectionUnread > 0 && (
                                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-destructive ring-2 ring-sidebar-bg" />
                                )}
                              </Link>
                            </TooltipTrigger>
                            <TooltipContent side="right" className="text-xs">
                              {singleItem.label}
                            </TooltipContent>
                          </Tooltip>
                        );
                      }

                      const isFlyoutOpen =
                        flyout?.section.title === section.title;

                      return (
                        <button
                          key={section.title}
                          type="button"
                          onMouseEnter={(e) =>
                            openFlyoutFor(section, e.currentTarget)
                          }
                          onMouseLeave={scheduleFlyoutClose}
                          onClick={(e) =>
                            openFlyoutFor(section, e.currentTarget)
                          }
                          aria-label={section.title}
                          aria-expanded={isFlyoutOpen}
                          className={cn(
                            "relative mx-auto flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            isSectionActive
                              ? "bg-primary text-primary-foreground shadow-sm shadow-primary/25"
                              : isFlyoutOpen
                                ? "bg-sidebar-accent text-sidebar-foreground"
                                : "text-sidebar-foreground/65 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                          )}
                        >
                          <section.icon
                            className="h-[19px] w-[19px]"
                            strokeWidth={isSectionActive ? 2.3 : 1.9}
                          />
                          {sectionUnread > 0 && (
                            <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-destructive ring-2 ring-sidebar-bg" />
                          )}
                        </button>
                      );
                    }

                    // ── EXPANDED MODE: Single-Item Direct Link ──
                    if (singleItem) {
                      const isItemActive =
                        isSectionActive && activeMatch.href === singleItem.href;

                      if (!singleItem.active) {
                        return (
                          <div
                            key={section.title}
                            className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13.5px] text-sidebar-foreground/45"
                          >
                            <singleItem.icon className="h-4 w-4 shrink-0" />
                            <span className="flex-1 truncate">
                              {singleItem.label}
                            </span>
                            <LockKeyhole className="h-3.5 w-3.5 shrink-0" />
                          </div>
                        );
                      }

                      return (
                        <Link
                          key={section.title}
                          href={singleItem.href}
                          aria-current={isItemActive ? "page" : undefined}
                          className={cn(
                            "group relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            isItemActive
                              ? "font-medium text-primary-foreground"
                              : "font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
                          )}
                        >
                          {isItemActive && (
                            <motion.span
                              layoutId="sidebar-active-pill"
                              transition={{
                                type: "spring",
                                stiffness: 380,
                                damping: 32,
                              }}
                              className="absolute inset-0 rounded-xl bg-primary shadow-sm shadow-primary/25"
                            />
                          )}
                          <singleItem.icon
                            className={cn(
                              "relative z-10 h-4 w-4 shrink-0 transition-transform duration-150 group-hover:scale-105",
                              isItemActive
                                ? "text-primary-foreground"
                                : "text-sidebar-foreground/55 group-hover:text-sidebar-foreground",
                            )}
                            strokeWidth={isItemActive ? 2.3 : 1.9}
                          />
                          <span className="relative z-10 flex-1 truncate">
                            {singleItem.label}
                          </span>
                          {sectionUnread > 0 && (
                            <Badge
                              variant={isItemActive ? "secondary" : "default"}
                              className="relative z-10 flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px]"
                            >
                              {sectionUnread > 99 ? "99+" : sectionUnread}
                            </Badge>
                          )}
                        </Link>
                      );
                    }

                    // ── EXPANDED MODE: Smart Accordion Section ──
                    const isOpen = Boolean(openSections[section.title]);

                    return (
                      <div key={section.title}>
                        <button
                          type="button"
                          onClick={() => toggleSection(section.title)}
                          aria-expanded={isOpen}
                          className={cn(
                            "group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            isSectionActive
                              ? "font-semibold text-sidebar-foreground"
                              : "font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
                          )}
                        >
                          <section.icon
                            className={cn(
                              "h-4 w-4 shrink-0 transition-colors",
                              isSectionActive
                                ? "text-primary"
                                : "text-sidebar-foreground/55 group-hover:text-sidebar-foreground",
                            )}
                            strokeWidth={isSectionActive ? 2.3 : 1.9}
                          />
                          <span className="flex-1 truncate">
                            {section.title}
                          </span>

                          {!isOpen && sectionUnread > 0 && (
                            <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                              {sectionUnread > 99 ? "99+" : sectionUnread}
                            </span>
                          )}

                          <ChevronDown
                            className={cn(
                              "h-3.5 w-3.5 shrink-0 text-sidebar-foreground/45 transition-transform duration-200",
                              isOpen && "rotate-180 text-sidebar-foreground/70",
                            )}
                          />
                        </button>

                        <AnimatePresence initial={false}>
                          {isOpen && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{
                                duration: 0.22,
                                ease: [0.22, 1, 0.36, 1],
                              }}
                              className="overflow-hidden"
                            >
                              <ul className="ml-4 mt-1 space-y-0.5 border-l border-sidebar-foreground/12 pb-1.5 pl-2.5">
                                {(() => {
                                  let lastGroup: string | undefined;
                                  return section.items.map((item) => {
                                    const isItemActive =
                                      isSectionActive &&
                                      activeMatch.href === item.href;
                                    const unreadCount = getItemUnreadCount(
                                      item.href,
                                      unreadDisposisiCount,
                                      unreadAnnouncementCount,
                                    );
                                    const showGroupLabel =
                                      item.group && item.group !== lastGroup;
                                    if (item.group) lastGroup = item.group;

                                    if (!item.active) {
                                      return (
                                        <li key={item.href}>
                                          {showGroupLabel && (
                                            <p className="mb-1 mt-2.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/40 first:mt-1">
                                              {item.group}
                                            </p>
                                          )}
                                          <div className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-sidebar-foreground/40">
                                            <item.icon className="h-3.5 w-3.5 shrink-0" />
                                            <span className="flex-1 truncate">
                                              {item.label}
                                            </span>
                                            <LockKeyhole className="h-3 w-3 shrink-0" />
                                          </div>
                                        </li>
                                      );
                                    }

                                    return (
                                      <li key={item.href}>
                                        {showGroupLabel && (
                                          <p className="mb-1 mt-2.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/40 first:mt-1">
                                            {item.group}
                                          </p>
                                        )}
                                        <Link
                                          href={item.href}
                                          aria-current={
                                            isItemActive ? "page" : undefined
                                          }
                                          className={cn(
                                            "group relative flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-[13px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                            isItemActive
                                              ? "font-medium text-primary-foreground"
                                              : "text-sidebar-foreground/70 hover:bg-sidebar-accent/65 hover:text-sidebar-foreground",
                                          )}
                                        >
                                          {isItemActive && (
                                            <motion.span
                                              layoutId="sidebar-active-pill"
                                              transition={{
                                                type: "spring",
                                                stiffness: 380,
                                                damping: 32,
                                              }}
                                              className="absolute inset-0 rounded-xl bg-primary shadow-sm shadow-primary/25"
                                            />
                                          )}
                                          <item.icon
                                            className={cn(
                                              "relative z-10 h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-hover:scale-105",
                                              isItemActive
                                                ? "text-primary-foreground"
                                                : "text-sidebar-foreground/50 group-hover:text-sidebar-foreground",
                                            )}
                                            strokeWidth={
                                              isItemActive ? 2.3 : 1.9
                                            }
                                          />
                                          <span className="relative z-10 flex-1 truncate">
                                            {item.label}
                                          </span>
                                          {unreadCount > 0 && (
                                            <span
                                              className={cn(
                                                "relative z-10 flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1.5 text-[10px] font-semibold",
                                                isItemActive
                                                  ? "bg-primary-foreground/20 text-primary-foreground"
                                                  : "bg-primary text-primary-foreground",
                                              )}
                                            >
                                              {unreadCount > 99
                                                ? "99+"
                                                : unreadCount}
                                            </span>
                                          )}
                                        </Link>
                                      </li>
                                    );
                                  });
                                })()}
                              </ul>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          {/* Footer */}
          <div
            className={cn(
              "shrink-0 border-t border-sidebar-foreground/10",
              desktopCollapsed ? "p-2.5" : "px-4 py-3",
            )}
          >
            {desktopCollapsed ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setDesktopCollapsed(false)}
                    className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-sidebar-foreground/10 bg-sidebar-accent/55 text-sidebar-foreground/75 transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label="Perlebar sidebar"
                  >
                    <PanelLeftOpen className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" className="text-xs">
                  Perlebar sidebar
                </TooltipContent>
              </Tooltip>
            ) : (
              <div className="flex items-center justify-between text-[11px] text-sidebar-foreground/55">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500/90 shadow-[0_0_6px_rgba(16,185,129,0.5)]" />
                  <span className="truncate font-medium text-sidebar-foreground/75">
                    {appName} Workspace
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[10px] opacity-75">
                  IAI JKT
                </span>
              </div>
            )}
          </div>
        </TooltipProvider>
      </aside>

      {/* FLOATING HOVER-FLYOUT PANEL (Collapsed Desktop Mode) */}
      <AnimatePresence>
        {desktopCollapsed && flyout && (
          <motion.div
            key={flyout.section.title}
            initial={{ opacity: 0, x: -8, scale: 0.98 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            onMouseEnter={cancelFlyoutClose}
            onMouseLeave={scheduleFlyoutClose}
            style={{ top: flyout.top, left: COLLAPSED_WIDTH + 6 }}
            className="fixed z-50 hidden max-h-[calc(100vh-24px)] w-60 flex-col overflow-hidden rounded-2xl border border-border/80 bg-popover/95 p-2 text-popover-foreground shadow-xl backdrop-blur-xl lg:flex"
          >
            <div className="flex items-center justify-between border-b border-border/60 px-2.5 pb-2 pt-1">
              <div className="flex items-center gap-2 min-w-0">
                <flyout.section.icon className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate font-outfit text-sm font-semibold text-foreground">
                  {flyout.section.title}
                </span>
              </div>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
            </div>

            <ul className="no-scrollbar mt-1.5 flex-1 space-y-0.5 overflow-y-auto">
              {(() => {
                let lastGroup: string | undefined;
                return flyout.section.items.map((item: NavigationItem) => {
                  const isItemActive =
                    activeMatch.sectionTitle === flyout.section.title &&
                    activeMatch.href === item.href;
                  const unreadCount = getItemUnreadCount(
                    item.href,
                    unreadDisposisiCount,
                    unreadAnnouncementCount,
                  );
                  const showGroupLabel =
                    item.group && item.group !== lastGroup;
                  if (item.group) lastGroup = item.group;

                  if (!item.active) {
                    return (
                      <li key={item.href}>
                        {showGroupLabel && (
                          <p className="mb-0.5 mt-2 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground first:mt-0.5">
                            {item.group}
                          </p>
                        )}
                        <div className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs text-muted-foreground/60">
                          <item.icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="flex-1 truncate">{item.label}</span>
                          <LockKeyhole className="h-3 w-3 shrink-0" />
                        </div>
                      </li>
                    );
                  }

                  return (
                    <li key={item.href}>
                      {showGroupLabel && (
                        <p className="mb-0.5 mt-2 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground first:mt-0.5">
                          {item.group}
                        </p>
                      )}
                      <Link
                        href={item.href}
                        onClick={() => setFlyout(null)}
                        aria-current={isItemActive ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] transition-colors",
                          isItemActive
                            ? "bg-primary font-medium text-primary-foreground shadow-xs"
                            : "text-foreground/80 hover:bg-muted hover:text-foreground",
                        )}
                      >
                        <item.icon
                          className={cn(
                            "h-3.5 w-3.5 shrink-0",
                            isItemActive
                              ? "text-primary-foreground"
                              : "text-muted-foreground",
                          )}
                          strokeWidth={isItemActive ? 2.3 : 1.9}
                        />
                        <span className="flex-1 truncate">{item.label}</span>
                        {unreadCount > 0 && (
                          <Badge
                            variant={isItemActive ? "secondary" : "default"}
                            className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1.5 text-[10px]"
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
          </motion.div>
        )}
      </AnimatePresence>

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
                    "flex h-8 w-8 items-center justify-center overflow-hidden rounded-xl",
                    logoUrl
                      ? "border border-border/80 bg-white p-0.5 shadow-2xs"
                      : "bg-primary text-primary-foreground",
                  )}
                >
                  {logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={logoUrl}
                      alt={appName}
                      className="h-full w-full scale-110 object-contain"
                    />
                  ) : (
                    <Landmark className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-outfit text-sm font-semibold text-foreground">
                    {appName}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    IAI Jakarta
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onMobileOpenChange?.(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label="Tutup navigasi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Quick Search on Mobile */}
            {onOpenSearch && (
              <div className="border-b border-border/50 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onMobileOpenChange?.(false);
                    onOpenSearch();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl border border-border/80 bg-muted/50 px-3 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>Cari surat, disposisi, atau menu...</span>
                </button>
              </div>
            )}

            {/* Collapsible Sections */}
            <nav className="flex-1 overflow-y-auto py-3">
              {visibleSections.map((section) => {
                const sectionHasActiveItem =
                  activeMatch.sectionTitle === section.title;
                return (
                  <MobileNavSection
                    key={section.title}
                    section={section}
                    activeHref={
                      sectionHasActiveItem ? activeMatch.href : null
                    }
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
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-xs font-medium text-primary-foreground">
                  {userRole?.charAt(0).toUpperCase() || "A"}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium capitalize text-foreground">
                    {userRole || "Administrator"}
                  </p>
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
  activeHref: string | null;
  defaultOpen: boolean;
  unreadDisposisiCount: number;
  unreadAnnouncementCount: number;
  onNavigate: () => void;
}

function MobileNavSection({
  section,
  activeHref,
  defaultOpen,
  unreadDisposisiCount,
  unreadAnnouncementCount,
  onNavigate,
}: MobileNavSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const sectionUnread = getSectionUnreadCount(
    section,
    unreadDisposisiCount,
    unreadAnnouncementCount,
  );

  // Direct link jika hanya 1 item
  if (section.items.length === 1 && section.items[0]?.active) {
    const item = section.items[0];
    const isActive = activeHref === item.href;
    return (
      <div className="px-2 py-0.5">
        <Link
          href={item.href}
          onClick={onNavigate}
          aria-current={isActive ? "page" : undefined}
          className={cn(
            "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
            isActive
              ? "bg-primary text-primary-foreground shadow-xs"
              : "text-foreground/80 hover:bg-muted/50 hover:text-foreground",
          )}
        >
          <item.icon
            className={cn(
              "h-4 w-4 shrink-0",
              isActive ? "text-primary-foreground" : "text-muted-foreground",
            )}
            strokeWidth={isActive ? 2.3 : 1.9}
          />
          <span className="flex-1 truncate">{item.label}</span>
          {sectionUnread > 0 && (
            <Badge
              variant={isActive ? "secondary" : "default"}
              className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1.5 text-[10px]"
            >
              {sectionUnread > 99 ? "99+" : sectionUnread}
            </Badge>
          )}
        </Link>
      </div>
    );
  }

  return (
    <div className="px-2 py-0.5">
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
            activeHref ? "text-primary" : "text-muted-foreground",
          )}
          strokeWidth={activeHref ? 2.4 : 2}
        />
        <span className="flex-1 text-sm font-medium text-foreground">
          {section.title}
        </span>
        {!open && sectionUnread > 0 && (
          <Badge className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1.5 text-[10px]">
            {sectionUnread > 99 ? "99+" : sectionUnread}
          </Badge>
        )}
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 text-muted-foreground transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <ul className="ml-4 mt-1 space-y-0.5 border-l border-border/70 pb-2 pl-2.5">
          {section.items.map((item) => {
            const isActive = activeHref === item.href;
            const unreadCount = getItemUnreadCount(
              item.href,
              unreadDisposisiCount,
              unreadAnnouncementCount,
            );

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
                      ? "bg-primary font-medium text-primary-foreground shadow-xs"
                      : "text-foreground/75 hover:bg-muted/50 hover:text-foreground",
                  )}
                >
                  <item.icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      isActive
                        ? "text-primary-foreground"
                        : "text-muted-foreground",
                    )}
                    strokeWidth={isActive ? 2.4 : 2}
                  />
                  <span className="flex-1 truncate">{item.label}</span>
                  {unreadCount > 0 && (
                    <Badge
                      variant={isActive ? "secondary" : "default"}
                      className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1.5 text-[10px]"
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
