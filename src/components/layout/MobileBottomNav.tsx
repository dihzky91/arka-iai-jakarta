"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarOff, Clock, Home, Timer } from "lucide-react";
import type { Capability } from "@/lib/rbac/capabilities";
import { cn } from "@/lib/utils";

const shortcuts = [
  { href: "/dashboard", label: "Beranda", icon: Home },
  {
    href: "/absensi",
    label: "Absensi",
    icon: Clock,
    capability: "absensi:view",
  },
  { href: "/cuti", label: "Cuti", icon: CalendarOff, capability: "cuti:view" },
  {
    href: "/lembur",
    label: "Penugasan",
    icon: Timer,
    capability: "lembur:view",
  },
] satisfies {
  href: string;
  label: string;
  icon: typeof Clock;
  capability?: Capability;
}[];

interface MobileBottomNavProps {
  capabilities: Capability[];
  isSuperAdmin: boolean;
  menuOpen: boolean;
  onMenuToggle: () => void;
  onNavigate?: () => void;
}

const itemClassName =
  "row-start-1 grid min-h-[44px] min-w-[44px] grid-rows-[36px_16px] content-center justify-items-center gap-[2px] rounded-2xl text-[11px] leading-none font-medium whitespace-nowrap motion-safe:transition-colors active:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring min-[360px]:text-[12px]";

export function MobileBottomNav({
  capabilities,
  isSuperAdmin,
  menuOpen,
  onMenuToggle,
  onNavigate,
}: MobileBottomNavProps) {
  const pathname = usePathname();

  function renderShortcut(item: (typeof shortcuts)[number], index: number) {
    if (
      item.capability &&
      !isSuperAdmin &&
      !capabilities.includes(item.capability)
    ) {
      return null;
    }

    const Icon = item.icon;
    const active =
      pathname === item.href ||
      (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));

    return (
      <Link
        key={item.href}
        href={item.href}
        onNavigate={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          itemClassName,
          ["col-start-1", "col-start-2", "col-start-4", "col-start-5"][index],
          active
            ? "font-semibold text-primary"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <span
          className={cn(
            "grid h-8 w-10 place-items-center self-center rounded-full motion-safe:transition-colors",
            active && "bg-primary/12",
          )}
        >
          <Icon
            className={cn("size-5", active && "stroke-[2.25]")}
            aria-hidden="true"
          />
        </span>
        <span className="self-center">{item.label}</span>
      </Link>
    );
  }

  return (
    <nav
      aria-label="Navigasi bawah mobile"
      className={cn(
        "mx-[max(12px,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] grid h-(--mobile-nav-height) shrink-0 grid-cols-[1.04fr_1fr_0.92fr_1fr_1.04fr] rounded-[26px] border border-border/60 bg-card supports-[backdrop-filter:blur(16px)]:bg-card/80 supports-[backdrop-filter:blur(16px)]:backdrop-blur-[16px] supports-[backdrop-filter:blur(16px)]:backdrop-saturate-150 dark:border-white/10 px-[10px] pb-[4px] shadow-lg shadow-foreground/10 lg:hidden",
        menuOpen
          ? "mb-(--mobile-nav-bottom)"
          : "fixed inset-x-0 bottom-(--mobile-nav-bottom) z-40",
      )}
    >
      {shortcuts.slice(0, 2).map(renderShortcut)}
      <button
        type="button"
        onClick={onMenuToggle}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        aria-label={menuOpen ? "Tutup Menu ARKA" : "Buka Menu ARKA"}
        className={cn(
          itemClassName,
          "group relative col-start-3 font-semibold",
          menuOpen ? "text-primary" : "text-foreground",
        )}
      >
        <span
          className={cn(
            "absolute -top-(--mobile-nav-logo-rise) grid size-[clamp(46px,14.5vw,54px)] place-items-center rounded-full border-2 bg-card p-0.5 shadow-md motion-safe:transition-transform motion-safe:group-active:scale-95",
            menuOpen ? "border-primary/55" : "border-border",
          )}
        >
          <Image
            src="/icons/icon-192x192.png"
            alt=""
            width={48}
            height={48}
            className="size-full rounded-full bg-[#132847]"
          />
        </span>
        <span className="row-start-2 self-center">Menu</span>
      </button>
      {shortcuts.slice(2).map((item, index) => renderShortcut(item, index + 2))}
    </nav>
  );
}
