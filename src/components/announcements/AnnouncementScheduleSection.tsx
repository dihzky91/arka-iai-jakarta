"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Download, Loader2, UserCheck } from "lucide-react";
import { format, parseISO } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  getAnnouncementLinkedScheduleData,
  type AnnouncementLinkedScheduleData,
} from "@/server/actions/announcements";
import {
  exportLinkedAdminJagaPdf,
  exportLinkedPengawasPdf,
} from "@/lib/announcements/schedulePdf";

interface AnnouncementScheduleSectionProps {
  announcementId: string;
  systemLogoUrl?: string | null;
}

function formatTanggalPendek(dateStr: string) {
  try {
    return format(parseISO(dateStr), "EEE, dd MMM yyyy", { locale: localeId });
  } catch {
    return dateStr;
  }
}

function formatWaktu(jamMulai: string | null, jamSelesai: string | null) {
  if (!jamMulai || !jamSelesai) return "-";
  return `${jamMulai} - ${jamSelesai}`;
}

export function AnnouncementScheduleSection({
  announcementId,
  systemLogoUrl = null,
}: AnnouncementScheduleSectionProps) {
  const [data, setData] = useState<AnnouncementLinkedScheduleData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [onlyMine, setOnlyMine] = useState(false);
  const [exporting, setExporting] = useState<"pengawas" | "admin_jaga" | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setOnlyMine(false);

    getAnnouncementLinkedScheduleData(announcementId)
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          setError(res.error);
          setData(null);
        } else {
          setData(res.data);
        }
      })
      .catch(() => {
        if (!active) return;
        setError("Gagal memuat data jadwal live.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [announcementId]);

  const myPengawasCount = useMemo(() => {
    if (!data) return 0;
    return data.pengawasRows.filter((row) =>
      row.pengawasList.some((p) => p.userId === data.currentUserId),
    ).length;
  }, [data]);

  const myAdminJagaCount = useMemo(() => {
    if (!data) return 0;
    return data.adminJagaRows.filter((row) => row.userId === data.currentUserId).length;
  }, [data]);

  const totalMyShifts = myPengawasCount + myAdminJagaCount;

  const visiblePengawasRows = useMemo(() => {
    if (!data) return [];
    if (!onlyMine) return data.pengawasRows;
    return data.pengawasRows.filter((row) =>
      row.pengawasList.some((p) => p.userId === data.currentUserId),
    );
  }, [data, onlyMine]);

  const visibleAdminJagaRows = useMemo(() => {
    if (!data) return [];
    if (!onlyMine) return data.adminJagaRows;
    return data.adminJagaRows.filter((row) => row.userId === data.currentUserId);
  }, [data, onlyMine]);

  async function handleExportPengawas() {
    if (!data || data.pengawasRows.length === 0) {
      toast.info("Belum ada data jadwal pengawas ujian untuk diunduh.");
      return;
    }
    try {
      setExporting("pengawas");
      await exportLinkedPengawasPdf(data.pengawasRows, systemLogoUrl);
      toast.success("PDF Jadwal Pengawas Ujian berhasil diunduh.");
    } catch {
      toast.error("Gagal membuat PDF Jadwal Pengawas Ujian.");
    } finally {
      setExporting(null);
    }
  }

  async function handleExportAdminJaga() {
    if (!data || data.adminJagaRows.length === 0) {
      toast.info("Belum ada data jadwal admin jaga untuk diunduh.");
      return;
    }
    try {
      setExporting("admin_jaga");
      await exportLinkedAdminJagaPdf(data.adminJagaRows, systemLogoUrl);
      toast.success("PDF Jadwal Admin Jaga berhasil diunduh.");
    } catch {
      toast.error("Gagal membuat PDF Jadwal Admin Jaga.");
    } finally {
      setExporting(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-border/60 bg-muted/20 p-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Memuat tabel jadwal live dari ARKA...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-border/60 bg-muted/20 p-4 text-sm text-muted-foreground">
        {error ?? "Data jadwal tidak tersedia."}
      </div>
    );
  }

  const { includePengawas, includeAdminJaga } = data.linkedSchedule;
  const hasBoth = includePengawas && includeAdminJaga;
  const defaultTab = includePengawas ? "pengawas" : "admin_jaga";

  const renderPengawasTable = () => (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">
          Menampilkan {visiblePengawasRows.length} sesi ujian (data live dari ARKA)
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleExportPengawas}
          disabled={exporting !== null || data.pengawasRows.length === 0}
          className="h-8 gap-1.5 text-xs"
        >
          {exporting === "pengawas" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          Unduh PDF Pengawas
        </Button>
      </div>

      {visiblePengawasRows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/60 py-6 text-center text-xs text-muted-foreground">
          {onlyMine
            ? "Anda tidak terjadwal sebagai pengawas ujian pada pengumuman ini."
            : "Belum ada jadwal ujian untuk kelas yang ditautkan."}
        </p>
      ) : (
        <div className="max-h-80 overflow-auto rounded-xl border border-border/60 bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-36">Tanggal</TableHead>
                <TableHead className="w-28">Jam</TableHead>
                <TableHead>Kelas</TableHead>
                <TableHead>Mata Ujian</TableHead>
                <TableHead>Pengawas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visiblePengawasRows.map((row) => {
                const isMine = row.pengawasList.some(
                  (p) => p.userId === data.currentUserId,
                );
                return (
                  <TableRow
                    key={row.ujianId}
                    className={isMine ? "bg-primary/10 hover:bg-primary/15" : undefined}
                  >
                    <TableCell className="whitespace-nowrap text-xs font-medium">
                      {formatTanggalPendek(row.tanggalUjian)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs tabular-nums">
                      {formatWaktu(row.jamMulai, row.jamSelesai)}
                    </TableCell>
                    <TableCell className="text-xs font-medium">
                      {row.namaKelas}
                    </TableCell>
                    <TableCell className="text-xs">
                      {row.mataPelajaran.join(" & ") || "-"}
                    </TableCell>
                    <TableCell className="text-xs">
                      {row.pengawasList.length === 0 ? (
                        <span className="text-muted-foreground">-</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {row.pengawasList.map((p) => {
                            const isSelf = p.userId === data.currentUserId;
                            return (
                              <Badge
                                key={p.pengawasId}
                                variant={isSelf ? "default" : "secondary"}
                                className="text-[11px] font-normal"
                              >
                                {p.nama}
                                {isSelf ? " (Anda)" : ""}
                              </Badge>
                            );
                          })}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );

  const renderAdminJagaTable = () => (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">
          Menampilkan {visibleAdminJagaRows.length} penugasan admin jaga (data live dari ARKA)
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleExportAdminJaga}
          disabled={exporting !== null || data.adminJagaRows.length === 0}
          className="h-8 gap-1.5 text-xs"
        >
          {exporting === "admin_jaga" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          Unduh PDF Admin Jaga
        </Button>
      </div>

      {visibleAdminJagaRows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/60 py-6 text-center text-xs text-muted-foreground">
          {onlyMine
            ? "Anda tidak terjadwal sebagai admin jaga pada pengumuman ini."
            : "Belum ada jadwal admin jaga untuk kelas yang ditautkan."}
        </p>
      ) : (
        <div className="max-h-80 overflow-auto rounded-xl border border-border/60 bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-36">Tanggal</TableHead>
                <TableHead className="w-28">Waktu</TableHead>
                <TableHead>Kelas</TableHead>
                <TableHead>Materi</TableHead>
                <TableHead>Admin Jaga</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleAdminJagaRows.map((row) => {
                const isMine = row.userId === data.currentUserId;
                return (
                  <TableRow
                    key={row.id}
                    className={isMine ? "bg-primary/10 hover:bg-primary/15" : undefined}
                  >
                    <TableCell className="whitespace-nowrap text-xs font-medium">
                      {formatTanggalPendek(row.tanggal)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs tabular-nums">
                      {formatWaktu(row.jamMulai, row.jamSelesai)}
                    </TableCell>
                    <TableCell className="text-xs font-medium">
                      {row.namaKelas}
                    </TableCell>
                    <TableCell className="text-xs">{row.materi}</TableCell>
                    <TableCell className="text-xs">
                      <Badge
                        variant={isMine ? "default" : "secondary"}
                        className="text-[11px] font-normal"
                      >
                        {row.namaPengawas}
                        {isMine ? " (Anda)" : ""}
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-3 rounded-2xl border border-primary/20 bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-primary" />
          <p className="text-sm font-semibold text-foreground">
            Jadwal Live ARKA
          </p>
        </div>

        {totalMyShifts > 0 ? (
          <div className="flex items-center gap-2">
            <Badge variant="default" className="gap-1 text-xs">
              <UserCheck className="h-3 w-3" />
              Jadwal Anda: {totalMyShifts} sesi
            </Badge>
            <Button
              type="button"
              size="sm"
              variant={onlyMine ? "default" : "outline"}
              onClick={() => setOnlyMine((prev) => !prev)}
              className="h-7 px-2.5 text-xs"
            >
              {onlyMine ? "Tampilkan Semua" : "Hanya Jadwal Saya"}
            </Button>
          </div>
        ) : null}
      </div>

      {hasBoth ? (
        <Tabs defaultValue={defaultTab} className="space-y-3">
          <TabsList>
            <TabsTrigger value="pengawas">
              Pengawas Ujian ({visiblePengawasRows.length})
            </TabsTrigger>
            <TabsTrigger value="admin_jaga">
              Lembur Admin / Jaga ({visibleAdminJagaRows.length})
            </TabsTrigger>
          </TabsList>
          <TabsContent value="pengawas">{renderPengawasTable()}</TabsContent>
          <TabsContent value="admin_jaga">{renderAdminJagaTable()}</TabsContent>
        </Tabs>
      ) : includePengawas ? (
        renderPengawasTable()
      ) : (
        renderAdminJagaTable()
      )}
    </div>
  );
}
