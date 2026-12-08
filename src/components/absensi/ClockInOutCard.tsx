"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Home,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  clockIn,
  clockOut,
  getTodayClockStatus,
  type TodayClockStatus,
} from "@/server/actions/absensi-clock";
import { haversineDistanceMeters } from "@/lib/absensi-utils";

type ModeKerja = "wfo" | "wfh" | "dinas_luar";

const MODE_OPTIONS: Array<{
  value: ModeKerja;
  label: string;
  icon: typeof Building2;
}> = [
  { value: "wfo", label: "WFO Kantor", icon: Building2 },
  { value: "wfh", label: "WFH", icon: Home },
  { value: "dinas_luar", label: "Dinas Luar", icon: Briefcase },
];

function formatJakartaTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

function formatNowWib(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date).replace(/\./g, ":");
}

export function ClockInOutCard({
  initialStatus,
  compact = false,
  onSuccess,
}: {
  initialStatus: TodayClockStatus | null;
  compact?: boolean;
  onSuccess?: () => void;
}) {
  const [status, setStatus] = useState<TodayClockStatus | null>(initialStatus);
  const [nowText, setNowText] = useState<string>("");
  const [modeKerja, setModeKerja] = useState<ModeKerja>("wfo");
  const [catatan, setCatatan] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [success, setSuccess] = useState<"in" | "out" | null>(null);
  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(null), 2000);
    return () => window.clearTimeout(timer);
  }, [success]);

  function showSuccess(kind: "in" | "out") {
    setSuccess(kind);
    try {
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches && typeof navigator.vibrate === "function") navigator.vibrate(35);
    } catch { /* Optional device feedback. */ }
  }

  // Jam live WIB (client-side only, 0 DB query)
  useEffect(() => {
    setNowText(formatNowWib(new Date()));
    const timer = setInterval(() => {
      setNowText(formatNowWib(new Date()));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await getTodayClockStatus();
      if (next) setStatus(next);
    } catch {
      // ignore transient error
    }
  }, []);

  const requestLocation = useCallback((): Promise<{
    lat: number;
    lng: number;
  } | null> => {
    return new Promise((resolve) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        setGpsError("Browser tidak mendukung GPS.");
        resolve(null);
        return;
      }
      setLocating(true);
      setGpsError(null);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const next = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          };
          setCoords(next);
          setLocating(false);
          resolve(next);
        },
        (err) => {
          setLocating(false);
          if (err.code === err.PERMISSION_DENIED) {
            setGpsError("Izin lokasi ditolak. Aktifkan izin lokasi di browser HP Anda.");
          } else {
            setGpsError("Gagal mendapatkan lokasi GPS. Coba lagi.");
          }
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
      );
    });
  }, []);

  if (!status) return null;

  const rec = status.record;
  const hasClockedIn = Boolean(rec?.jamMasuk);
  const hasClockedOut = Boolean(rec?.jamPulang);

  const distanceMeters = coords
    ? haversineDistanceMeters(
        coords.lat,
        coords.lng,
        status.config.officeLat,
        status.config.officeLng,
      )
    : null;
  const withinRadius =
    distanceMeters !== null && distanceMeters <= status.config.radiusMeter;

  const handleClockIn = async () => {
    setSubmitting(true);
    try {
      let currentCoords = coords;
      if (!currentCoords && (modeKerja === "wfo" || status.config.wajibGpsWfo)) {
        currentCoords = await requestLocation();
      }

      const res = await clockIn({
        modeKerja,
        latitude: currentCoords?.lat ?? null,
        longitude: currentCoords?.lng ?? null,
        catatan: catatan.trim() || undefined,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      showSuccess("in");
      toast.success(
        res.data.keterlambatanMenit > 0
          ? `Clock In berhasil (terlambat ${res.data.keterlambatanMenit} menit).`
          : "Clock In berhasil! Selamat bekerja.",
      );
      setCatatan("");
      await refreshStatus();
      onSuccess?.();
    } catch {
      toast.error("Gagal melakukan Clock In.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleClockOut = async () => {
    setSubmitting(true);
    try {
      let currentCoords = coords;
      if (!currentCoords && rec?.modeKerja === "wfo" && status.config.wajibGpsWfo) {
        currentCoords = await requestLocation();
      }

      const res = await clockOut({
        latitude: currentCoords?.lat ?? null,
        longitude: currentCoords?.lng ?? null,
        catatan: catatan.trim() || undefined,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      showSuccess("out");
      toast.success("Clock Out berhasil! Terima kasih atas kerja keras hari ini.");
      setCatatan("");
      await refreshStatus();
      onSuccess?.();
    } catch {
      toast.error("Gagal melakukan Clock Out.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="relative border-border/70 gap-3 py-4 sm:gap-6 sm:py-6">
      <CardHeader className={compact ? "px-4 pb-0 sm:px-6 sm:pb-3" : "px-4 pb-0 sm:px-6 sm:pb-4"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" />
            <CardTitle className="text-base">Absensi Harian</CardTitle>
          </div>
          <Badge variant="outline" className="font-normal">Shift {status.shift.label}</Badge>
        </div>
        <div className="flex flex-col items-center gap-1 pt-2 text-center">
          <p className={`font-semibold tracking-tight tabular-nums ${compact ? "text-3xl" : "text-4xl sm:text-5xl"}`}>{nowText || "—"} <span className="text-xs font-normal text-muted-foreground">WIB</span></p>
          <p className="text-xs text-muted-foreground">Jam kerja {status.shift.jamMasuk}–{status.shift.jamPulang}</p>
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
            {rec && rec.keterlambatanMenit > 0 && <span className="text-xs text-amber-600">Terlambat {rec.keterlambatanMenit} mnt</span>}
            {rec?.jarakPulangMeter != null && <span className="text-xs text-muted-foreground">{rec.jarakPulangMeter} m dari kantor saat pulang</span>}
          </div>
        </div>

        {/* Form aksi jika belum selesai */}
        {!hasClockedOut && (
          <div className="space-y-3">
            {!hasClockedIn && (
              <div className="grid grid-cols-3 gap-2">
                {MODE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = modeKerja === opt.value;
                  return (
                    <Button
                      key={opt.value}
                      type="button"
                      size="sm"
                      variant={active ? "default" : "outline"}
                      onClick={() => setModeKerja(opt.value)}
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
            )}

            {/* Status GPS */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                {gpsError ? (
                  <span className="text-destructive">{gpsError}</span>
                ) : distanceMeters !== null ? (
                  <span
                    className={
                      withinRadius
                        ? "font-medium text-emerald-600"
                        : "font-medium text-amber-600"
                    }
                  >
                    {distanceMeters} m dari {status.config.namaLokasi}{" "}
                    {withinRadius
                      ? "(Dalam Radius)"
                      : `(Di luar radius maks ${status.config.radiusMeter} m)`}
                  </span>
                ) : (
                  <span className="text-muted-foreground">
                    GPS dicek saat absen (radius maks. {status.config.radiusMeter} m)
                  </span>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-11 px-2 text-xs sm:min-h-7"
                onClick={() => void requestLocation()}
                disabled={locating}
              >
                <RefreshCw
                  className={`mr-1 h-3 w-3 ${locating ? "animate-spin" : ""}`}
                />
                {locating ? "Mencari..." : "Cek GPS"}
              </Button>
            </div>

            {/* Input catatan + tombol aksi */}
            <div className="flex flex-col gap-2">
              <Input
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder={
                  !hasClockedIn && (modeKerja === "wfh" || modeKerja === "dinas_luar")
                    ? `Catatan wajib (${modeKerja === "wfh" ? "aktivitas WFH" : "lokasi dinas luar"})...`
                    : "Catatan (opsional)..."
                }
                className="flex-1"
              />
              {!hasClockedIn ? (
                <Button
                  type="button"
                  onClick={handleClockIn}
                  disabled={submitting || locating || success !== null}
                  className="h-14 w-full rounded-xl motion-safe:transition-transform motion-safe:active:scale-[0.98] bg-emerald-600 text-base font-semibold text-white hover:bg-emerald-700"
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
                  disabled={submitting || locating || success !== null}
                  className="h-14 w-full rounded-xl motion-safe:transition-transform motion-safe:active:scale-[0.98] bg-blue-600 text-base font-semibold text-white hover:bg-blue-700"
                >
                  {submitting ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <LogOut className="mr-2 h-4 w-4" />
                  )}
                  Clock Out
                </Button>
              )}
            </div>
          </div>
        )}
        {hasClockedOut && <div className="flex items-center justify-center gap-2 rounded-xl bg-muted p-4 text-sm font-medium text-foreground"><CheckCircle2 className="size-5 text-emerald-600" /> Absensi Selesai</div>}
      </CardContent>
      {success && (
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
      )}
    </Card>
  );
}
