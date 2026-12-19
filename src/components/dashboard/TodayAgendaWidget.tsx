"use client";

import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { getTodayIsoInJakarta } from "@/lib/utils";
import type { DashboardAgenda } from "@/server/lib/dashboard-agenda";

function formatShortDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
}

function describeTime(item: DashboardAgenda["today"][number], today: string) {
  if (item.endDate > item.startDate && item.startDate <= today) {
    return item.startDate < today ? `Berlangsung hingga ${formatShortDate(item.endDate)}` : `Hingga ${formatShortDate(item.endDate)}`;
  }
  if (item.allDay || !item.startTime) return "Sepanjang hari";
  return item.endTime ? `${item.startTime}–${item.endTime}` : item.startTime;
}

/** Agenda operasional terpadu hari ini (WIB), termasuk item multi-hari yang sedang berlangsung. */
export function TodayAgendaWidget({ agenda }: { agenda: DashboardAgenda }) {
  const today = getTodayIsoInJakarta(new Date());
  const items = agenda.today;
  const hidden = Math.max(0, agenda.todayCount - items.length);

  if (items.length === 0) {
    return (
      <Link
        href="/kalender"
        className="flex min-h-[44px] items-center gap-2 rounded-2xl border border-border/60 bg-card px-4 py-2 text-sm text-muted-foreground hover:bg-muted/40"
      >
        <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
        Tidak ada agenda hari ini.
      </Link>
    );
  }

  return (
    <section aria-label="Agenda Hari Ini" className="h-full rounded-[24px] border border-border/60 bg-card p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Agenda Hari Ini</h2>
        <Link href="/kalender" className="inline-flex min-h-[44px] items-center text-xs font-medium text-primary-text">
          Buka kalender
        </Link>
      </div>
      <ul className="space-y-1.5">
        {items.map((item) => (
          <li key={item.id} className="break-words rounded-xl bg-muted/40 px-3 py-2 text-sm">
            <span className="block">{item.title}</span>
            <span className="block text-xs text-muted-foreground">{describeTime(item, today)}</span>
          </li>
        ))}
      </ul>
      {!agenda.todayCountExact ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Lebih dari {agenda.todayCount} agenda hari ini; buka kalender untuk daftar lengkap.
        </p>
      ) : hidden > 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">+{hidden} agenda lain di kalender.</p>
      ) : null}
    </section>
  );
}
