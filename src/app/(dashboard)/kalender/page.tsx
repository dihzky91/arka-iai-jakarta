import type { Metadata } from "next";
import { CalendarDashboard } from "@/components/calendar/CalendarDashboard";
import { getCalendarMonthFeed } from "@/server/actions/calendar";
import { getSession } from "@/server/actions/auth";

export const metadata: Metadata = {
  title: "Kalender | ARKA",
};

function getCurrentJakartaYearMonth(): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());

  const year = Number(parts.find((p) => p.type === "year")?.value ?? new Date().getFullYear());
  const month = Number(parts.find((p) => p.type === "month")?.value ?? new Date().getMonth() + 1);
  return { year, month };
}

export default async function CalendarPage() {
  const session = await getSession();
  const userId = session?.user?.id as string | undefined;

  const { year, month } = getCurrentJakartaYearMonth();
  const initialFeed = await getCalendarMonthFeed(year, month);

  return (
    <div className="space-y-4 sm:space-y-6">
      <div>
        <h1 className="text-2xl font-medium tracking-tight max-sm:text-xl max-sm:font-semibold">Kalender</h1>
        <p className="text-muted-foreground max-sm:mt-1 max-sm:text-sm">
          Jadwal ujian, kelas pelatihan, cuti, lembur, penugasan, project, dan agenda lainnya.
        </p>
      </div>

      <CalendarDashboard
        initialFeed={initialFeed}
        initialYear={year}
        initialMonth={month}
        userId={userId}
      />
    </div>
  );
}
