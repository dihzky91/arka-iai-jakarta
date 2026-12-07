"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarOff,
  Clock,
  LayoutDashboard,
  Menu,
  Timer,
} from "lucide-react";
import type { Capability } from "@/lib/rbac/capabilities";

interface MobileBottomNavProps {
  capabilities: Capability[];
  isSuperAdmin: boolean;
  onOpenSidebar: () => void;
}

export function MobileBottomNav({
  capabilities,
  isSuperAdmin,
  onOpenSidebar,
}: MobileBottomNavProps) {
  const pathname = usePathname();
  const capSet = new Set(capabilities);

  const canSee = (cap?: Capability) =>
    isSuperAdmin || !cap || capSet.has(cap);

  const items = [
    {
      href: "/dashboard",
      label: "Beranda",
      icon: LayoutDashboard,
      show: true,
    },
    {
      href: "/absensi",
      label: "Absensi",
      icon: Clock,
      show: canSee("absensi:view"),
    },
    {
      href: "/cuti",
      label: "Cuti",
      icon: CalendarOff,
      show: canSee("cuti:view"),
    },
    {
      href: "/lembur",
      label: "Penugasan",
      icon: Timer,
      show: canSee("lembur:view"),
    },
  ].filter((item) => item.show);

  return (
    <nav
      aria-label="Navigasi bawah mobile"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-card/95 backdrop-blur-md lg:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="flex h-16 items-stretch justify-around px-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.href ||
            (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[11px] font-medium transition-colors ${
                active
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className={`h-5 w-5 ${active ? "stroke-[2.25]" : ""}`} />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={onOpenSidebar}
          className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <Menu className="h-5 w-5" />
          <span className="truncate">Menu</span>
        </button>
      </div>
    </nav>
  );
}
