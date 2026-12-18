"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown, Clock, WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useClockInOutController } from "@/components/absensi/useClockInOutController";
import {
  AttendanceProgress,
  CatatanInput,
  ClockActionButton,
  ClockSuccessOverlay,
  GPS_PRIVACY_NOTE,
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
} from "@/components/absensi/ClockInOutParts";
import type { TodayClockStatus } from "@/server/actions/absensi-clock";

const AMBER_NOTICE =
  "rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300";

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** Indikator tampilan saja. Guard aksi offline tetap berada di controller. */
function useIsOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

function SummaryCell({ label, value, note }: { label: string; value: string; note?: ReactNode }) {
  return (
    <div className="min-w-0 px-1 text-center">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

export function DashboardAttendanceCard({
  initialStatus,
  onSuccess,
}: {
  initialStatus: TodayClockStatus | null;
  onSuccess?: () => void;
}) {
  const controller = useClockInOutController(initialStatus, onSuccess);
  const online = useIsOnline();
  const {
    status, now, gpsError, success, rec, managed, isManaged, hasClockedIn, hasClockedOut,
    outsideSchedule, penugasanOptions, penugasanSessions, activeTrip,
  } = controller;
  if (!status) return null;

  const { elapsed, target, progress, hasValidShiftTimes } = getClockTiming(controller);
  const state = hasClockedOut ? "done" : hasClockedIn ? "working" : "idle";
  const stateLabel = { idle: "Belum Clock In", working: "Sedang Bekerja", done: "Absensi Selesai" }[state];
  const modeLabel = MODE_OPTIONS.find((option) => option.value === rec?.modeKerja)?.label;
  const late = rec?.keterlambatanMenit ?? 0;
  const tripAvailable = canShowTripPanel(controller);
  // Sesi yang belum ditutup (termasuk sesi malam) tidak boleh tersembunyi di balik detail.
  const hasOpenPenugasan = penugasanSessions.some((session) => !session.jamPulang);

  const scheduleLine = [
    hasValidShiftTimes
      ? `Jam kerja ${status.shift.jamMasuk}–${status.shift.jamPulang} WIB${managed?.endDayOffset === 1 ? " (+1 hari)" : ""}`
      : managed?.holidayLabel
        ? `Libur: ${managed.holidayLabel}`
        : status.shift.label,
    isManaged && managed?.groupName,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Card
      data-state={state}
      className="relative gap-3 border-border/70 py-4 [&_a]:min-h-[44px] [&_button]:min-h-[44px] [&_input]:min-h-[44px] [&_summary]:min-h-[44px]"
    >
      <CardHeader className="gap-1 px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-primary-text" aria-hidden="true" />
            <CardTitle className="text-base">Absensi Harian</CardTitle>
            <Badge variant={state === "working" ? "default" : "secondary"} className={state === "working" ? "text-primary-text" : undefined}>{stateLabel}</Badge>
          </div>
          <p className="text-sm font-semibold tabular-nums">
            {now === null ? "—" : formatNowWib(new Date(now))}{" "}
            <span className="text-xs font-normal text-muted-foreground">WIB</span>
          </p>
        </div>
        <p className="break-words text-xs text-muted-foreground">{scheduleLine}</p>
      </CardHeader>

      <CardContent className="space-y-3 px-4 sm:px-6">
        {!online && (
          <p role="status" className={`${AMBER_NOTICE} flex items-center gap-2`}>
            <WifiOff className="size-4 shrink-0" aria-hidden="true" />
            Anda sedang offline. Absensi memerlukan koneksi internet.
          </p>
        )}

        <dl className="grid grid-cols-3 divide-x divide-border/60 rounded-xl border border-border/60 bg-muted/20 py-2">
          <SummaryCell
            label="Jam Masuk"
            value={formatJakartaTime(rec?.jamMasuk)}
            note={late > 0 && <span className="text-amber-700 dark:text-amber-300">Terlambat {late} mnt</span>}
          />
          <SummaryCell label="Jam Pulang" value={formatJakartaTime(rec?.jamPulang)} />
          <SummaryCell label="Durasi" value={elapsed === null ? "—" : formatDuration(elapsed)} />
        </dl>

        {(rec || (isManaged && managed?.workDate !== managed?.calendarDate)) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {isManaged && managed?.workDate !== managed?.calendarDate && (
              <Badge variant="secondary" className="font-normal tabular-nums">Work date {managed?.workDate}</Badge>
            )}
            {rec && <Badge variant="outline">{modeLabel}</Badge>}
            {outsideSchedule && rec?.jamMasuk && (
              <Badge variant="outline" className="border-violet-500/50 text-violet-700 dark:text-violet-300">
                Hadir di Luar Jadwal
              </Badge>
            )}
          </div>
        )}

        {managed?.conflictReason && (
          <p className={`${AMBER_NOTICE} flex items-start gap-2`}>
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            Terdeteksi konflik pencatatan ({managed.conflictReason}). Hubungi pengelola absensi.
          </p>
        )}

        {!hasClockedOut && (
          <div className="space-y-3">
            {managed?.blockReason && (
              <div className={`${AMBER_NOTICE} space-y-2`}>
                <p>{managed.blockReason}</p>
                {outsideSchedule && !hasClockedIn && penugasanOptions.length === 0 && (
                  <Button asChild size="sm" variant="outline" className="min-h-11">
                    <Link href="/lembur">Buka Penugasan</Link>
                  </Button>
                )}
              </div>
            )}
            {outsideSchedule && !hasClockedIn && penugasanOptions.length > 0 && <PenugasanPicker c={controller} />}
            {!hasClockedIn && <ModeSelector c={controller} />}
            <GpsStatus c={controller} compact />
            <CatatanInput c={controller} className="min-h-11" />
            {activeTrip && tripAvailable && <TripPanel c={controller} />}
            <ClockActionButton c={controller} />
          </div>
        )}

        {hasOpenPenugasan && <PenugasanSessions c={controller} />}
        {gpsError && hasClockedOut && penugasanSessions.length === 0 && (
          <p role="status" className="text-xs text-destructive">{gpsError}</p>
        )}

        <details className="group rounded-xl border border-border/60">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            Detail absensi
            <ChevronDown className="size-4 shrink-0 text-muted-foreground group-open:rotate-180 motion-safe:transition-transform" aria-hidden="true" />
          </summary>
          <div className="space-y-3 border-t border-border/60 p-3">
            {state === "working" && elapsed !== null && (
              <AttendanceProgress elapsed={elapsed} progress={progress} target={target} />
            )}
            {hasValidShiftTimes && (
              <p className="text-xs text-muted-foreground">
                Jadwal masuk {status.shift.jamMasuk} · pulang {status.shift.jamPulang} · {status.shift.label}
              </p>
            )}
            {(managed?.checkInSource || managed?.checkOutSource) && (
              <div className="flex flex-wrap gap-1.5">
                {managed.checkInSource && (
                  <Badge variant="outline">Masuk: {managed.checkInSource === "arka" ? "ARKA" : "Manual"}</Badge>
                )}
                {managed.checkOutSource && (
                  <Badge variant="outline">Pulang: {managed.checkOutSource === "arka" ? "ARKA" : "Manual"}</Badge>
                )}
              </div>
            )}
            {managed?.linkedPenugasan && (
              <p className="break-words text-xs text-muted-foreground">
                Penugasan{" "}
                <Link href="/lembur" className="inline-flex min-h-11 items-center font-medium text-primary-text underline underline-offset-4">
                  {managed.linkedPenugasan.kode}
                </Link>{" "}
                · {managed.linkedPenugasan.judulKegiatan} ({managed.linkedPenugasan.jamMulai}–{managed.linkedPenugasan.jamSelesai} WIB)
              </p>
            )}
            {!hasClockedOut && !activeTrip && tripAvailable && <TripPanel c={controller} />}
            {!hasOpenPenugasan && penugasanSessions.length > 0 && <PenugasanSessions c={controller} />}
            {hasClockedOut && <p className="text-xs text-muted-foreground">Durasi tercatat termasuk waktu istirahat.</p>}
            <p className="text-xs text-muted-foreground">{GPS_PRIVACY_NOTE}</p>
          </div>
        </details>
      </CardContent>
      {success && <ClockSuccessOverlay success={success} />}
    </Card>
  );
}
