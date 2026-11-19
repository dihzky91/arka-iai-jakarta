"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Banknote, FilePlus2, Settings } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  {
    href: "/keuangan/honorarium/pengajuan",
    label: "Pengajuan",
    icon: FilePlus2,
  },
  {
    href: "/keuangan/honorarium",
    label: "Antrian Pembayaran",
    icon: Banknote,
  },
  {
    href: "/keuangan/honorarium/pengaturan-tarif",
    label: "Pengaturan Tarif",
    icon: Settings,
  },
] as const;

export function HonorariumHubTabs() {
  const pathname = usePathname();
  const isPengajuan = pathname.startsWith("/keuangan/honorarium/pengajuan");
  const isTarif = pathname.startsWith(
    "/keuangan/honorarium/pengaturan-tarif",
  );

  return (
    <div className="mb-5 flex flex-wrap gap-1 rounded-xl border bg-muted/30 p-1">
      {TABS.map((tab) => {
        const active =
          tab.href === "/keuangan/honorarium/pengajuan"
            ? isPengajuan
            : tab.href === "/keuangan/honorarium/pengaturan-tarif"
              ? isTarif
              : !isPengajuan && !isTarif;
        const Icon = tab.icon;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition-colors",
              active
                ? "bg-background font-medium text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
