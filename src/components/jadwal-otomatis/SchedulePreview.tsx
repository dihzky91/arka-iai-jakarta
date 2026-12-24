"use client";

import { useMemo, useState } from "react";
import { AlertCircle, Maximize2, Sparkles } from "lucide-react";
import { Card, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatTanggal } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  getDayNameId,
  type ScheduleSimulationResult,
} from "@/lib/jadwal-otomatis/scheduleSimulator";
type TimelineRow =
  | {
      kind: "meeting";
      date: string;
      dayName: string;
      meetingNumber: number;
      meetingKind: "materi" | "exam" | "mixed";
      label: string;
      detail: string;
    }
  | {
      kind: "skipped";
      date: string;
      dayName: string;
      reason: string;
    };

const filters = ["Semua", "Materi", "Ujian", "Libur"] as const;
type PreviewFilter = (typeof filters)[number];

const monthFormat = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

export function SchedulePreview({
  simulation,
}: {
  simulation: ScheduleSimulationResult;
}) {
  const rows = useMemo<TimelineRow[]>(() => {
    const rows: TimelineRow[] = [
      ...simulation.meetings.map((m) => ({
        kind: "meeting" as const,
        date: m.date,
        dayName: m.dayName,
        meetingNumber: m.meetingNumber,
        meetingKind: m.kind,
        label: m.label,
        detail: m.detail,
      })),
      ...simulation.skippedActiveDates.map((s) => ({
        kind: "skipped" as const,
        date: s.date,
        dayName: s.dayName,
        reason: s.reason,
      })),
    ];
    return rows.sort((a, b) => a.date.localeCompare(b.date));
  }, [simulation]);

  const [filter, setFilter] = useState<PreviewFilter>("Semua");
  const visible = useMemo(
    () =>
      rows.filter((row) => {
        if (filter === "Semua") return true;
        if (row.kind === "skipped") return filter === "Libur";
        if (filter === "Libur") return false;
        return (
          row.meetingKind === "mixed" ||
          row.meetingKind === (filter === "Materi" ? "materi" : "exam")
        );
      }),
    [filter, rows],
  );

  const controls = (
    <div
      role="group"
      aria-label="Filter jadwal"
      className="flex flex-wrap gap-1"
    >
      {filters.map((item) => (
        <Button
          key={item}
          type="button"
          size="sm"
          aria-pressed={filter === item}
          variant={filter === item ? "default" : "ghost"}
          className="h-7 px-2 text-xs"
          onClick={() => setFilter(item)}
        >
          {item}
        </Button>
      ))}
    </div>
  );

  const list = (
    <div
      key={filter}
      tabIndex={0}
      role="region"
      aria-label="Daftar jadwal"
      className="min-h-0 flex-1 overflow-y-auto border-t text-xs"
    >
      {!visible.length && (
        <p className="py-5 text-center text-muted-foreground">
          Tidak ada jadwal untuk filter ini.
        </p>
      )}
      {visible.map((row, i) => {
        const month = row.date.slice(0, 7);
        const holiday = row.kind === "skipped";
        const exam = !holiday && row.meetingKind !== "materi";
        return (
          <div key={row.date}>
            {visible[i - 1]?.date.slice(0, 7) !== month && (
              <h4 className="bg-muted px-2 py-2 font-semibold">
                {monthFormat.format(new Date(row.date))}
              </h4>
            )}
            <div
              className={`flex items-center gap-2 border-b border-border/60 px-2 py-2.5 ${
                holiday
                  ? "bg-amber-500/5 text-amber-800 dark:text-amber-300"
                  : exam
                    ? "bg-primary/5"
                    : ""
              }`}
            >
              <time dateTime={row.date} className="w-12 shrink-0 tabular-nums">
                {row.dayName.slice(0, 3)} {row.date.slice(-2)}
              </time>
              <div className="min-w-0 flex-1 break-words">
                {holiday ? (
                  row.reason
                ) : (
                  <>
                    <span className="text-muted-foreground">
                      #{row.meetingNumber} ·{" "}
                    </span>
                    {row.detail}
                  </>
                )}
              </div>
              <Badge
                variant={holiday ? "outline" : exam ? "default" : "secondary"}
                className="max-w-[38%] whitespace-normal text-[11px]"
              >
                {holiday ? "Libur" : row.label}
              </Badge>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <Card className="gap-3 rounded-2xl p-4 h-[36rem] lg:h-[max(28rem,calc(100dvh-6rem))]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" /> Simulasi Jadwal Otomatis
        </CardTitle>
        <Dialog>
          <DialogTrigger asChild>
            <Button type="button" size="sm" variant="outline">
              <Maximize2 /> Perbesar
            </Button>
          </DialogTrigger>
          <DialogContent className="flex h-[85dvh] flex-col sm:max-w-3xl">
            <DialogTitle>Simulasi Jadwal Otomatis</DialogTitle>
            <DialogDescription>
              {formatTanggal(simulation.effectiveStartDate)} –{" "}
              {formatTanggal(simulation.estimatedEndDate)}
              {" · "}
              {simulation.totalMeetings} pertemuan
            </DialogDescription>
            {controls}
            {list}
          </DialogContent>
        </Dialog>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        {(
          [
            ["Mulai efektif", simulation.effectiveStartDate],
            ["Estimasi selesai", simulation.estimatedEndDate],
          ] as const
        ).map(([label, date]) => (
          <div
            key={label}
            className="rounded-xl border p-3 last:border-primary/25 last:bg-primary/5 last:text-primary"
          >
            {label}
            <p className="my-1 text-sm font-semibold">{formatTanggal(date)}</p>
            {date && getDayNameId(date)}
          </div>
        ))}
      </div>
      <div className="space-y-1 text-xs text-muted-foreground">
        <p>
          <strong className="text-foreground">
            {simulation.totalMeetings} pertemuan
          </strong>
          {" · "}
          {simulation.materiMeetings} hari materi · {simulation.examMeetings}{" "}
          hari ujian · {simulation.totalSessions} baris sesi
        </p>
        {simulation.skippedActiveDates.length > 0 && (
          <p className="flex items-center gap-1 text-amber-700 dark:text-amber-400">
            <AlertCircle className="size-3.5" />{" "}
            {simulation.skippedActiveDates.length} hari libur dilewati
          </p>
        )}
      </div>
      {controls}
      {list}
    </Card>
  );
}
