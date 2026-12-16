"use client";

import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { RefreshCw, Zap, CheckCircle2, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  generateSaldoTahunan,
  getSaldoStatusTahun,
  syncSaldoKaryawanBaru,
  type SaldoStatusTahun,
} from "@/server/actions/saldoCuti";

interface GenerateSaldoFormProps {
  tahun?: number;
  onYearChange?: (tahun: number) => void;
  showYearInput?: boolean;
}

export function GenerateSaldoForm({
  tahun: controlledTahun,
  onYearChange,
  showYearInput = true,
}: GenerateSaldoFormProps) {
  const currentYear = new Date().getFullYear();
  const [internalTahun, setInternalTahun] = useState(currentYear);
  const tahun = controlledTahun ?? internalTahun;
  const setTahun = (next: number) => {
    setInternalTahun(next);
    onYearChange?.(next);
  };
  const [status, setStatus] = useState<SaldoStatusTahun | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await getSaldoStatusTahun(tahun);
      setStatus(res);
    } catch {
      setStatus(null);
    } finally {
      setLoadingStatus(false);
    }
  }, [tahun]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  const handleGenerate = async () => {
    setSubmitting(true);
    try {
      const res = await generateSaldoTahunan({ tahun });
      if (res.ok) {
        toast.success(
          `Saldo cuti tahun ${tahun} berhasil di-generate untuk ${res.data.jumlahKaryawan} karyawan.`,
        );
        setConfirmOpen(false);
        fetchStatus();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error("Gagal generate saldo.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncBaru = async () => {
    setSyncing(true);
    try {
      const res = await syncSaldoKaryawanBaru({ tahun });
      if (res.ok) {
        toast.success(res.data.pesan);
        fetchStatus();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error("Gagal menyinkronkan saldo karyawan baru.");
    } finally {
      setSyncing(false);
    }
  };

  const isYearAllowed = tahun >= currentYear && tahun <= currentYear + 1;
  const canSyncNewEmployees =
    isYearAllowed && Boolean(status?.sudahGenerateAwal) && !loadingStatus;
  const hasNewEmployeesToSync =
    Boolean(status?.sudahGenerateAwal) && (status?.totalBelumGenerate ?? 0) > 0;

  return (
    <>
      <Card className="h-full">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>Generate & Sync Saldo Tahunan</CardTitle>
              <CardDescription className="mt-1">
                Jalankan setelah kuota pada Konfigurasi sudah sesuai, atau sinkronkan
                karyawan yang baru bergabung.
              </CardDescription>
            </div>
            {!loadingStatus && status && (
              <Badge
                variant="secondary"
                className={
                  status.sudahGenerateAwal
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                    : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                }
              >
                {status.sudahGenerateAwal ? (
                  <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                ) : (
                  <Clock className="mr-1 h-3.5 w-3.5" />
                )}
                {status.sudahGenerateAwal ? "Sudah Di-generate" : "Belum Di-generate"}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {showYearInput && (
            <div className="space-y-2">
              <Label>Tahun</Label>
              <Input
                type="number"
                min={2020}
                max={2100}
                value={tahun}
                onChange={(e) => setTahun(Number(e.target.value))}
              />
            </div>
          )}

          {/* Ringkasan Status Saldo Tahun Terpilih */}
          <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-border/60 bg-muted/25 p-3 text-center">
            <div>
              <p className="text-[11px] text-muted-foreground">Berhak Mengajukan Cuti</p>
              <p className="mt-0.5 text-lg font-semibold text-foreground">
                {loadingStatus ? "…" : (status?.totalKaryawanAktif ?? 0)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Sudah Punya Saldo</p>
              <p className="mt-0.5 text-lg font-semibold text-emerald-600 dark:text-emerald-400">
                {loadingStatus ? "…" : (status?.totalSudahGenerate ?? 0)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Belum Tercatat</p>
              <p className="mt-0.5 text-lg font-semibold text-amber-600 dark:text-amber-400">
                {loadingStatus ? "…" : (status?.totalBelumGenerate ?? 0)}
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-border/60 bg-muted/30 p-3 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Yang akan dilakukan:</p>
            <ul className="mt-1 list-inside list-disc space-y-1">
              <li>
                <strong>Generate Awal Tahun:</strong> Membuat record saldo cuti tahunan
                & kompensasi untuk karyawan aktif yang berhak mengajukan cuti (sekali per tahun).
              </li>
              <li>
                <strong>Sync Karyawan Baru:</strong> Menambahkan saldo hanya untuk
                karyawan aktif yang berhak mengajukan cuti dan belum tercatat di tahun {tahun} tanpa mengubah
                saldo karyawan yang sudah ada.
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => setConfirmOpen(true)}
              disabled={!isYearAllowed || loadingStatus || Boolean(status?.sudahGenerateAwal) || !status?.totalKaryawanAktif}
            >
              <Zap className="mr-2 h-4 w-4" />
              Generate Saldo Tahun {tahun}
            </Button>
            <Button
              variant={hasNewEmployeesToSync ? "default" : "outline"}
              onClick={handleSyncBaru}
              disabled={!canSyncNewEmployees || syncing}
            >
              <RefreshCw
                className={`mr-2 h-4 w-4 ${syncing ? "animate-spin" : ""}`}
              />
              {syncing
                ? "Menyinkronkan..."
                : hasNewEmployeesToSync
                  ? `Sync Karyawan Baru (${status?.totalBelumGenerate ?? 0})`
                  : "Sync Karyawan Baru"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Konfirmasi Generate Saldo</DialogTitle>
            <DialogDescription>
              Anda akan membuat saldo cuti tahun {tahun} untuk karyawan aktif yang berhak mengajukan cuti.
              Pastikan konfigurasi kuota sudah benar. Jika saldo tahun {tahun} sudah
              pernah di-generate, gunakan tombol &ldquo;Sync Karyawan Baru&rdquo;.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Batal
            </Button>
            <Button onClick={handleGenerate} disabled={submitting}>
              {submitting ? "Memproses..." : "Ya, Generate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
