"use client";

import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { getTodayIsoInJakarta } from "@/lib/utils";
import type { ProjectCentricData } from "@/server/actions/statistics";

/**
 * Memakai data agenda yang sudah dimuat. Sumber operasional terpadu (termasuk
 * acara multi-hari yang sedang berlangsung) adalah scope DV-04.
 */
export function TodayAgendaWidget({
  events,
  eventsToday,
}: {
  events: ProjectCentricData["upcomingEvents"];
  eventsToday: number;
}) {
  const today = getTodayIsoInJakarta(new Date());
  const todays = events.filter(
    (event) => event.startDate && getTodayIsoInJakarta(new Date(event.startDate)) === today,
  );

  if (todays.length === 0) {
    return (
      <Link
        href="/kalender"
        className="flex min-h-[44px] items-center gap-2 rounded-2xl border border-border/60 bg-card px-4 py-2 text-sm text-muted-foreground hover:bg-muted/40"
      >
        <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
        {eventsToday > 0
          ? `${eventsToday} agenda hari ini · buka kalender`
          : "Tidak ada agenda hari ini."}
      </Link>
    );
  }

  return (
    <section aria-label="Agenda Hari Ini" className="h-full rounded-[24px] border border-border/60 bg-card p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Agenda Hari Ini</h2>
        <Link href="/kalender" className="inline-flex min-h-[44px] items-center text-xs font-medium text-primary">
          Buka kalender
        </Link>
      </div>
      <ul className="space-y-1.5">
        {todays.map((event) => (
          <li key={event.id} className="break-words rounded-xl bg-muted/40 px-3 py-2 text-sm">
            {event.title}
          </li>
        ))}
      </ul>
    </section>
  );
}
