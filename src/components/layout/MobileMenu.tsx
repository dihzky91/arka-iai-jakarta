"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ChevronRight, LockKeyhole, Search, X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  Dialog,
  DialogClose,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import type { NavigationSection } from "@/components/layout/navigation";
import type { Capability } from "@/lib/rbac/capabilities";
import { cn } from "@/lib/utils";

const moduleIconPaths: Record<string, string[]> = {
  "Utama": [
    "M3 3h8v8H3ZM14 3h7v8h-7ZM3 14h8v7H3ZM14 14h7v7h-7Z"
  ],
  "Projects": [
    "M3 5h7l2 3h9v13H3Z",
    "M7 17v-4m5 4v-6m5 6v-3"
  ],
  "Kepegawaian": [
    "M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8ZM5 21v-3a7 7 0 0 1 14 0v3Z",
    "M3 7v5m18-5v5"
  ],
  "Persuratan": [
    "M3 5h18v14H3Z",
    "m3 6 9 7 9-7M7 16h5"
  ],
  "Sertifikat & Kegiatan": [
    "M12 2l3 2 4 1 1 4 2 3-2 3-1 4-4 1-3 2-3-2-4-1-1-4-2-3 2-3 1-4 4-1Z",
    "m8 12 3 3 5-6"
  ],
  "Program & Ujian": [
    "M4 5h16v16H4Z",
    "M8 2v6m8-6v6M4 10h16m-12 4h2m4 0h2m-8 3h2m4 0h2"
  ],
  "Rekrutmen": [
    "M9 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8ZM2 21v-3a7 7 0 0 1 14 0v3Z",
    "m16 11 2 2 4-5"
  ],
  "PPL & Evaluasi": [
    "M3 3h18v13H3Z",
    "M12 16v5m-5 0h10M6 12l4-4 4 2 4-4"
  ],
  "Keuangan": [
    "M3 8l9-5 9 5Z",
    "M5 11v7m5-7v7m4-7v7m5-7v7M3 21h18"
  ],
  "Administrasi": [
    "M9 3h6l1 4 4 1v8l-4 1-1 4H9l-1-4-4-1V8l4-1Z",
    "M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8Z"
  ]
};

export function ArkaModuleIcon({ title, className }: { title: string; className?: string }) {
  const paths = moduleIconPaths[title];
  if (!paths) return null;
  return <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">{paths.map((d, i) => <path key={i} d={d} fill={i === 0 ? "currentColor" : "none"} fillOpacity={0.16} />)}</svg>;
}

