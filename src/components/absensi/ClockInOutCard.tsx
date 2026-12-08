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
    <Card className="border-border/70 gap-3 py-4 sm:gap-6 sm:py-6">
      <CardHeader className={compact ? "px-4 pb-0 sm:px-6 sm:pb-3" : "px-4 pb-0 sm:px-6 sm:pb-4"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" />
            <CardTitle className="text-base">Absensi Harian</CardTitle>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-normal">
              Shift {status.shift.label}: {status.shift.jamMasuk}–{status.shift.jamPulang}
            </Badge>
            <span className="font-mono text-sm font-semibold text-foreground tabular-nums">
              {nowText ? `${nowText} WIB` : "—"}
            </span>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 px-4 sm:space-y-4 sm:px-6">
        {/* Status ringkas masuk & pulang */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Jam Masuk</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {formatJakartaTime(rec?.jamMasuk)}
            </p>
            {rec && rec.keterlambatanMenit > 0 && (
              <p className="text-xs text-amber-600">
                Terlambat {rec.keterlambatanMenit} mnt
              </p>
            )}
          </div>

          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Jam Pulang</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {formatJakartaTime(rec?.jamPulang)}
            </p>
            {rec?.jarakPulangMeter != null && (
              <p className="text-xs text-muted-foreground">
                {rec.jarakPulangMeter} m dari kantor
              </p>
            )}
          </div>

          <div className="col-span-2 flex flex-wrap items-center justify-between gap-1 rounded-lg border bg-muted/30 px-3 py-2 sm:col-span-1 sm:block sm:p-3">
            <p className="text-xs text-muted-foreground">Status Hari Ini</p>
            <div className="flex flex-wrap items-center gap-1.5 sm:mt-1">
              {!hasClockedIn ? (
                <Badge variant="secondary">Belum Clock In</Badge>
              ) : hasClockedOut ? (
                <Badge className="bg-emerald-600 hover:bg-emerald-600">
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  Selesai
                </Badge>
              ) : (
                <Badge className="bg-blue-600 hover:bg-blue-600">Sedang Bekerja</Badge>
              )}
              {rec && (
                <Badge variant="outline" className="uppercase">
                  {rec.modeKerja.replace("_", " ")}
                </Badge>
              )}
            </div>
          </div>
        </div>

        {/* Form aksi jika belum selesai */}
        {!hasClockedOut && (
          <div className="space-y-3">
            {!hasClockedIn && (
              <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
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
                      className="min-h-11 min-w-0 gap-1 px-1 text-xs sm:min-h-9 sm:px-3 sm:text-sm"
                    >
                      <Icon className="mr-1 h-3.5 w-3.5 shrink-0 sm:mr-1.5" />
                      <span className="sm:hidden">{opt.value === "wfo" ? "WFO" : opt.label}</span>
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
            <div className="flex flex-col gap-2 sm:flex-row">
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
                  disabled={submitting || locating}
                  className="h-12 w-full bg-emerald-600 text-base font-semibold text-white hover:bg-emerald-700 sm:h-10 sm:w-auto sm:min-w-[150px] sm:text-sm"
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
                  disabled={submitting || locating}
                  variant="destructive"
                  className="h-12 w-full text-base font-semibold sm:h-10 sm:w-auto sm:min-w-[150px] sm:text-sm"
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
      </CardContent>
    </Card>
  );
}
