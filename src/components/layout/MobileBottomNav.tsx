"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SVGProps, JSX } from "react";
import type { Capability } from "@/lib/rbac/capabilities";
import { cn } from "@/lib/utils";

type SignatureIconProps = SVGProps<SVGSVGElement>;

function SignatureIcon({ children, ...props }: SignatureIconProps) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" {...props}>{children}</svg>;
}

function Home(props: SignatureIconProps) {
  return <SignatureIcon {...props}><path d="M3 10.5 12 3l9 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19.5Z" fill="currentColor" fillOpacity=".13"/><path d="M9 21v-8h6v8" fill="currentColor" fillOpacity=".28"/><path d="m15 5.5 4 3.3" strokeWidth="2.5"/></SignatureIcon>;
}

function Clock(props: SignatureIconProps) {
  return <SignatureIcon {...props}><rect x="3" y="2.5" width="18" height="19" rx="5" fill="currentColor" fillOpacity=".13"/><path d="M12 6v5l4 2"/><path d="m6.5 16 2.5 2.5 4-4" strokeWidth="2.2"/></SignatureIcon>;
}

function CalendarOff(props: SignatureIconProps) {
  return <SignatureIcon {...props}><rect x="3" y="5" width="18" height="16" rx="4" fill="currentColor" fillOpacity=".13"/><path d="M7 3v4m10-4v4M3 10h18"/><path d="M10 14v3m4-3v3" strokeWidth="2.5"/></SignatureIcon>;
}

function Timer(props: SignatureIconProps) {
  return <SignatureIcon {...props}><rect x="4" y="4" width="16" height="18" rx="4" fill="currentColor" fillOpacity=".13"/><rect x="8" y="2" width="8" height="5" rx="2" fill="currentColor" fillOpacity=".25"/><path d="m8 12 2 2 5-5M8 18h8"/></SignatureIcon>;
}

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
  icon: (props: SignatureIconProps) => JSX.Element;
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
            className={cn("size-6", active && "stroke-[2.1]")}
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
      data-mobile-navigation={menuOpen ? undefined : ""}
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
