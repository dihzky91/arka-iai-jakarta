import { CalendarDays, ClipboardList, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { Session } from "./jadwal-detail/types";
import type { UjianRingkasRow } from "@/server/actions/jadwal-otomatis/integrasi";
import { APP_TIME_ZONE, parseIsoDateInJakarta } from "@/lib/utils";

interface KelasTimelineTabProps {
  sessions: Session[];
  examRows: UjianRingkasRow[];
}

type TimelineItem = {
  id: string;
  kind: "sesi" | "ujian" | "sesi-ujian";
  date: string;
  jamMulai: string;
  jamSelesai: string;
  title: string;
  subtitle: string | null;
  pengawasCount?: number;
};

function formatDate(dateStr: string) {
  return parseIsoDateInJakarta(dateStr).toLocaleDateString("id-ID", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: APP_TIME_ZONE,
  });
}

export function KelasTimelineTab({
  sessions,
  examRows,
}: KelasTimelineTabProps) {
  const items: TimelineItem[] = [];

  if (examRows.length > 0) {
    for (const exam of examRows) {
      items.push({
        id: `ujian-${exam.id}`,
        kind: "ujian",
        date: exam.tanggalUjian,
        jamMulai: exam.jamMulai,
        jamSelesai: exam.jamSelesai,
        title: exam.mataPelajaran.join(" & "),
        subtitle: "Jadwal ujian",
        pengawasCount: exam.jumlahPengawas,
      });
    }
  }

  for (const session of sessions) {
    if (examRows.length > 0 && session.isExamDay) continue;
    items.push({
      id: `sesi-${session.id}`,
      kind: session.isExamDay ? "sesi-ujian" : "sesi",
      date: session.scheduledDate,
      jamMulai: session.timeSlotStart,
      jamSelesai: session.timeSlotEnd,
      title:
        session.isExamDay
          ? (session.examSubjects ?? []).join(" & ") || "Sesi ujian"
          : session.materiName ?? "Sesi pelatihan",
      subtitle: session.isExamDay ? "Sesi ujian (belum ada jadwal ujian)" : null,
    });
  }

  items.sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    return a.jamMulai.localeCompare(b.jamMulai);
  });

  if (items.length === 0) {
    return (
      <Card className="rounded-[20px]">
        <CardContent className="pt-6 text-sm text-muted-foreground">
          Belum ada sesi atau jadwal ujian untuk kelas ini.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="rounded-[24px]">
      <CardContent className="pt-6">
        <div className="relative space-y-0">
          <div className="absolute bottom-2 left-[15px] top-2 w-px bg-border" />
          {items.map((item) => (
            <div key={item.id} className="relative flex gap-3 pb-5">
              <div className="relative z-10 mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-card">
                {item.kind === "sesi" ? (
                  <CalendarDays className="h-4 w-4 text-primary" />
                ) : item.kind === "ujian" ? (
                  <ClipboardList className="h-4 w-4 text-emerald-600" />
                ) : (
                  <ClipboardList className="h-4 w-4 text-amber-600" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium">{formatDate(item.date)}</p>
                  <Badge variant="outline" className="text-[10px]">
                    {item.jamMulai}–{item.jamSelesai}
                  </Badge>
                  {item.kind === "sesi-ujian" && (
                    <Badge variant="outline" className="text-[10px]">
                      Sesi ujian
                    </Badge>
                  )}
                </div>
                <p className="mt-0.5 text-sm">{item.title}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {item.subtitle && <span>{item.subtitle}</span>}
                  {typeof item.pengawasCount === "number" && (
                    <span className="flex items-center gap-1">
                      <Users className="h-3 w-3" />
                      {item.pengawasCount} pengawas
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
