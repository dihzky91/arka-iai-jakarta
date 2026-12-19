"use client";

// Presentasi bersama ClockInOutCard dan DashboardAttendanceCard.
// State dan handler tetap berasal dari useClockInOutController.
import {
  Briefcase,
  Building2,
  Home,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
} from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { useClockInOutController, ModeKerja } from "./useClockInOutController";

export type ClockController = ReturnType<typeof useClockInOutController>;

export const GPS_PRIVACY_NOTE =
  "GPS dan akurasi dicatat saat tindakan absensi atau dinas. Tidak ada pelacakan latar belakang.";

const JENIS_PENUGASAN_LABEL: Record<string, string> = {
  pengawas_ujian: "Pengawas Ujian",
  admin_jaga: "Admin Jaga",
  lainnya: "Lainnya",
};

export const MODE_OPTIONS: Array<{
  value: ModeKerja;
  label: string;
  icon: typeof Building2;
}> = [
  { value: "wfo", label: "WFO Kantor", icon: Building2 },
  { value: "wfh", label: "WFH", icon: Home },
  { value: "dinas_luar", label: "Dinas Luar", icon: Briefcase },
];

export function formatJakartaTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(minutes / 60)}j ${minutes % 60}m`;
}

export function formatNowWib(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date).replace(/\./g, ":");
}

/** Durasi kehadiran dan progres terhadap rentang shift (hanya presentasi). */
export function getClockTiming({ status, rec, managed, now }: ClockController) {
  const start = rec?.jamMasuk ? Date.parse(rec.jamMasuk) : NaN;
  const end = rec?.jamPulang ? Date.parse(rec.jamPulang) : now;
  const elapsed =
    end !== null && Number.isFinite(start) && Number.isFinite(end) && end >= start
      ? end - start
      : null;
  const hasValidShiftTimes =
    status !== null &&
    /^\d{2}:\d{2}/.test(status.shift.jamMasuk) &&
    /^\d{2}:\d{2}/.test(status.shift.jamPulang);
  const shiftStart = hasValidShiftTimes
    ? Date.parse(status.tanggal + "T" + status.shift.jamMasuk.slice(0, 5) + ":00+07:00")
    : NaN;
  const shiftEndRaw = hasValidShiftTimes
    ? Date.parse(status.tanggal + "T" + status.shift.jamPulang.slice(0, 5) + ":00+07:00")
    : NaN;
  const shiftEnd =
    Number.isFinite(shiftEndRaw) && managed?.endDayOffset === 1
      ? shiftEndRaw + 24 * 60 * 60 * 1000
      : shiftEndRaw;
  const target =
    Number.isFinite(shiftStart) && Number.isFinite(shiftEnd)
      ? shiftEnd - shiftStart
      : 0;
  const progress =
    elapsed !== null && target > 0
      ? Math.min(100, Math.floor((elapsed / target) * 100))
      : null;
  return { elapsed, target, progress, hasValidShiftTimes };
}

export function AttendanceProgress({ elapsed, progress, target }: { elapsed: number; progress: number | null; target: number }) {
  return (
      <div className="space-y-2 rounded-xl border p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Durasi kehadiran</span>
          <span className="font-semibold tabular-nums">{formatDuration(elapsed)}</span>
        </div>
        {progress !== null && <>
          <div role="progressbar" aria-label="Durasi kehadiran dibanding rentang shift" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary motion-safe:transition-all" style={{ width: progress + "%" }} />
          </div>
          <div className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground"><span>{progress}% rentang shift</span><span>Rentang jadwal {formatDuration(target)}</span></div>
        </>}
        <p className="text-xs text-muted-foreground">Estimasi kehadiran, termasuk waktu istirahat.</p>
      </div>
  );
}

export function PenugasanPicker({ c }: { c: ClockController }) {
  const { penugasanId, setPenugasanId, submitting, success, penugasanOptions } = c;
  return (
      <div className="space-y-1.5">
        <label htmlFor="clock-penugasan" className="text-xs font-medium">
          Penugasan di luar jadwal
        </label>
        <Select
          value={penugasanId}
          onValueChange={setPenugasanId}
          disabled={submitting || success !== null}
        >
          <SelectTrigger id="clock-penugasan" className="w-full min-h-11">
            <SelectValue placeholder="Pilih penugasan" />
          </SelectTrigger>
          <SelectContent>
            {penugasanOptions.map((opt) => (
              <SelectItem key={opt.id} value={opt.id}>
                {opt.jamMulai}–{opt.jamSelesai} · {opt.judulKegiatan} ({JENIS_PENUGASAN_LABEL[opt.jenis] ?? opt.jenis})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          Absensi dicatat sebagai Hadir di Luar Jadwal dan terhubung ke penugasan yang dipilih.
        </p>
      </div>
  );
}

export function ModeSelector({ c }: { c: ClockController }) {
  const { modeKerja, setModeKerja, submitting, success, allowedModes } = c;
  const visibleModeOptions = MODE_OPTIONS.filter((opt) => allowedModes.includes(opt.value));
  return (
      <div
        className={`grid gap-2 ${
          visibleModeOptions.length === 1
            ? "grid-cols-1"
            : visibleModeOptions.length === 2
              ? "grid-cols-2"
              : "grid-cols-3"
        }`}
      >
        {visibleModeOptions.map((opt) => {
          const Icon = opt.icon;
          const active = modeKerja === opt.value;
          return (
            <Button
              key={opt.value}
              type="button"
              size="sm"
              variant={active ? "default" : "outline"}
              onClick={() => setModeKerja(opt.value)}
              disabled={submitting || success !== null}
              aria-pressed={active}
              className="h-auto min-h-14 min-w-0 flex-col gap-1 rounded-xl px-1 py-2 text-xs"
            >
              <Icon className="size-5 shrink-0" />
              <span className="sm:hidden">{opt.value === "wfo" ? "WFO" : opt.value === "dinas_luar" ? "Dinas" : opt.label}</span>
              <span className="hidden sm:inline">{opt.label}</span>
            </Button>
          );
        })}
      </div>
  );
}

export function GpsStatus({ c, compact = false }: { c: ClockController; compact?: boolean }) {
  const { modeKerja, gpsError, locating, submitting, success, rec, requireWfoGps,
    hasClockedIn, matched, location, activeTrip, requestLocation } = c;
  const effectiveMode = hasClockedIn ? rec?.modeKerja : modeKerja;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-xs">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <MapPin className={`size-5 shrink-0 ${gpsError ? "text-destructive" : matched ? "text-emerald-600" : location ? "text-amber-600" : "text-muted-foreground"}`} />
        <div className="min-w-0 space-y-1">
          <p className="font-medium">{locating ? "Mencari lokasi..." : gpsError ? "Lokasi belum terverifikasi" : matched ? "Dalam jangkauan lokasi" : location ? "Di luar jangkauan lokasi" : "Verifikasi lokasi"}</p>
          <p className="break-words text-muted-foreground">{gpsError ?? (location ? `${location.distance} m dari ${location.namaLokasi} · Radius ${location.radiusMeter} m` : "Lokasi belum diperiksa")}</p>
          <p className="text-muted-foreground">{!compact && GPS_PRIVACY_NOTE}
          {effectiveMode === "wfo" && requireWfoGps && !activeTrip && " Radius kantor berlaku untuk WFO."}
          {gpsError && <a className={compact ? "ml-1 inline-flex min-h-11 items-center underline" : "ml-1 underline"} href="/absensi/koreksi/baru">Ajukan koreksi</a>}</p>
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={compact ? "min-h-11 px-2 text-xs" : "min-h-11 px-2 text-xs sm:min-h-7"}
        onClick={() => void requestLocation()}
        disabled={locating || submitting || success !== null}
      >
        <RefreshCw
          className={`mr-1 h-3 w-3 ${locating ? "animate-spin" : ""}`}
        />
        {locating ? "Mencari..." : "Cek GPS"}
      </Button>
    </div>
  );
}

export function CatatanInput({ c, className = "flex-1" }: { c: ClockController; className?: string }) {
  const { catatan, setCatatan, catatanError, submitting, success, hasClockedIn, modeKerja, rec, activeTrip } = c;
  const errorId = useId();
  const showError = !hasClockedIn && Boolean(catatanError);
  return (
    <div className="min-w-0 space-y-1">
    <Input
      aria-label="Catatan absensi"
      aria-invalid={showError || undefined}
      aria-describedby={showError ? errorId : undefined}
      disabled={submitting || success !== null}
      value={catatan}
      onChange={(e) => setCatatan(e.target.value)}
      placeholder={
        !hasClockedIn && (modeKerja === "wfh" || modeKerja === "dinas_luar")
          ? `Catatan wajib (${modeKerja === "wfh" ? "aktivitas WFH" : "lokasi dinas luar"})...`
          : hasClockedIn && rec?.modeKerja==="wfo" && !activeTrip ? "Tujuan dinas atau catatan pulang" : "Catatan (opsional)..."
      }
      className={className}
    />
    {showError && <p id={errorId} role="alert" className="text-xs text-destructive">{catatanError}</p>}
    </div>
  );
}

export function canShowTripPanel({ hasClockedIn, rec, activeTrip, allowedModes }: ClockController) {
  return Boolean(hasClockedIn && rec?.modeKerja === "wfo" && (activeTrip || allowedModes.includes("dinas_luar")));
}

export function TripPanel({ c }: { c: ClockController }) {
  const { activeTrip, clockBusy, handleTrip } = c;
  return (
    <div className="space-y-2 rounded-xl border bg-background p-3">
      <p className="text-sm font-medium">{activeTrip ? "Dinas Luar aktif" : "Tugas di luar kantor"}</p>
      <p className="text-xs text-muted-foreground">{activeTrip
        ? "Pilih Selesai Dinas jika kembali ke kantor, atau Clock Out langsung dari lokasi tugas."
        : "Isi tujuan di kolom catatan sebelum memulai dinas."}</p>
      <div className="flex flex-wrap gap-2">
        {!activeTrip && <Button type="button" variant="outline" className="min-h-11 flex-1" disabled={clockBusy} onClick={()=>void handleTrip("depart")}>Mulai Dinas Luar</Button>}
        {activeTrip?.action==="depart" && <Button type="button" variant="outline" className="min-h-11 flex-1" disabled={clockBusy} onClick={()=>void handleTrip("arrive")}>Tiba di Tujuan</Button>}
        {activeTrip && <Button type="button" variant="outline" className="min-h-11 flex-1" disabled={clockBusy} onClick={()=>void handleTrip("finish")}>Selesai Dinas</Button>}
      </div>
    </div>
  );
}

export function ClockActionButton({ c }: { c: ClockController }) {
  const { hasClockedIn, submitting, locating, success, canClockInAction, canClockOutAction,
    activeTrip, handleClockIn, handleClockOut } = c;
  return !hasClockedIn ? (
    <Button
      type="button"
      onClick={handleClockIn}
      disabled={submitting || locating || success !== null || !canClockInAction}
      className="h-14 w-full rounded-xl motion-safe:transition-transform motion-safe:active:scale-[0.98] bg-emerald-700 text-base font-semibold text-white hover:bg-emerald-800"
    >
      {submitting ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <LogIn className="mr-2 h-4 w-4" />
      )}
      Clock In
    </Button>
    ) : (
    <Button
      type="button"
      onClick={handleClockOut}
      disabled={submitting || locating || success !== null || !canClockOutAction}
      className="h-14 w-full rounded-xl motion-safe:transition-transform motion-safe:active:scale-[0.98] bg-blue-600 text-base font-semibold text-white hover:bg-blue-700"
    >
      {submitting ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <LogOut className="mr-2 h-4 w-4" />
      )}
      {activeTrip ? "Clock Out dari Dinas" : "Clock Out"}
    </Button>
  );
}

export function PenugasanSessions({ c }: { c: ClockController }) {
  const { modeKerja, setModeKerja, catatanPenugasan, setCatatanPenugasan, gpsError, clockBusy,
    hasClockedOut, penugasanSessions, canStartPenugasan, allowedModes, refreshStatus,
    handlePenugasanClock } = c;
  const visibleModeOptions = MODE_OPTIONS.filter((opt) => allowedModes.includes(opt.value));
  return (
    <section aria-label="Sesi Penugasan" className="space-y-3 rounded-xl border p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Sesi Penugasan</h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11"
          disabled={clockBusy}
          onClick={() => void refreshStatus()}
        >
          <RefreshCw className="size-4" />
          Perbarui status
        </Button>
      </div>
      {canStartPenugasan && (
        <Select value={modeKerja} onValueChange={(value: ModeKerja) => setModeKerja(value)} disabled={clockBusy}>
          <SelectTrigger aria-label="Mode kerja Penugasan" className="min-h-11 w-full">
            <SelectValue placeholder="Mode kerja Penugasan" />
          </SelectTrigger>
          <SelectContent>
            {visibleModeOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {(canStartPenugasan || penugasanSessions.some((session) => session.canClockOut)) && (
        <Input
          aria-label="Catatan Penugasan"
          placeholder={canStartPenugasan && modeKerja !== "wfo"
            ? `Catatan wajib (${modeKerja === "wfh" ? "aktivitas WFH" : "lokasi dinas luar"})...`
            : "Catatan Penugasan (opsional)"}
          value={catatanPenugasan}
          onChange={(event) => setCatatanPenugasan(event.target.value)}
          maxLength={300}
          disabled={clockBusy}
        />
      )}
      {gpsError && hasClockedOut && <p role="status" className="text-xs text-destructive">{gpsError}</p>}
      {penugasanSessions.map((session) => {
        const { penugasan } = session;
        const actionLabel = session.canClockOut ? "Clock Out Penugasan" : "Clock In Penugasan";
        return (
          <div key={penugasan.id} className="space-y-2 rounded-lg bg-muted/20 p-3">
            <div>
              <p className="break-words text-sm font-medium">{penugasan.judulKegiatan}</p>
              <p className="text-xs text-muted-foreground">
                {penugasan.tanggal} · {penugasan.jamMulai}–{penugasan.jamSelesai} WIB
              </p>
            </div>
            {session.jamMasuk && (
              <p className="text-xs tabular-nums">
                Masuk {formatJakartaTime(session.jamMasuk)} WIB
                {session.jamPulang && ` · Pulang ${formatJakartaTime(session.jamPulang)} WIB`}
              </p>
            )}
            {session.canClockIn || session.canClockOut ? (
              <Button
                type="button"
                variant={session.canClockOut ? "default" : "outline"}
                className="min-h-11 w-full"
                disabled={clockBusy}
                onClick={() => void handlePenugasanClock(session)}
                aria-label={`${actionLabel} ${penugasan.judulKegiatan}`}
              >
                {actionLabel}
              </Button>
            ) : !session.jamPulang && session.blockReason && (
              <p className="text-xs text-muted-foreground">{session.blockReason}</p>
            )}
          </div>
        );
      })}
    </section>
  );
}

export function ClockSuccessOverlay({ success }: { success: "in" | "out" }) {
  return (
    <div role="status" aria-live="polite" className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-xl bg-card/95 p-4 text-center shadow-sm">
      <style>{`@keyframes arka-attendance-pop{0%{opacity:0;transform:scale(.5)}65%{transform:scale(1.08)}100%{opacity:1;transform:scale(1)}} @keyframes arka-attendance-ripple{from{opacity:.35;transform:scale(.8)}to{opacity:0;transform:scale(1.65)}} @keyframes arka-attendance-draw{from{stroke-dashoffset:40}to{stroke-dashoffset:0}} @keyframes arka-attendance-fade{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}} @media(prefers-reduced-motion:no-preference){.arka-attendance-pop{animation:arka-attendance-pop .45s ease-out both}.arka-attendance-ripple{animation:arka-attendance-ripple .9s ease-out both}.arka-attendance-tick{stroke-dasharray:40;animation:arka-attendance-draw .4s .2s ease-out both}.arka-attendance-copy{animation:arka-attendance-fade .4s .25s both}}`}</style>
      <div className={`relative grid size-20 place-items-center rounded-full text-white ${success === "in" ? "bg-emerald-600" : "bg-blue-600"} arka-attendance-pop`} aria-hidden="true">
        <span className={`absolute inset-0 rounded-full border-2 opacity-0 ${success === "in" ? "border-emerald-600" : "border-blue-600"} arka-attendance-ripple`} />
        <svg viewBox="0 0 40 40" className="size-11"><path className="arka-attendance-tick" d="M9 20l8 8 15-17" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </div>
      <div className="arka-attendance-copy space-y-1">
        <p className="text-xl font-semibold">{success === "in" ? "Clock In Berhasil!" : "Clock Out Berhasil!"}</p>
        <p className="text-sm text-muted-foreground">{success === "in" ? "Selamat bekerja!" : "Terima kasih atas kerja keras hari ini."}</p>
      </div>
    </div>
  );
}
