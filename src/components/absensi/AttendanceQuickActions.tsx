"use client";

import Link from "next/link";
import { useState } from "react";
import { BarChart3, CalendarClock, CalendarMinus, ChevronDown, ChevronRight, ClipboardCheck, ClipboardList, Ellipsis, HeartPulse, History, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog";
import { MobileBottomSheet } from "@/components/ui/mobile-bottom-sheet";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { getAttendanceQuickActions, type AttendanceQuickAction, type AttendanceQuickActionAccess, type AttendanceQuickActionId } from "@/lib/attendance-quick-actions";
import { cn } from "@/lib/utils";

const icons: Record<AttendanceQuickActionId, LucideIcon> = {
  sakit: HeartPulse, izin: CalendarMinus, history: History, partial: CalendarClock, "partial-review": ClipboardCheck,
  "correction-new": CalendarClock, "correction-list": ClipboardList,
  report: BarChart3, manage: SlidersHorizontal, review: ClipboardCheck,
};

type GroupProps = {
  title: string;
  label: string;
  icon: LucideIcon;
  tone?: string;
  actions: AttendanceQuickAction[];
};

function MobileGroup({ title, label, icon: Icon, tone, actions }: GroupProps) {
  const [open, setOpen] = useState(false);
  if (!actions.length) return null;
  const description = title === "Ketidakhadiran" ? "Pelaporan tidak memotong saldo cuti." : title === "Koreksi Absensi" ? "Ajukan perubahan atau lihat status koreksi." : "Tindakan sesuai hak akses akun.";
  return (
    <MobileBottomSheet open={open} onOpenChange={setOpen} title={title} description={description} trigger={
      <Button type="button" variant="ghost" className="h-auto w-full min-w-0 flex-col gap-1.5 rounded-xl px-1 py-2 whitespace-normal text-center text-xs leading-tight" aria-label={title}>
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl", tone ?? "bg-muted text-muted-foreground")}><Icon className="size-5" aria-hidden /></span>
        <span>{label}</span>
      </Button>
    }>
        <div className="grid gap-1">
          {actions.map((action) => {
            const ItemIcon = icons[action.id];
            return (
              <DialogClose asChild key={action.id}>
                <Link href={action.href} className="flex min-h-14 items-center gap-3 rounded-xl px-2 py-2 text-sm font-medium hover:bg-muted focus-visible:outline-ring">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted"><ItemIcon className="size-5 text-muted-foreground" aria-hidden /></span>
                  <span className="min-w-0 flex-1">{action.label}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </DialogClose>
            );
          })}
        </div>
    </MobileBottomSheet>
  );
}

function DesktopGroup({ title, label, icon: Icon, tone, actions }: GroupProps) {
  if (!actions.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" type="button" className="h-10 rounded-xl" aria-label={title}>
          <Icon className={cn("size-4", tone)} aria-hidden />{label}<ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48">
        {actions.map((action) => {
          const ItemIcon = icons[action.id];
          return <DropdownMenuItem key={action.id} asChild className="cursor-pointer min-h-10"><Link href={action.href}><ItemIcon className="size-4" aria-hidden />{action.label}</Link></DropdownMenuItem>;
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AttendanceQuickActions(access: AttendanceQuickActionAccess) {
  const { absence, corrections, other } = getAttendanceQuickActions(access);
  const reports = other.filter((a) => a.id === "report");
  const manage = other.filter((a) => a.id !== "report");
  const groupCount = 1 + Number(corrections.length > 0) + Number(other.length > 0);
  return (
    <nav aria-label="Akses cepat absensi" className="rounded-2xl border border-border/60 bg-card p-2 shadow-xs md:p-3">
      <div className={cn("grid gap-1 md:hidden", groupCount === 3 ? "grid-cols-3" : groupCount === 2 ? "grid-cols-2" : "grid-cols-1")}>
        <MobileGroup title="Ketidakhadiran" label="Sakit / Izin" icon={HeartPulse} tone="bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300" actions={absence} />
        <MobileGroup title="Koreksi Absensi" label="Koreksi" icon={CalendarClock} tone="bg-primary/10 text-primary" actions={corrections} />
        <MobileGroup title="Menu Absensi" label="Lainnya" icon={Ellipsis} actions={other} />
      </div>
      <div className="hidden flex-wrap items-center gap-2 md:flex">
        <DesktopGroup title="Ketidakhadiran" label="Sakit / Izin" icon={HeartPulse} tone="text-orange-600 dark:text-orange-300" actions={absence} />
        <DesktopGroup title="Koreksi Absensi" label="Koreksi" icon={CalendarClock} actions={corrections} />
        <div className="flex-1" />
        {reports.map((action) => <Button key={action.id} asChild variant="outline" className="h-10 rounded-xl"><Link href={action.href}><BarChart3 className="size-4" aria-hidden />Laporan</Link></Button>)}
        <DesktopGroup title="Kelola Absensi" label="Kelola" icon={SlidersHorizontal} actions={manage} />
      </div>
    </nav>
  );
}
