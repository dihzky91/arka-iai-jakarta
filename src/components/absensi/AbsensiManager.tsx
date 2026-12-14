"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  Clock,
  SlidersHorizontal,
  UserCheck,
  Users,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AbsensiCalendar } from "./AbsensiCalendar";
import { AbsensiStats } from "./AbsensiStats";
import { ClockInOutCard } from "./ClockInOutCard";
import { AbsensiConfigDialog } from "./AbsensiConfigDialog";
import type { TodayClockStatus } from "@/server/actions/absensi-clock";
import {
  listEffectiveAttendance,
  type EffectiveAttendanceListResponse,
} from "@/server/actions/absensi";
import {
  getMonthIndexForWorkDate,
  normalizeWorkDate,
  pickVisibleFocusTarget,
} from "@/lib/absensi-focus";

const SCHEDULE_STATE_LABELS: Record<string, string> = {
  scheduled: "Terjadwal",
  off: "Tidak dijadwalkan",
  holiday: "Libur",
  unresolved_roster: "Roster belum diterbitkan",
  legacy: "Jadwal lama",
};

const STATUS_LABELS: Record<string, string> = {
  hadir: "Hadir",
  terlambat: "Terlambat",
  dinas_luar: "Dinas Luar",
  cuti: "Cuti",
  sakit: "Sakit",
  izin: "Izin",
  alpha: "Alpha",
};

