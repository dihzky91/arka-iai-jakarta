"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarPlus, ExternalLink, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  previewKelasUjianFromPelatihan,
  createKelasUjianFromPelatihan,
  type PreviewData,
  type KelasUjianLinked,
} from "@/server/actions/jadwal-otomatis/integrasi";
import { APP_TIME_ZONE, parseIsoDateInJakarta } from "@/lib/utils";

interface JadwalUjianIntegrasiProps {
  kelasId: string;
  canManage: boolean;
  linkedKelasUjian: KelasUjianLinked | null;
  hasExamSessions: boolean;
  unscheduledExamSessions?: number;
}

function formatDate(dateStr: string) {
  const date = parseIsoDateInJakarta(dateStr);
  return date.toLocaleDateString("id-ID", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: APP_TIME_ZONE,
  });
}

export function JadwalUjianIntegrasi({
  kelasId,
  canManage,
  linkedKelasUjian,
  hasExamSessions,
  unscheduledExamSessions = 0,
}: JadwalUjianIntegrasiProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selectedSessionIds, setSelectedSessionIds] = useState<Set<string>>(
    new Set(),
  );

  function handleBuatJadwal() {
    setLoadingPreview(true);
    setDialogOpen(true);

    previewKelasUjianFromPelatihan(kelasId)
      .then((data) => {
        setPreview(data);
        setSelectedSessionIds(
          new Set(
            data.jadwalList
              .filter((jadwal) => !jadwal.alreadyScheduled)
              .map((jadwal) => jadwal.sessionId),
          ),
        );
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : "Gagal memuat data preview.");
        setDialogOpen(false);
      })
      .finally(() => {
        setLoadingPreview(false);
      });
  }

  function toggleSession(sessionId: string) {
    setSelectedSessionIds((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) next.delete(sessionId);
      else next.add(sessionId);
      return next;
    });
  }

  function handleConfirm() {
    if (!preview || selectedSessionIds.size === 0) return;

    setCreating(true);

    startTransition(async () => {
      const result = await createKelasUjianFromPelatihan(
        kelasId,
        Array.from(selectedSessionIds),
      );
      setCreating(false);

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      toast.success(
        `${result.data.jadwalUjianCount} jadwal ujian berhasil dibuat.`,
      );
      setDialogOpen(false);
      setPreview(null);
      setSelectedSessionIds(new Set());
      router.refresh();
    });
  }

  return (
    <>
      <Card className="rounded-[24px]">
        <CardHeader className="border-b border-border">
          <div className="flex items-center justify-between">
            <CardTitle>Jadwal Ujian</CardTitle>
            {linkedKelasUjian && (
              <Badge variant="success">
                Terhubung
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="pt-6">
          {linkedKelasUjian ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Kelas</p>
                  <p className="font-medium">{linkedKelasUjian.namaKelas}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Jadwal Ujian</p>
                  <p className="font-medium">{linkedKelasUjian.jumlahUjian} terdaftar</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" asChild>
                  <Link
                    href={`/jadwal-ujian?kelas=${encodeURIComponent(linkedKelasUjian.namaKelas)}`}
                  >
                    <ExternalLink className="h-4 w-4 mr-1" />
                    Lihat Jadwal Ujian
                  </Link>
                </Button>
                {canManage && unscheduledExamSessions > 0 && (
                  <Button onClick={handleBuatJadwal} disabled={isPending}>
                    <CalendarPlus className="h-4 w-4 mr-1" />
                    Tambah {unscheduledExamSessions} Sesi Ujian
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {hasExamSessions
                  ? "Kelas ini belum memiliki jadwal ujian."
                  : "Kelas ini belum memiliki sesi ujian. Generate jadwal terlebih dahulu."}
              </p>
              {canManage && hasExamSessions && (
                <Button onClick={handleBuatJadwal} disabled={isPending}>
                  <CalendarPlus className="h-4 w-4 mr-1" />
                  Buat Jadwal Ujian
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open && !creating) { setDialogOpen(false); setPreview(null); setSelectedSessionIds(new Set()); } }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Buat Jadwal Ujian</DialogTitle>
            <DialogDescription>
              Data yang akan dibuat berdasarkan jadwal otomatis kelas ini.
            </DialogDescription>
          </DialogHeader>

          {loadingPreview ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              <span className="ml-2 text-sm text-muted-foreground">Memuat data...</span>
            </div>
          ) : preview ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-muted-foreground">Nama Kelas</p>
                  <p className="font-medium">{preview.namaKelas}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Program</p>
                  <p className="font-medium">{preview.program}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Tipe</p>
                  <p className="font-medium">{preview.tipe}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Mode</p>
                  <p className="font-medium">{preview.mode}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Lokasi</p>
                  <p className="font-medium">{preview.lokasi ?? "-"}</p>
                </div>
              </div>

              <div>
                <p className="text-sm text-muted-foreground mb-2">
                  Pilih sesi ujian ({selectedSessionIds.size} dipilih):
                </p>
                <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-md border p-2">
                  {preview.jadwalList.map((jadwal) => {
                    const checked = selectedSessionIds.has(jadwal.sessionId);
                    return (
                      <label
                        key={jadwal.sessionId}
                        className={`flex items-start gap-2 rounded-md px-2 py-1.5 text-sm ${
                          jadwal.alreadyScheduled
                            ? "cursor-not-allowed text-muted-foreground"
                            : "cursor-pointer hover:bg-muted/50"
                        }`}
                      >
                        <Checkbox
                          checked={checked}
                          disabled={jadwal.alreadyScheduled}
                          onCheckedChange={() => toggleSession(jadwal.sessionId)}
                          className="mt-0.5"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block">
                            {formatDate(jadwal.tanggalUjian)} ·{" "}
                            {jadwal.jamMulai}–{jadwal.jamSelesai}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {jadwal.mataPelajaran.join(", ")}
                            {jadwal.alreadyScheduled && " · sudah punya jadwal"}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                Pengawas belum ditugaskan. Assign setelah ini.
              </p>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => { setDialogOpen(false); setPreview(null); setSelectedSessionIds(new Set()); }}
              disabled={creating}
            >
              Batal
            </Button>
            <Button
              onClick={handleConfirm}
              disabled={
                !preview || creating || selectedSessionIds.size === 0
              }
            >
              {creating ? "Membuat..." : "Buat Jadwal Ujian"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
