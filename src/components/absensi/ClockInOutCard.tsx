"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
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
  recordTrip,
  clockIn,
  clockInPenugasan,
  clockOut,
  clockOutPenugasan,
  getTodayClockStatus,
  type PenugasanSessionStatus,
  type TodayClockStatus,
} from "@/server/actions/absensi-clock";
import { haversineDistanceMeters } from "@/lib/absensi-utils";
import Link from "next/link";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const JENIS_PENUGASAN_LABEL: Record<string, string> = {
  pengawas_ujian: "Pengawas Ujian",
  admin_jaga: "Admin Jaga",
  lainnya: "Lainnya",
};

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

function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(minutes / 60)}j ${minutes % 60}m`;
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
  const [now, setNow] = useState<number | null>(null);
  const nowText = now === null ? "" : formatNowWib(new Date(now));
  const [modeKerja, setModeKerja] = useState<ModeKerja>("wfo");
  const [catatan, setCatatan] = useState("");
  const [catatanPenugasan, setCatatanPenugasan] = useState("");
  const [penugasanId, setPenugasanId] = useState<string>("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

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
    setNow(Date.now());
    const timer = setInterval(() => {
      setNow(Date.now());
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
    accuracy: number;
  } | null> => {
    return new Promise((resolve) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        setGpsError("Browser tidak mendukung GPS.");
        resolve(null);
        return;
      }
      setLocating(true);
      setGpsError(null);
      setCoords(null);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const next = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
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
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
      );
    });
  }, []);

  const rec = status?.record;
  const managed = status?.managed;
  const isManaged = Boolean(managed?.isManaged);
  const allowedModes = useMemo(
    () =>
      isManaged && managed?.allowedModes.length
        ? managed.allowedModes
        : (["wfo", "wfh", "dinas_luar"] as ModeKerja[]),
    [isManaged, managed?.allowedModes],
  );
  const requireWfoGps = isManaged
    ? Boolean(managed?.requireWfoGps)
    : Boolean(status?.config.wajibGpsWfo);
  const hasClockedIn = Boolean(rec?.jamMasuk);
  const hasClockedOut = Boolean(rec?.jamPulang);

  useEffect(() => {
    if (!allowedModes.includes(modeKerja) && allowedModes[0]) {
      setModeKerja(allowedModes[0]);
    }
  }, [allowedModes, modeKerja]);

  const outsideSchedule = Boolean(managed?.outsideSchedule);
  const penugasanOptions = useMemo(
    () => managed?.penugasanOptions ?? [],
    [managed?.penugasanOptions],
  );
  // Pilih otomatis bila hanya ada satu Penugasan; lebih dari satu harus dipilih eksplisit.
  useEffect(() => {
    if (penugasanOptions.length === 1) {
      setPenugasanId(penugasanOptions[0]!.id);
    } else if (!penugasanOptions.some((opt) => opt.id === penugasanId)) {
      setPenugasanId("");
    }
  }, [penugasanOptions, penugasanId]);

  // Use the same active location candidates as server validation, without a request.
  const { matched, location } = useMemo(() => {
    if (!coords || !status) return { matched: undefined, location: undefined };
    const locations =
      isManaged && managed && managed.locations.length > 0
        ? managed.locations.map((loc) => ({
            namaLokasi: loc.label,
            lat: loc.lat,
            lng: loc.lng,
            radiusMeter: loc.radiusMeter,
          }))
        : [
            {
              namaLokasi: status.config.namaLokasi,
              lat: status.config.officeLat,
              lng: status.config.officeLng,
              radiusMeter: status.config.radiusMeter,
            },
            ...status.config.locations.filter((loc) => loc.isActive),
          ];
    const evaluated = locations
      .map((loc) => ({
        ...loc,
        distance: haversineDistanceMeters(coords.lat, coords.lng, loc.lat, loc.lng),
      }))
      .sort((a, b) => a.distance - b.distance);
    const matched = evaluated.find((loc) => loc.distance <= loc.radiusMeter);
    return { matched, location: matched ?? evaluated[0] };
  }, [coords, status, isManaged, managed]);

  if (!status) return null;
  const effectiveMode = hasClockedIn ? rec?.modeKerja : modeKerja;
  const start = rec?.jamMasuk ? Date.parse(rec.jamMasuk) : NaN;
  const end = rec?.jamPulang ? Date.parse(rec.jamPulang) : now;
  const elapsed =
    end !== null && Number.isFinite(start) && Number.isFinite(end) && end >= start
      ? end - start
      : null;
  const hasValidShiftTimes =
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
  const canClockInAction =
    (!isManaged || Boolean(managed?.canClockIn)) &&
    (!outsideSchedule || hasClockedIn || Boolean(penugasanId));
  const canClockOutAction = !isManaged || Boolean(managed?.canClockOut);
  const visibleModeOptions = MODE_OPTIONS.filter((opt) =>
    allowedModes.includes(opt.value),
  );
  const penugasanSessions = managed?.penugasanSessions ?? [];
  const canStartPenugasan = penugasanSessions.some((session) => session.canClockIn);
  const clockBusy = submitting || locating || success !== null;

  const handlePenugasanClock = async (session: PenugasanSessionStatus) => {
    const isClockOut = session.canClockOut;
    if (submittingRef.current || clockBusy || (!isClockOut && !session.canClockIn)) return;
    submittingRef.current = true;
    setSubmitting(true);
    const actionLabel = isClockOut ? "Clock Out Penugasan" : "Clock In Penugasan";
    try {
      const currentCoords = await requestLocation();
      if (!currentCoords) {
        toast.error("GPS belum tersedia. Coba lagi atau ajukan koreksi.");
        return;
      }
      const input = {
        penugasanId: session.penugasan.id,
        accuracy: currentCoords.accuracy,
        latitude: currentCoords.lat,
        longitude: currentCoords.lng,
        catatan: catatanPenugasan.trim() || undefined,
      };
      const result = isClockOut
        ? await clockOutPenugasan(input)
        : await clockInPenugasan({ ...input, modeKerja });
      if (!result.ok) {
        toast.error(result.error);
        await refreshStatus();
        return;
      }

      showSuccess(isClockOut ? "out" : "in");
      toast.success(`${actionLabel} berhasil.`);
      setCatatanPenugasan("");
      await refreshStatus();
      onSuccess?.();
    } catch {
      toast.error(`Gagal melakukan ${actionLabel}.`);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const activeTrip = status.trip;
  const handleTrip = async (action:"depart"|"arrive"|"finish") => {
    if (!rec || submittingRef.current || clockBusy) return;
    if (action==="depart" && catatan.trim().length<3) {
      toast.error("Isi tujuan atau kegiatan dinas terlebih dahulu.");
      return;
    }
    submittingRef.current=true;
    setSubmitting(true);
    try {
      const location = await requestLocation();
      if (!location) return;
      await recordTrip({action,recordId:rec.id,tripId:activeTrip?.id,note:catatan.trim(),
        latitude:location.lat,longitude:location.lng,accuracy:location.accuracy});
      setCatatan("");
      toast.success(action==="depart"?"Dinas dimulai":action==="arrive"?"Lokasi tujuan tercatat":"Dinas selesai. Sesi WFO dilanjutkan.");
      onSuccess?.();
    } catch { toast.error("Aktivitas belum terkonfirmasi. Periksa kembali status dinas."); }
    finally {
      await refreshStatus();
      submittingRef.current=false;
      setSubmitting(false);
    }
  };

  const handleClockIn = async () => {
    if (submittingRef.current || locating || success) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const currentCoords = await requestLocation();
      if (!currentCoords) {
        toast.error("GPS belum tersedia. Coba lagi atau ajukan koreksi.");
        return;
      }

      const res = await clockIn({
        modeKerja,
        accuracy: currentCoords.accuracy,
        latitude: currentCoords.lat,
        longitude: currentCoords.lng,
        catatan: catatan.trim() || undefined,
        penugasanId: outsideSchedule && penugasanId ? penugasanId : undefined,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      setStatus((prev) => prev ? { ...prev, record: { id: res.data.id, jamMasuk: res.data.jamMasuk, jamPulang: null, status: res.data.status, modeKerja, keterlambatanMenit: res.data.keterlambatanMenit } } : prev);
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
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleClockOut = async () => {
    if (submittingRef.current || locating || success) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const currentCoords = await requestLocation();
      if (!currentCoords) {
        toast.error("GPS belum tersedia. Coba lagi atau ajukan koreksi.");
        return;
      }

      const res = await clockOut({
        tripId: status?.trip?.id,
        accuracy: currentCoords.accuracy,
        latitude: currentCoords.lat,
        longitude: currentCoords.lng,
        catatan: catatan.trim() || undefined,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      setStatus((prev) => prev?.record ? { ...prev, record: { ...prev.record, jamPulang: res.data.jamPulang } } : prev);
      showSuccess("out");
      toast.success("Clock Out berhasil! Terima kasih atas kerja keras hari ini.");
      setCatatan("");
      await refreshStatus();
      onSuccess?.();
    } catch {
      toast.error("Gagal melakukan Clock Out.");
    } finally {
      submittingRef.current = false;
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
            )}
            {!hasClockedIn && (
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
            )}

            {/* Status GPS */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-xs">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <MapPin className={`size-5 shrink-0 ${gpsError ? "text-destructive" : matched ? "text-emerald-600" : location ? "text-amber-600" : "text-muted-foreground"}`} />
                <div className="min-w-0 space-y-1">
                  <p className="font-medium">{locating ? "Mencari lokasi..." : gpsError ? "Lokasi belum terverifikasi" : matched ? "Dalam jangkauan lokasi" : location ? "Di luar jangkauan lokasi" : "Verifikasi lokasi"}</p>
                  <p className="break-words text-muted-foreground">{gpsError ?? (location ? `${location.distance} m dari ${location.namaLokasi} · Radius ${location.radiusMeter} m` : "Lokasi belum diperiksa")}</p>
                  <p className="text-muted-foreground">GPS dan akurasi dicatat saat tindakan absensi atau dinas. Tidak ada pelacakan latar belakang.
                  {effectiveMode === "wfo" && requireWfoGps && !activeTrip && " Radius kantor berlaku untuk WFO."}
                  {gpsError && <a className="ml-1 underline" href="/absensi/koreksi/baru">Ajukan koreksi</a>}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-11 px-2 text-xs sm:min-h-7"
                onClick={() => void requestLocation()}
                disabled={locating || submitting || success !== null}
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
                aria-label="Catatan absensi"
                disabled={submitting || success !== null}
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder={
                  !hasClockedIn && (modeKerja === "wfh" || modeKerja === "dinas_luar")
                    ? `Catatan wajib (${modeKerja === "wfh" ? "aktivitas WFH" : "lokasi dinas luar"})...`
                    : hasClockedIn && rec?.modeKerja==="wfo" && !activeTrip ? "Tujuan dinas atau catatan pulang" : "Catatan (opsional)..."
                }
                className="flex-1"
              />
              {hasClockedIn && rec?.modeKerja==="wfo" && (activeTrip || allowedModes.includes("dinas_luar")) && (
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
              )}
              {!hasClockedIn ? (
                <Button
                  type="button"
                  onClick={handleClockIn}
                  disabled={submitting || locating || success !== null || !canClockInAction}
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
              )}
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
        {penugasanSessions.length > 0 && (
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
        )}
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
