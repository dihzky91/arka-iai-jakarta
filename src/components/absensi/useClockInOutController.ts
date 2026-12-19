"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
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
import { getTodayIsoInJakarta } from "@/lib/utils";

export type ModeKerja = "wfo" | "wfh" | "dinas_luar";

const REFRESH_COOLDOWN_MS = 60_000;

function ensureOnline() {
  if (navigator.onLine) return true;
  toast.error("Anda sedang offline. Sambungkan kembali ke internet untuk melanjutkan absensi.");
  return false;
}

export function useClockInOutController(
  initialStatus: TodayClockStatus | null,
  onSuccess?: () => void,
) {
  const [status, setStatus] = useState<TodayClockStatus | null>(initialStatus);
  const [now, setNow] = useState<number | null>(null);
  const [modeKerja, setModeKerja] = useState<ModeKerja>("wfo");
  const [catatan, setCatatan] = useState("");
  const [noteValidationAttempted, setNoteValidationAttempted] = useState(false);
  const requiredNoteError = modeKerja !== "wfo" && catatan.trim().length < 3
    ? `Catatan minimal 3 karakter untuk mode ${modeKerja === "wfh" ? "WFH" : "Dinas Luar"}.`
    : null;
  const catatanError = noteValidationAttempted ? requiredNoteError : null;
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

  const statusRevision = useRef(0);
  const inFlightRefresh = useRef<Promise<void> | null>(null);
  const lastRefreshAt = useRef(-Infinity);
  const calendarDate = useRef<string | null>(null);

  useEffect(() => {
    statusRevision.current++;
    setStatus(initialStatus);
    if (initialStatus?.managed?.calendarDate) {
      calendarDate.current = initialStatus.managed.calendarDate;
    }
  }, [initialStatus]);

  const refreshStatus = useCallback(() => {
    if (inFlightRefresh.current) return inFlightRefresh.current;
    if (!navigator.onLine) return Promise.resolve();

    const revision = statusRevision.current;
    lastRefreshAt.current = Date.now();
    calendarDate.current = getTodayIsoInJakarta(new Date(lastRefreshAt.current));
    const request = Promise.resolve()
      .then(() => navigator.onLine ? getTodayClockStatus() : null)
      .then((next) => {
        if (next && revision === statusRevision.current) setStatus(next);
      })
      .catch(() => {
        // Keep the current status if the connection or read fails.
      })
      .finally(() => {
        inFlightRefresh.current = null;
      });

    inFlightRefresh.current = request;
    return request;
  }, []);

  async function refreshAfterAction() {
    // A read started before the mutation cannot confirm its result.
    await inFlightRefresh.current;
    await refreshStatus();
  }

  const hasStatus = status !== null;
  useEffect(() => {
    function refreshIfReady(timestamp: number) {
      if (
        !hasStatus ||
        document.visibilityState !== "visible" ||
        !navigator.onLine ||
        submittingRef.current ||
        inFlightRefresh.current ||
        timestamp - lastRefreshAt.current < REFRESH_COOLDOWN_MS
      ) return;
      void refreshStatus();
    }

    function tick() {
      const timestamp = Date.now();
      setNow(timestamp);
      const today = getTodayIsoInJakarta(new Date(timestamp));
      calendarDate.current ??= today;
      if (today !== calendarDate.current) refreshIfReady(timestamp);
    }

    function resume() {
      refreshIfReady(Date.now());
    }

    tick();
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [hasStatus, refreshStatus]);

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

  const canClockInAction =
    (!isManaged || Boolean(managed?.canClockIn)) &&
    (!outsideSchedule || hasClockedIn || Boolean(penugasanId));
  const canClockOutAction = !isManaged || Boolean(managed?.canClockOut);
  const penugasanSessions = managed?.penugasanSessions ?? [];
  const canStartPenugasan = penugasanSessions.some((session) => session.canClockIn);
  const clockBusy = submitting || locating || success !== null;


  const handlePenugasanClock = async (session: PenugasanSessionStatus) => {
    const isClockOut = session.canClockOut;
    if (submittingRef.current || clockBusy || (!isClockOut && !session.canClockIn)) return;
    if (!ensureOnline()) return;
    submittingRef.current = true;
    statusRevision.current++;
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
      if (!ensureOnline()) return;
      const result = isClockOut
        ? await clockOutPenugasan(input)
        : await clockInPenugasan({ ...input, modeKerja });
      if (!result.ok) {
        toast.error(result.error);
        await refreshAfterAction();
        return;
      }

      showSuccess(isClockOut ? "out" : "in");
      toast.success(`${actionLabel} berhasil.`);
      setCatatanPenugasan("");
      await refreshAfterAction();
      onSuccess?.();
    } catch {
      toast.error(`Gagal melakukan ${actionLabel}.`);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const activeTrip = status?.trip;
  const handleTrip = async (action:"depart"|"arrive"|"finish") => {
    if (!rec || submittingRef.current || clockBusy) return;
    if (action==="depart" && catatan.trim().length<3) {
      toast.error("Isi tujuan atau kegiatan dinas terlebih dahulu.");
      return;
    }
    if (!ensureOnline()) return;
    submittingRef.current = true;
    statusRevision.current++;
    setSubmitting(true);
    try {
      const location = await requestLocation();
      if (!location) return;
      if (!ensureOnline()) return;
      await recordTrip({action,recordId:rec.id,tripId:activeTrip?.id,note:catatan.trim(),
        latitude:location.lat,longitude:location.lng,accuracy:location.accuracy});
      setCatatan("");
      toast.success(action==="depart"?"Dinas dimulai":action==="arrive"?"Lokasi tujuan tercatat":"Dinas selesai. Sesi WFO dilanjutkan.");
      onSuccess?.();
    } catch { toast.error("Aktivitas belum terkonfirmasi. Periksa kembali status dinas."); }
    finally {
      await refreshAfterAction();
      submittingRef.current=false;
      setSubmitting(false);
    }
  };

  const handleClockIn = async () => {
    if (submittingRef.current || locating || success) return;
    if (!ensureOnline()) return;
    if (requiredNoteError) {
      setNoteValidationAttempted(true);
      return;
    }
    setNoteValidationAttempted(false);
    submittingRef.current = true;
    statusRevision.current++;
    setSubmitting(true);
    try {
      const currentCoords = await requestLocation();
      if (!currentCoords) {
        toast.error("GPS belum tersedia. Coba lagi atau ajukan koreksi.");
        return;
      }

      if (!ensureOnline()) return;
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
      await refreshAfterAction();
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
    if (!ensureOnline()) return;
    submittingRef.current = true;
    statusRevision.current++;
    setSubmitting(true);
    try {
      const currentCoords = await requestLocation();
      if (!currentCoords) {
        toast.error("GPS belum tersedia. Coba lagi atau ajukan koreksi.");
        return;
      }

      if (!ensureOnline()) return;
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
      await refreshAfterAction();
      onSuccess?.();
    } catch {
      toast.error("Gagal melakukan Clock Out.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return {
    status, now, modeKerja, setModeKerja, catatan, setCatatan, catatanError, catatanPenugasan,
    setCatatanPenugasan, penugasanId, setPenugasanId, coords, gpsError, locating,
    submitting, success, rec, managed, isManaged, allowedModes, requireWfoGps,
    hasClockedIn, hasClockedOut, outsideSchedule, penugasanOptions, matched, location,
    canClockInAction, canClockOutAction, penugasanSessions, canStartPenugasan,
    clockBusy, activeTrip, refreshStatus, requestLocation, handlePenugasanClock,
    handleTrip, handleClockIn, handleClockOut,
  };
}