function formatWibTime(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

/** Validasi `YYYY-MM-DD` sebagai tanggal kalender nyata. */
function getFocusedMonth(workDate: string | null | undefined): Date {
  const info = workDate ? getMonthIndexForWorkDate(workDate) : null;
  return info ? new Date(info.year, info.monthIndex, 1) : new Date();
}

function EffectiveAttendancePanel({
  canViewAllReport,
  refreshKey,
  focusedWorkDate,
}: {
  canViewAllReport: boolean;
  refreshKey: number;
  focusedWorkDate?: string | null;
}) {
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const [month, setMonth] = useState(() => getFocusedMonth(focusedWorkDate));
  const [page, setPage] = useState(1);
  const [data, setData] = useState<EffectiveAttendanceListResponse | null>(
    null,
  );
  const cachedSummaryRef = useRef<{
    stats: EffectiveAttendanceListResponse["stats"];
    total: number;
    totalPages: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const effectiveScope = canViewAllReport ? scope : "mine";

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const from = format(startOfMonth(month), "yyyy-MM-dd");
      const to = format(endOfMonth(month), "yyyy-MM-dd");
      const shouldIncludeStats = page === 1;
      const res = await listEffectiveAttendance({
        scope: effectiveScope,
        from,
        to,
        page,
        pageSize: 31,
        includeStats: shouldIncludeStats,
      });
      if (shouldIncludeStats) {
        cachedSummaryRef.current = {
          stats: res.stats,
          total: res.total,
          totalPages: res.totalPages,
        };
        setData(res);
      } else {
        const prev = cachedSummaryRef.current;
        setData({
          ...res,
          stats: prev?.stats ?? res.stats,
          total: prev?.total ?? res.total,
          totalPages: prev?.totalPages ?? res.totalPages,
        });
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal memuat rekap absensi efektif.",
      );
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [effectiveScope, month, page]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  // F4.2-REV-03: target tanggal bisa berubah dalam bulan yang sama; pindahkan
  // bulan/halaman ke tanggal tujuan dan gulirkan baris yang difokuskan.
  useEffect(() => {
    if (!focusedWorkDate) return;
    const info = getMonthIndexForWorkDate(focusedWorkDate);
    if (!info) return;
    setMonth((prev) =>
      prev.getFullYear() === info.year && prev.getMonth() === info.monthIndex
        ? prev
        : new Date(info.year, info.monthIndex, 1),
    );
    setPage(1);
  }, [focusedWorkDate]);

  useEffect(() => {
    if (!focusedWorkDate || loading) return;
    const selector = `[data-focused-work-date="${focusedWorkDate}"]`;
    const elements = Array.from(
      document.querySelectorAll<HTMLElement>(selector),
    );
    const target = pickVisibleFocusTarget(elements);
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusedWorkDate, data, loading]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex w-full items-center justify-between gap-2 md:w-auto">
          <Button
            variant="outline"
            size="sm"
            aria-label="Bulan sebelumnya"
            className="size-11 p-0 text-lg"
            onClick={() => {
              setPage(1);
              setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1));
            }}
          >
            &larr;
          </Button>
          <span className="text-sm font-semibold capitalize sm:text-base">
            {format(month, "MMMM yyyy", { locale: idLocale })}
          </span>
          <Button
            variant="outline"
            size="sm"
            aria-label="Bulan berikutnya"
            className="size-11 p-0 text-lg"
            onClick={() => {
              setPage(1);
              setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1));
            }}
          >
            &rarr;
          </Button>
        </div>

        <div className="flex w-full gap-2 md:w-auto [&>button]:h-auto [&>button]:min-h-11 [&>button]:flex-1 [&>button]:whitespace-normal [&>button]:px-2 [&>button]:text-xs sm:[&>button]:text-sm">
          <Button
            size="sm"
            aria-pressed={effectiveScope === "mine"}
            variant={effectiveScope === "mine" ? "default" : "outline"}
            onClick={() => {
              setScope("mine");
              setPage(1);
            }}
          >
            <UserCheck className="size-4" />
            Absensi Saya
          </Button>
          {canViewAllReport && (
            <Button
              size="sm"
              aria-pressed={effectiveScope === "all"}
              variant={effectiveScope === "all" ? "default" : "outline"}
              onClick={() => {
                setScope("all");
                setPage(1);
              }}
            >
              <Users className="size-4" />
              Semua Pegawai
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      ) : error ? (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          <p>{error}</p>
          <Button
            size="sm"
            variant="outline"
            className="mt-2"
            onClick={() => void loadData()}
          >
            Coba Lagi
          </Button>
        </div>
      ) : !data || data.rows.length === 0 ? (
        <div className="rounded-xl border border-border/60 bg-card p-6">
          <EmptyState
            icon={CalendarDays}
            title="Belum ada data absensi efektif"
            description="Rekap kehadiran efektif akan tampil sesuai jadwal kerja dan catatan lokal ARKA/Manual."
          />
        </div>
      ) : (
        <>
          {data.stats && (
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge variant="secondary">Hadir: {data.stats.hadir}</Badge>
              <Badge variant="secondary">Terlambat: {data.stats.terlambat}</Badge>
              <Badge variant="secondary">
                Dinas Luar: {data.stats.dinasLuar}
              </Badge>
              <Badge variant="secondary">
                Cuti/Sakit/Izin:{" "}
                {data.stats.cuti + data.stats.sakit + data.stats.izin}
              </Badge>
              {data.stats.konflik > 0 && (
                <Badge variant="destructive">
                  Konflik: {data.stats.konflik}
                </Badge>
              )}
            </div>
          )}

          {/* Mobile cards */}
          <div className="space-y-2.5 md:hidden">
            {data.rows.map((row) => {
              const isFocused = row.workDate === focusedWorkDate;
              return (
                <div
                  key={`${row.userId}-${row.workDate}`}
                  data-focused-work-date={
                    isFocused ? row.workDate : undefined
                  }
                  className={`space-y-2 rounded-xl border bg-card p-3.5 shadow-xs ${
                    isFocused
                      ? "border-primary ring-2 ring-primary/50"
                      : "border-border/60"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">{row.namaUser}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {row.workDate} ·{" "}
                        {row.schedule.shiftName ??
                          SCHEDULE_STATE_LABELS[row.schedule.state] ??
                          row.schedule.state}
                      </p>
                    </div>
                    <Badge variant={row.status ? "default" : "secondary"}>
                      {row.status
                        ? (STATUS_LABELS[row.status] ?? row.status)
                        : (SCHEDULE_STATE_LABELS[row.schedule.state] ?? "—")}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 px-2.5 py-2 text-xs">
                    <div>
                      <span className="block text-muted-foreground">
                        Masuk{" "}
                        {row.checkIn.source
                          ? `(${row.checkIn.source === "arka" ? "ARKA" : "Manual"})`
                          : ""}
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatWibTime(row.checkIn.at)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-muted-foreground">
                        Pulang{" "}
                        {row.checkOut.source
                          ? `(${row.checkOut.source === "arka" ? "ARKA" : "Manual"})`
                          : ""}
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatWibTime(row.checkOut.at)}
                      </span>
                    </div>
                  </div>
                  {row.conflictReason && (
                    <p className="flex items-center gap-1 text-xs text-amber-600">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Konflik: {row.conflictReason}
                    </p>
                  )}
                  {effectiveScope === "mine" && (
                    <Button asChild size="sm" variant="outline" className="min-h-11 w-full">
                      <Link
                        href={`/absensi/koreksi/baru?date=${row.workDate}`}
                      >
                        <CalendarClock className="size-4" />
                        Ajukan Koreksi
                      </Link>
                    </Button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-xl border border-border/60 bg-card shadow-sm md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tanggal Kerja</TableHead>
                  <TableHead>Nama</TableHead>
                  <TableHead>Jadwal</TableHead>
                  <TableHead>Masuk (WIB)</TableHead>
                  <TableHead>Pulang (WIB)</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Keterangan</TableHead>
                  <TableHead>Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((row) => {
                  const isFocused = row.workDate === focusedWorkDate;
                  return (
                    <TableRow
                      key={`${row.userId}-${row.workDate}`}
                      data-focused-work-date={
                        isFocused ? row.workDate : undefined
                      }
                      className={
                        isFocused ? "bg-primary/5 ring-1 ring-primary/50" : undefined
                      }
                    >
                    <TableCell className="whitespace-nowrap tabular-nums">
                      {row.workDate}
                    </TableCell>
                    <TableCell className="font-medium">{row.namaUser}</TableCell>
                    <TableCell>
                      <div className="text-xs">
                        <p className="font-medium">
                          {row.schedule.shiftName ??
                            SCHEDULE_STATE_LABELS[row.schedule.state] ??
                            row.schedule.state}
                        </p>
                        {row.schedule.startTime && row.schedule.endTime && (
                          <p className="text-muted-foreground tabular-nums">
                            {row.schedule.startTime}–{row.schedule.endTime}
                            {row.schedule.endDayOffset === 1 ? " (+1)" : ""}
                          </p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      <div>{formatWibTime(row.checkIn.at)}</div>
                      {row.checkIn.source && (
                        <span className="text-[10px] text-muted-foreground">
                          {row.checkIn.source === "arka" ? "ARKA" : "Manual"}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      <div>{formatWibTime(row.checkOut.at)}</div>
                      {row.checkOut.source && (
                        <span className="text-[10px] text-muted-foreground">
                          {row.checkOut.source === "arka" ? "ARKA" : "Manual"}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={row.status ? "default" : "secondary"}>
                        {row.status
                          ? (STATUS_LABELS[row.status] ?? row.status)
                          : (SCHEDULE_STATE_LABELS[row.schedule.state] ?? "—")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {row.conflictReason ? (
                        <span className="inline-flex items-center gap-1 text-amber-600">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {row.conflictReason}
                        </span>
                      ) : (
                        row.schedule.holidayLabel ?? "—"
                      )}
                    </TableCell>
                    <TableCell>
                      {effectiveScope === "mine" ? (
                        <Button asChild size="sm" variant="outline">
                          <Link
                            href={`/absensi/koreksi/baru?date=${row.workDate}`}
                          >
                            Ajukan Koreksi
                          </Link>
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {data.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Halaman {data.page} dari {data.totalPages} ({data.total} baris)
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={data.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Sebelumnya
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={data.page >= data.totalPages}
                  onClick={() =>
                    setPage((p) => Math.min(data.totalPages, p + 1))
                  }
                >
                  Berikutnya
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const actionClass = "h-auto min-h-11 gap-1.5 whitespace-normal rounded-xl px-2 py-2 text-center text-xs leading-4 has-[>svg]:px-2 sm:text-sm";
const tabClass = "h-auto min-h-12 min-w-0 flex-col gap-1 whitespace-normal px-0 text-[11px] leading-4 sm:min-h-10 sm:flex-row sm:gap-2 sm:text-sm";

export function AbsensiManager({
  currentUserId,
  initialClockStatus,
  initialWorkDate,
  canManageConfig = false,
  canManageAttendanceGroups = false,
  canViewAllReport = false,
  canReadReports = false,
  canViewOtherLocation = false,
  canRequestCorrection = false,
  canApproveCorrection = false,
  canManageCorrection = false,
}: {
  currentUserId: string;
  initialClockStatus: TodayClockStatus | null;
  initialWorkDate?: string | null;
  canManageConfig?: boolean;
  canManageAttendanceGroups?: boolean;
  canViewAllReport?: boolean;
  canReadReports?: boolean;
  canViewOtherLocation?: boolean;
  canRequestCorrection?: boolean;
  canApproveCorrection?: boolean;
  canManageCorrection?: boolean;
}) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [focusedWorkDate, setFocusedWorkDate] = useState<string | null>(() =>
    normalizeWorkDate(initialWorkDate),
  );
  const [activeTab, setActiveTab] = useState("effective");

  useEffect(() => {
    const normalized = normalizeWorkDate(initialWorkDate);
    setFocusedWorkDate(normalized);
    // F4.2-REV-03: perubahan URL dengan work date membuka tab Rekap agar baris
    // tujuan benar-benar dirender, meski pengguna sedang di tab lain.
    if (normalized) setActiveTab("effective");
  }, [initialWorkDate]);

  return (
    <div className="space-y-4">
      <ClockInOutCard
        initialStatus={initialClockStatus}
        onSuccess={() => setRefreshKey((key) => key + 1)}
      />

      {(canRequestCorrection || canApproveCorrection || canManageCorrection ||
        canManageAttendanceGroups || (canManageConfig && initialClockStatus)) && (
        <div role="group" aria-label="Tindakan absensi" className="flex flex-wrap gap-2 [&>*]:min-w-0 [&>*]:flex-[1_1_46%] lg:[&>*]:flex-[1_1_0%]">
          {canRequestCorrection && (
            <Button asChild size="sm" variant="outline" className={actionClass}>
              <Link href="/absensi/koreksi/baru">
                <CalendarClock className="size-4" />
                Ajukan Koreksi
              </Link>
            </Button>
          )}
          {(canRequestCorrection || canApproveCorrection || canManageCorrection) && (
            <Button asChild size="sm" variant="outline" className={actionClass}>
              <Link href="/absensi/koreksi">
                <ClipboardList className="size-4" />
                Daftar Koreksi
              </Link>
            </Button>
          )}
          {canManageAttendanceGroups && (
            <Button asChild size="sm" variant="default" className={actionClass}>
              <Link href="/absensi/kelola">
                <SlidersHorizontal className="size-4" />
                Kelola Absensi
              </Link>
            </Button>
          )}
          {canManageConfig && initialClockStatus && (
            <AbsensiConfigDialog
              config={initialClockStatus.config}
              onSaved={() => setRefreshKey((key) => key + 1)}
            />
          )}
        </div>
      )}

      {canReadReports && <Button asChild variant="outline" className="min-h-11 w-full rounded-xl">
        <Link href="/absensi/laporan"><BarChart3 className="size-4" />Laporan Absensi</Link>
      </Button>}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList aria-label="Tampilan absensi" className="grid w-full grid-cols-4 gap-1 !h-auto p-1">
          <TabsTrigger value="effective" className={tabClass} aria-label="Rekap Efektif">
            <UserCheck className="size-4" />
            <span className="sm:hidden">Efektif</span>
            <span className="hidden sm:inline">Rekap Efektif</span>
          </TabsTrigger>
          <TabsTrigger value="table" className={tabClass} aria-label="Rekap Raw">
            <Clock className="size-4" />
            <span className="sm:hidden">Raw</span>
            <span className="hidden sm:inline">Rekap Raw</span>
          </TabsTrigger>
          <TabsTrigger value="calendar" className={tabClass} aria-label="Kalender">
            <Calendar className="size-4" />
            Kalender
          </TabsTrigger>
          <TabsTrigger value="stats" className={tabClass} aria-label="Statistik">
            <BarChart3 className="size-4" />
            Statistik
          </TabsTrigger>
        </TabsList>

        <TabsContent value="effective">
          <EffectiveAttendancePanel
            canViewAllReport={canViewAllReport}
            refreshKey={refreshKey}
            focusedWorkDate={focusedWorkDate}
          />
        </TabsContent>

        <TabsContent value="table">
          <AbsensiCalendar
            viewMode="table"
            refreshKey={refreshKey}
            currentUserId={currentUserId}
            canViewOtherLocation={canViewOtherLocation}
          />
        </TabsContent>

        <TabsContent value="calendar">
          <AbsensiCalendar viewMode="calendar" refreshKey={refreshKey} />
        </TabsContent>

        <TabsContent value="stats">
          <AbsensiStats refreshKey={refreshKey} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