const sectionStyles: Record<string, { description: string; color: string }> = {
  Utama: {
    description: "Dashboard & ringkasan",
    color: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  },
  Projects: {
    description: "Kelola proyek & tugas",
    color: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  },
  Kepegawaian: {
    description: "Data staf & absensi",
    color: "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  },
  Persuratan: {
    description: "Surat & disposisi",
    color: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  },
  "Sertifikat & Kegiatan": {
    description: "E-sertifikat & acara",
    color: "bg-purple-500/15 text-purple-700 dark:text-purple-300",
  },
  "Program & Ujian": {
    description: "Kelas, sesi & jadwal",
    color: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  },
  Rekrutmen: {
    description: "Seleksi & trainer",
    color: "bg-green-500/15 text-green-700 dark:text-green-300",
  },
  "PPL & Evaluasi": {
    description: "Pelatihan & evaluasi",
    color: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300",
  },
  Keuangan: {
    description: "Anggaran & klaim",
    color: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  Administrasi: {
    description: "Pengaturan sistem",
    color: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  },
};

interface MobileMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenSearch?: () => void;
  sections: NavigationSection[];
  activeHref: string | null;
  getUnreadCount: (href: string) => number;
  capabilities: Capability[];
  isSuperAdmin: boolean;
}

export function MobileMenu({
  open,
  onOpenChange,
  onOpenSearch,
  sections,
  activeHref,
  getUnreadCount,
  capabilities,
  isSuperAdmin,
}: MobileMenuProps) {
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const desktop = window.matchMedia("(min-width: 64rem)");
    const closeOnDesktop = () => {
      if (desktop.matches) onOpenChange(false);
    };

    closeOnDesktop();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [open, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay className="bg-transparent lg:hidden" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col bg-muted outline-none lg:hidden"
          onOpenAutoFocus={() => {
            returnFocus.current =
              document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus.current?.focus();
          }}
        >
          <MobileMenuContent
            sections={sections}
            activeHref={activeHref}
            getUnreadCount={getUnreadCount}
            onClose={() => onOpenChange(false)}
            onOpenSearch={
              onOpenSearch &&
              (() => {
                returnFocus.current = null;
                onOpenChange(false);
                onOpenSearch();
              })
            }
          />
          <MobileBottomNav
            capabilities={capabilities}
            isSuperAdmin={isSuperAdmin}
            menuOpen
            onMenuToggle={() => onOpenChange(false)}
            onNavigate={() => onOpenChange(false)}
          />
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}

function MobileMenuContent({
  sections,
  activeHref,
  getUnreadCount,
  onClose,
  onOpenSearch,
}: Pick<
  MobileMenuProps,
  "sections" | "activeHref" | "getUnreadCount" | "onOpenSearch"
> & {
  onClose: () => void;
}) {
  const [view, setView] = useState<{ title: string; open: boolean } | null>(
    null,
  );
  const selectedTitle = view?.open ? view.title : null;
  const selectedSection = sections.find(
    (section) => section.title === selectedTitle,
  );
  const backRef = useRef<HTMLButtonElement>(null);
  const cardToFocus = useRef<HTMLButtonElement>(null);
  const scroller = useRef<HTMLElement>(null);
  const gridScroll = useRef(0);

  useEffect(() => {
    if (!scroller.current) return;

    if (selectedSection) {
      scroller.current.scrollTop = 0;
      backRef.current?.focus();
    } else if (view) {
      scroller.current.scrollTop = gridScroll.current;
      cardToFocus.current?.focus({ preventScroll: true });
    }
  }, [selectedSection, view]);

  return (
    <>
      <div className="shrink-0 px-3 pt-[calc(1rem+env(safe-area-inset-top))] pb-3">
        <div className="flex min-h-11 items-center gap-2.5">
          {selectedSection ? (
            <button
              ref={backRef}
              type="button"
              aria-label="Kembali ke kategori menu"
              className="grid size-10 shrink-0 place-items-center rounded-full bg-background text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() =>
                setView({ title: selectedSection.title, open: false })
              }
            >
              <ArrowLeft className="size-5" />
            </button>
          ) : (
            <Image
              src="/icons/icon-192x192.png"
              alt=""
              width={42}
              height={42}
              className="rounded-full bg-[#132847]"
            />
          )}
          <DialogTitle className="min-w-0 flex-1 text-lg leading-tight font-bold">
            {selectedSection?.title ?? "Menu ARKA"}
          </DialogTitle>
          <DialogClose
            aria-label="Tutup navigasi"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-background text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <X className="size-5" />
          </DialogClose>
        </div>
        {!selectedSection && onOpenSearch && (
          <button
            type="button"
            onClick={onOpenSearch}
            className="mt-4 flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-border bg-card px-3 text-left text-sm text-muted-foreground shadow-xs hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Search className="size-4" aria-hidden="true" />
            Cari di ARKA…
          </button>
        )}
      </div>

      <nav
        ref={scroller}
        aria-label={selectedSection?.title ?? "Kategori menu"}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-2 pb-[calc(var(--mobile-nav-logo-rise)+12px)]"
      >
        {selectedSection ? (
          <ul className="space-y-2">
            {selectedSection.items.map((item) => {
              const active = activeHref === item.href;
              const count = getUnreadCount(item.href);
              return (
                <li key={item.href}>
                  {item.active ? (
                    <Link
                      href={item.href}
                      onNavigate={onClose}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-12 items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring",
                        active
                          ? "border-primary/35 text-primary"
                          : "hover:border-primary/35",
                      )}
                    >
                      <item.icon
                        className="size-5 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="flex-1">{item.label}</span>
                      {count > 0 && <Badge>{count > 99 ? "99+" : count}</Badge>}
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </Link>
                  ) : (
                    <span
                      aria-disabled="true"
                      className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-sm text-muted-foreground"
                    >
                      <item.icon
                        className="size-5 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="flex-1">{item.label}</span>
                      <LockKeyhole
                        className="size-4 shrink-0"
                        aria-label="Belum tersedia"
                      />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <ul className="grid grid-cols-2 gap-2.5">
            {sections.map((section) => {
              const style = sectionStyles[section.title];
              const count = section.items.reduce(
                (total, item) => total + getUnreadCount(item.href),
                0,
              );
              const active = section.items.some(
                (item) => item.href === activeHref,
              );
              const singleItem =
                section.items.length === 1 && section.items[0]?.active
                  ? section.items[0]
                  : null;
              const className = cn(
                "relative flex min-h-[4.75rem] w-full items-center gap-2 rounded-[0.9rem] border border-border bg-card px-2.5 py-2.5 text-left shadow-xs motion-safe:transition-[background-color,border-color,transform] motion-safe:active:scale-[0.98] hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-ring min-[380px]:gap-2.5 min-[380px]:px-3",
                active && "border-primary/35 bg-primary/[0.04]",
              );
              const card = (
                <>
                  <span
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-xl min-[380px]:size-9",
                      style?.color ?? "bg-primary/10 text-primary",
                    )}
                  >
                    {moduleIconPaths[section.title] ? <ArkaModuleIcon title={section.title} className="size-6" /> : <section.icon className="size-5" aria-hidden="true" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] leading-snug font-semibold wrap-break-word min-[380px]:text-sm">
                      {section.title}
                    </span>
                    {style && (
                      <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground min-[380px]:text-xs">
                        {style.description}
                      </span>
                    )}
                  </span>
                  {count > 0 && (
                    <Badge className="absolute top-1 right-1 min-w-5 justify-center tabular-nums">
                      {count > 99 ? "99+" : count}
                    </Badge>
                  )}
                </>
              );

              return (
                <li key={section.title} className="flex min-w-0">
                  {singleItem ? (
                    <Link
                      href={singleItem.href}
                      onNavigate={onClose}
                      aria-current={active ? "page" : undefined}
                      className={className}
                    >
                      {card}
                    </Link>
                  ) : (
                    <button
                      ref={
                        view?.title === section.title ? cardToFocus : undefined
                      }
                      type="button"
                      className={className}
                      onClick={() => {
                        gridScroll.current = scroller.current?.scrollTop ?? 0;
                        setView({ title: section.title, open: true });
                      }}
                    >
                      {card}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </nav>
    </>
  );
}
