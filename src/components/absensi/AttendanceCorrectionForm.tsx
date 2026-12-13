"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Info, Loader2, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { listEffectiveAttendance } from "@/server/actions/absensi";
import { submitAttendanceCorrection } from "@/server/actions/attendance-correction";
import { APP_TIME_ZONE } from "@/lib/utils";
import { buildCorrectionPrefill } from "@/lib/attendance-correction-prefill";
import { createLatestRequestTracker } from "@/lib/latest-request";

function composeIso(date: string, time: string): string | null {
  if (!date || !time) return null;
  const parsed = new Date(`${date}T${time}:00+07:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function formatWib(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

const SCHEDULE_LABELS: Record<string, string> = {
  scheduled: "Terjadwal",
  off: "Tidak dijadwalkan",
  holiday: "Libur",
  unresolved_roster: "Roster belum diterbitkan",
  legacy: "Jadwal lama",
};

interface EffectiveRow {
  workDate: string;
  schedule: {
    state: string;
    startTime: string | null;
    endTime: string | null;
    endDayOffset: 0 | 1 | null;
    holidayLabel: string | null;
  };
  checkIn: { at: string | null; source: string | null };
  checkOut: { at: string | null; source: string | null };
}

export function AttendanceCorrectionForm({
  defaultDate,
  maxDate,
}: {
  defaultDate: string;
  maxDate: string;
}) {
  const router = useRouter();
  const [workDate, setWorkDate] = useState(defaultDate);
  const [current, setCurrent] = useState<EffectiveRow | null>(null);
  const [loadingCurrent, setLoadingCurrent] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [correctIn, setCorrectIn] = useState(false);
  const [correctOut, setCorrectOut] = useState(false);
  const [inDate, setInDate] = useState(defaultDate);
  const [inTime, setInTime] = useState("");
  const [outDate, setOutDate] = useState(defaultDate);
  const [outTime, setOutTime] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const clientRequestId = useRef<string>(
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `corr-${Date.now()}`,
  );
  const requestTracker = useRef(createLatestRequestTracker());

  const loadCurrent = useCallback(async (date: string) => {
    const token = requestTracker.current.begin();
    setLoadingCurrent(true);
    setLoadError(null);
    // Reset field tiap sisi ke tanggal aktif agar jam dari tanggal sebelumnya
    // tidak terbawa (REV-01).
    setCurrent(null);
    setInDate(date);
    setInTime("");
    setOutDate(date);
    setOutTime("");
    try {
      const res = await listEffectiveAttendance({
        scope: "mine",
        from: date,
        to: date,
        page: 1,
        pageSize: 1,
        includeStats: false,
      });
      // Abaikan respons terlambat untuk tanggal yang sudah tidak aktif.
      if (!requestTracker.current.isLatest(token)) return;
      const row = (res.rows?.[0] ?? null) as EffectiveRow | null;
      setCurrent(row);
      const prefill = buildCorrectionPrefill(
        date,
        row
          ? { checkInAt: row.checkIn.at, checkOutAt: row.checkOut.at }
          : null,
      );
      setInDate(prefill.inDate);
      setInTime(prefill.inTime);
      setOutDate(prefill.outDate);
      setOutTime(prefill.outTime);
    } catch {
      if (!requestTracker.current.isLatest(token)) return;
      setCurrent(null);
      setLoadError(
        "Data absensi saat ini tidak dapat dimuat. Anda tetap dapat mengisi waktu usulan.",
      );
    } finally {
      if (requestTracker.current.isLatest(token)) setLoadingCurrent(false);
    }
  }, []);

  useEffect(() => {
    void loadCurrent(workDate);
  }, [workDate, loadCurrent]);

  const scheduleState = current?.schedule.state ?? null;
  const isWorkDay = scheduleState === "scheduled";

  const proposedInAt = correctIn ? composeIso(inDate, inTime) : null;
  const proposedOutAt = correctOut ? composeIso(outDate, outTime) : null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loadingCurrent) {
      toast.error("Tunggu data tanggal aktif selesai dimuat.");
      return;
    }
    if (!correctIn && !correctOut) {
      toast.error("Pilih minimal satu sisi (masuk atau pulang) untuk dikoreksi.");
      return;
    }
    if (reason.trim().length < 3) {
      toast.error("Alasan minimal 3 karakter.");
      return;
    }
    if (correctIn && !proposedInAt) {
      toast.error("Tanggal/jam masuk usulan belum lengkap.");
      return;
    }
    if (correctOut && !proposedOutAt) {
      toast.error("Tanggal/jam pulang usulan belum lengkap.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitAttendanceCorrection({
        workDate,
        proposedInAt,
        proposedOutAt,
        reason,
        clientRequestId: clientRequestId.current,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.duplicate
          ? "Pengajuan koreksi yang sama sudah tercatat."
          : "Pengajuan koreksi berhasil dikirim.",
      );
      router.push(`/absensi/koreksi/${res.requestId}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="h-4 w-4 text-primary" />
            Pengajuan Koreksi Absensi
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="corr-work-date">Work date</Label>
              <Input
                id="corr-work-date"
                type="date"
                value={workDate}
                max={maxDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setWorkDate(nextDate);
                  setCorrectIn(false);
                  setCorrectOut(false);
                  setInDate(nextDate);
                  setInTime("");
                  setOutDate(nextDate);
                  setOutTime("");
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Status jadwal</Label>
              <div className="flex min-h-9 items-center">
                {loadingCurrent ? (
                  <span className="text-xs text-muted-foreground">
                    Memuat…
                  </span>
                ) : (
                  <Badge variant={isWorkDay ? "default" : "secondary"}>
                    {scheduleState
                      ? (SCHEDULE_LABELS[scheduleState] ?? scheduleState)
                      : "Tidak tersedia"}
                  </Badge>
                )}
              </div>
            </div>
          </div>

          {loadError && (
            <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {loadError}
            </p>
          )}

          {current && (
            <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
              Masuk: <span className="font-medium text-foreground">{formatWib(current.checkIn.at)}</span>
              {" · "}
              Pulang: <span className="font-medium text-foreground">{formatWib(current.checkOut.at)}</span>
              {current.schedule.startTime && current.schedule.endTime
                ? ` · Shift ${current.schedule.startTime}–${current.schedule.endTime} WIB${
                    current.schedule.endDayOffset === 1 ? " (+1 hari)" : ""
                  }`
                : ""}
              {current.schedule.holidayLabel
                ? ` · ${current.schedule.holidayLabel}`
                : ""}
            </div>
          )}

          <div className="space-y-3 rounded-lg border border-border/60 p-3">
            <div className="flex items-center gap-2">
              <Checkbox
                id="corr-in"
                checked={correctIn}
                onCheckedChange={(v) => setCorrectIn(Boolean(v))}
              />
              <Label htmlFor="corr-in" className="font-medium">
                Koreksi jam masuk
              </Label>
            </div>
            {correctIn && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="corr-in-date">Tanggal masuk (WIB)</Label>
                  <Input
                    id="corr-in-date"
                    type="date"
                    value={inDate}
                    onChange={(e) => setInDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="corr-in-time">Jam masuk (WIB)</Label>
                  <Input
                    id="corr-in-time"
                    type="time"
                    value={inTime}
                    onChange={(e) => setInTime(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-lg border border-border/60 p-3">
            <div className="flex items-center gap-2">
              <Checkbox
                id="corr-out"
                checked={correctOut}
                onCheckedChange={(v) => setCorrectOut(Boolean(v))}
              />
              <Label htmlFor="corr-out" className="font-medium">
                Koreksi jam pulang
              </Label>
            </div>
            {correctOut && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="corr-out-date">Tanggal pulang (WIB)</Label>
                  <Input
                    id="corr-out-date"
                    type="date"
                    value={outDate}
                    onChange={(e) => setOutDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="corr-out-time">Jam pulang (WIB)</Label>
                  <Input
                    id="corr-out-time"
                    type="time"
                    value={outTime}
                    onChange={(e) => setOutTime(e.target.value)}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground sm:col-span-2">
                  Shift malam: pilih tanggal pulang hari berikutnya secara eksplisit.
                </p>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="corr-reason">Alasan koreksi</Label>
            <Textarea
              id="corr-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Contoh: lupa clock-in karena perangkat mati."
            />
            <p className="text-[11px] text-muted-foreground">
              {reason.trim().length}/500 karakter (minimal 3).
            </p>
          </div>

          {(correctIn || correctOut) && (
            <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs">
              <p className="font-medium text-foreground">Ringkasan usulan</p>
              {correctIn && (
                <p className="text-muted-foreground">
                  Masuk menjadi {formatWib(proposedInAt)}
                </p>
              )}
              {correctOut && (
                <p className="text-muted-foreground">
                  Pulang menjadi {formatWib(proposedOutAt)}
                </p>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={submitting || loadingCurrent}
              className="min-h-10 sm:min-h-9"
            >
              {submitting ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-1.5 h-4 w-4" />
              )}
              Kirim Pengajuan
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
