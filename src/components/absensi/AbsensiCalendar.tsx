"use client";

import { useState, useEffect, useCallback } from "react";
import {
  format,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  getDay,
  isSameDay,
} from "date-fns";
import { id } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import type { AbsensiRow } from "@/server/actions/absensi";
import { parseIsoDateInJakarta } from "@/lib/utils";
import { AttendanceLocationDetail } from "./AttendanceLocationDetail";

const STATUS_BADGE: Record<string, string> = {
  hadir: "bg-green-100 text-green-800",
  terlambat: "bg-yellow-100 text-yellow-800",
  alpha: "bg-red-100 text-red-800",
  cuti: "bg-blue-100 text-blue-800",
  sakit: "bg-purple-100 text-purple-800",
  izin: "bg-gray-100 text-gray-800",
  dinas_luar: "bg-indigo-100 text-indigo-800",
};

const STATUS_LABEL: Record<string, string> = {
  hadir: "Hadir",
  terlambat: "Terlambat",
  alpha: "Alpha",
  cuti: "Cuti",
  sakit: "Sakit",
  izin: "Izin",
  dinas_luar: "Dinas Luar",
};

export function AbsensiCalendar({
  viewMode = "table",
  userId,
  refreshKey = 0,
  currentUserId,
  canViewOtherLocation = false,
}: {
  viewMode?: "table" | "calendar";
  userId?: string;
  refreshKey?: number;
  currentUserId?: string;
  canViewOtherLocation?: boolean;
}) {
  const [month, setMonth] = useState(new Date());
  const [data, setData] = useState<AbsensiRow[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const from = format(startOfMonth(month), "yyyy-MM-dd");
      const to = format(endOfMonth(month), "yyyy-MM-dd");
      const params = new URLSearchParams({
        tanggalMulai: from,
        tanggalSelesai: to,
        pageSize: "500",
      });
      if (userId) params.set("userId", userId);

      const response = await fetch(`/api/absensi?${params.toString()}`);
      const res = (await response.json()) as
        | { ok: true; data: { rows: AbsensiRow[] } }
        | { ok: false; error: string };

      setData(response.ok && res.ok ? res.data.rows : []);
    } finally {
      setLoading(false);
    }
  }, [month, userId, refreshKey]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const days = eachDayOfInterval({
    start: startOfMonth(month),
    end: endOfMonth(month),
  });

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (viewMode === "calendar") {
    const startOffset = getDay(startOfMonth(month));

    return (
      <div>
        <div className="mb-4 flex items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1))
            }
          >
            &larr; <span className="ml-1 hidden sm:inline">Sebelumnya</span>
          </Button>
          <span className="text-sm font-semibold capitalize sm:text-base">
            {format(month, "MMMM yyyy", { locale: id })}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1))
            }
          >
            <span className="mr-1 hidden sm:inline">Berikutnya</span> &rarr;
          </Button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-xs sm:text-sm">
          {["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"].map((d) => (
            <div
              key={d}
              className="py-1.5 font-medium text-muted-foreground sm:py-2"
            >
              {d}
            </div>
          ))}
          {Array.from({ length: startOffset }).map((_, idx) => (
            <div key={`empty-${idx}`} className="min-h-[52px] sm:min-h-[60px]" />
          ))}
          {days.map((day) => {
            const absen = data.find((r) =>
              isSameDay(parseIsoDateInJakarta(r.tanggal), day),
            );
            const isToday = isSameDay(day, new Date());

            return (
              <div
                key={day.toISOString()}
                className={`min-h-[52px] rounded-lg border p-1 transition-colors hover:bg-muted/35 sm:min-h-[60px] sm:p-2 ${
                  isToday ? "border-primary bg-primary/5" : "border-border/60"
                }`}
              >
                <div className="mb-1 text-[11px] font-medium sm:text-xs">
                  {format(day, "d")}
                </div>
                {absen && (
                  <Badge
                    className={`max-w-full truncate px-1 py-0 text-[9px] sm:text-[10px] ${
                      STATUS_BADGE[absen.status] ?? ""
                    }`}
                  >
                    {STATUS_LABEL[absen.status] ?? absen.status}
                  </Badge>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1))
            }
          >
            &larr;
          </Button>
          <span className="self-center text-sm font-semibold capitalize sm:text-base">
            {format(month, "MMMM yyyy", { locale: id })}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1))
            }
          >
            &rarr;
          </Button>
        </div>
      </div>

      {/* Mobile Card List */}
      <div className="space-y-2.5 md:hidden">
        {data.length === 0 ? (
          <div className="rounded-xl border border-border/60 bg-card p-6">
            <EmptyState
              icon={CalendarDays}
              title="Belum ada data absensi"
              description="Data absensi bulan ini akan tampil setelah karyawan melakukan Clock In/Out."
            />
          </div>
        ) : (
          data.map((row) => (
            <div
              key={row.id}
              className="space-y-2 rounded-xl border border-border/60 bg-card p-3.5 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">
                    {row.namaUser ?? row.dingtalkNama ?? "-"}
                  </p>
                  <p className="text-xs text-muted-foreground">{row.tanggal}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  {row.modeKerja && (
                    <Badge variant="outline" className="text-[10px] uppercase">
                      {row.modeKerja.replace("_", " ")}
                    </Badge>
                  )}
                  <Badge className={STATUS_BADGE[row.status] ?? ""}>
                    {STATUS_LABEL[row.status] ?? row.status}
                  </Badge>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 px-2.5 py-2 text-xs">
                <div>
                  <span className="block text-muted-foreground">Masuk</span>
                  <span className="font-semibold tabular-nums">
                    {row.jamMasuk ? format(new Date(row.jamMasuk), "HH:mm") : "-"}
                  </span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Pulang</span>
                  <span className="font-semibold tabular-nums">
                    {row.jamPulang ? format(new Date(row.jamPulang), "HH:mm") : "-"}
                  </span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Terlambat</span>
                  <span className="font-semibold">
                    {row.keterlambatanMenit ? `${row.keterlambatanMenit} mnt` : "-"}
                  </span>
                </div>
              </div>
              {(canViewOtherLocation || row.userId === currentUserId) && (
                <AttendanceLocationDetail recordId={row.id} date={row.tanggal} />
              )}
            </div>
          ))
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-x-auto rounded-xl border border-border/60 bg-card shadow-sm md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tanggal</TableHead>
              <TableHead>Nama</TableHead>
              <TableHead>Mode</TableHead>
              <TableHead>Jam Masuk</TableHead>
              <TableHead>Jam Pulang</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Keterlambatan</TableHead>
              <TableHead>Lokasi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="p-6">
                  <EmptyState
                    icon={CalendarDays}
                    title="Belum ada data absensi"
                    description="Data absensi bulan ini akan tampil setelah karyawan melakukan Clock In/Out."
                  />
                </TableCell>
              </TableRow>
            ) : (
              data.map((row) => (
                <TableRow
                  key={row.id}
                  className="transition-colors hover:bg-muted/40"
                >
                  <TableCell className="whitespace-nowrap">
                    {row.tanggal}
                  </TableCell>
                  <TableCell>
                    {row.namaUser ?? row.dingtalkNama ?? "-"}
                    {!row.userId && (
                      <span className="ml-1 text-xs text-muted-foreground">
                        (DingTalk)
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-[10px] uppercase">
                      {(row.modeKerja ?? "wfo").replace("_", " ")}
                    </Badge>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {row.jamMasuk
                      ? format(new Date(row.jamMasuk), "HH:mm")
                      : "-"}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {row.jamPulang
                      ? format(new Date(row.jamPulang), "HH:mm")
                      : "-"}
                  </TableCell>
                  <TableCell>
                    <Badge className={STATUS_BADGE[row.status] ?? ""}>
                      {STATUS_LABEL[row.status] ?? row.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {row.keterlambatanMenit
                      ? `${row.keterlambatanMenit} mnt`
                      : "-"}
                  </TableCell>
                  <TableCell>
                    {(canViewOtherLocation || row.userId === currentUserId) && (
                      <AttendanceLocationDetail recordId={row.id} date={row.tanggal} />
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
