"use client";

import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { TodayClockStatus } from "@/server/actions/absensi-clock";
import { useClockInOutController } from "./useClockInOutController";
import {
  AttendanceProgress,
  CatatanInput,
  ClockActionButton,
  ClockSuccessOverlay,
  GpsStatus,
  MODE_OPTIONS,
  ModeSelector,
  PenugasanPicker,
  PenugasanSessions,
  TripPanel,
  canShowTripPanel,
  formatDuration,
  formatJakartaTime,
  formatNowWib,
  getClockTiming,
} from "./ClockInOutParts";
import Link from "next/link";

export function ClockInOutCard({
  initialStatus,
  compact = false,
  onSuccess,
}: {
  initialStatus: TodayClockStatus | null;
  compact?: boolean;
  onSuccess?: () => void;
}) {
  const controller = useClockInOutController(initialStatus, onSuccess);
  const {
    status, now, success, rec, managed, isManaged, hasClockedIn, hasClockedOut,
    outsideSchedule, penugasanOptions, penugasanSessions,
  } = controller;
  if (!status) return null;
  const nowText = now === null ? "" : formatNowWib(new Date(now));
  const { elapsed, target, progress, hasValidShiftTimes } = getClockTiming(controller);
  const hour = Number(nowText.slice(0, 2));
  const greeting = hasClockedOut
    ? "Terima kasih atas kerja keras hari ini."
    : hasClockedIn
      ? "Semangat bekerja!"
      : nowText
        ? (hour < 11
            ? "Selamat pagi"
            : hour < 15
              ? "Selamat siang"
              : hour < 18
                ? "Selamat sore"
                : "Selamat malam") + ", siap memulai aktivitas?"
        : "";

  return (
    <Card className="relative border-border/70 gap-3 py-4 sm:gap-6 sm:py-6">
      <CardHeader className={compact ? "px-4 pb-0 sm:px-6 sm:pb-3" : "px-4 pb-0 sm:px-6 sm:pb-4"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" />
            <CardTitle className="text-base">Absensi Harian</CardTitle>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {isManaged && managed?.workDate !== managed?.calendarDate && (
              <Badge variant="secondary" className="font-normal tabular-nums">
                Work date {managed?.workDate}
              </Badge>
            )}
            <Badge variant="outline" className="font-normal">
              {isManaged && managed?.scheduleState !== "scheduled"
                ? status.shift.label
                : `Shift ${status.shift.label}`}
            </Badge>
          </div>
        </div>
        <div className="flex flex-col items-center gap-1 pt-2 text-center">
          <p className={`font-semibold tracking-tight tabular-nums ${compact ? "text-3xl" : "text-4xl sm:text-5xl"}`}>{nowText || "—"} <span className="text-xs font-normal text-muted-foreground">WIB</span></p>
          {greeting && <p className="text-sm text-muted-foreground">{greeting}</p>}
          <p className="text-xs text-muted-foreground">
            {hasValidShiftTimes
              ? `Jam kerja ${status.shift.jamMasuk}–${status.shift.jamPulang} WIB${managed?.endDayOffset === 1 ? " (+1 hari)" : ""}`
              : managed?.holidayLabel
                ? `Libur: ${managed.holidayLabel}`
                : status.shift.label}
            {isManaged && managed?.groupName ? ` · ${managed.groupName}` : ""}
          </p>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 px-4 sm:space-y-4 sm:px-6">
        <div className="rounded-xl border border-border/60 bg-muted/20 p-3 sm:p-4">
          <div className="relative grid grid-cols-2 gap-3 text-center">
            <div aria-hidden="true" className="absolute left-1/4 right-1/4 top-3 h-0.5 bg-border">
              <div className={hasClockedOut ? "h-full bg-emerald-600" : hasClockedIn ? "h-full w-1/2 bg-primary" : "hidden"} />
            </div>
            {[
              { label: "Jam Masuk", time: rec?.jamMasuk, done: hasClockedIn, active: !hasClockedIn, schedule: status.shift.jamMasuk },
              { label: "Jam Pulang", time: rec?.jamPulang, done: hasClockedOut, active: hasClockedIn && !hasClockedOut, schedule: status.shift.jamPulang },
            ].map((step) => (
              <div key={step.label} className="relative flex min-w-0 flex-col items-center gap-1">
                <span className={`grid size-6 place-items-center rounded-full border-2 ring-4 ring-background ${step.done ? "border-emerald-600 bg-emerald-600 text-white" : step.active ? "border-primary bg-background text-primary" : "border-border bg-background text-muted-foreground"}`}>
                  {step.done ? <CheckCircle2 className="size-4" /> : <span className="size-2 rounded-full bg-current" />}
                </span>
                <span className="text-xs text-muted-foreground">{step.label}</span>
                <span className="text-xl font-semibold tabular-nums">{formatJakartaTime(step.time)}</span>
                <span className="text-xs text-muted-foreground">Jadwal {step.schedule}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <Badge variant="secondary">{hasClockedOut ? "Absensi Selesai" : hasClockedIn ? "Sedang Bekerja" : "Belum Clock In"}</Badge>
            {rec && <Badge variant="outline" className="uppercase">{rec.modeKerja.replace("_", " ")}</Badge>}
            {managed?.checkInSource && (
              <Badge variant="outline" className="text-[10px]">
                Masuk: {managed.checkInSource === "arka" ? "ARKA" : "Manual"}
              </Badge>
            )}
            {managed?.checkOutSource && (
              <Badge variant="outline" className="text-[10px]">
                Pulang: {managed.checkOutSource === "arka" ? "ARKA" : "Manual"}
              </Badge>
            )}
            {rec && rec.keterlambatanMenit > 0 && <span className="text-xs text-amber-600">Terlambat {rec.keterlambatanMenit} mnt</span>}
            {outsideSchedule && rec?.jamMasuk && (
              <Badge variant="outline" className="border-violet-500/50 text-violet-700 dark:text-violet-300">
                Hadir di Luar Jadwal
              </Badge>
            )}
          </div>
          {managed?.linkedPenugasan && (
            <p className="mt-2 text-center text-xs text-muted-foreground">
              Penugasan{" "}
              <Link href="/lembur" className="font-medium text-primary underline-offset-4 hover:underline">
                {managed.linkedPenugasan.kode}
              </Link>{" "}
              · {managed.linkedPenugasan.judulKegiatan} ({managed.linkedPenugasan.jamMulai}–{managed.linkedPenugasan.jamSelesai} WIB)
            </p>
          )}
          {managed?.conflictReason && (
            <p className="mt-2 flex items-center justify-center gap-1 text-xs text-amber-600">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Terdeteksi konflik pencatatan ({managed.conflictReason}). Hubungi pengelola absensi.
            </p>
          )}
        </div>

        {hasClockedIn && !hasClockedOut && elapsed !== null && (
          <AttendanceProgress elapsed={elapsed} progress={progress} target={target} />
        )}

        {/* Form aksi jika belum selesai */}
        {!hasClockedOut && (
          <div className="space-y-3">
            {managed?.blockReason && (
              <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                <p>{managed.blockReason}</p>
                {outsideSchedule && !hasClockedIn && penugasanOptions.length === 0 && (
                  <Button asChild size="sm" variant="outline" className="min-h-11 sm:min-h-8">
                    <Link href="/lembur">Buka Penugasan</Link>
                  </Button>
                )}
              </div>
            )}
            {outsideSchedule && !hasClockedIn && penugasanOptions.length > 0 && (
              <PenugasanPicker c={controller} />
            )}
            {!hasClockedIn && <ModeSelector c={controller} />}

            {/* Status GPS */}
            <GpsStatus c={controller} />

            {/* Input catatan + tombol aksi */}
            <div className="flex flex-col gap-2">
              <CatatanInput c={controller} />
              {canShowTripPanel(controller) && <TripPanel c={controller} />}
              <ClockActionButton c={controller} />
            </div>
          </div>
        )}
        {hasClockedOut && (
          <div className="space-y-3 rounded-xl border bg-muted/20 p-3">
            <div className="flex items-center justify-center gap-2 font-medium"><CheckCircle2 className="size-5 text-emerald-600" /> Ringkasan Kehadiran</div>
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-lg bg-background p-2"><p className="text-xs text-muted-foreground">Durasi kehadiran</p><p className="font-semibold tabular-nums">{elapsed === null ? "—" : formatDuration(elapsed)}</p></div>
              <div className="rounded-lg bg-background p-2"><p className="text-xs text-muted-foreground">Mode kerja</p><p className="font-semibold">{MODE_OPTIONS.find((opt) => opt.value === rec?.modeKerja)?.label ?? "—"}</p></div>
            </div>
            <p className="text-center text-xs text-muted-foreground">Durasi tercatat termasuk waktu istirahat.</p>
          </div>
        )}
        {penugasanSessions.length > 0 && <PenugasanSessions c={controller} />}
      </CardContent>
      {success && <ClockSuccessOverlay success={success} />}
    </Card>
  );
}
