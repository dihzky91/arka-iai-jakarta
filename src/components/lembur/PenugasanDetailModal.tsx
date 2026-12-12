"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  MapPin,
  Pencil,
  Send,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  hrdRekapPenugasan,
  picForwardToHrd,
  requestKoreksiPenugasan,
  type PenugasanOrgMeta,
  type PenugasanRow,
} from "@/server/actions/penugasan";
import { formatDurationMinutes } from "@/lib/absensi-utils";
import { APP_TIME_ZONE } from "@/lib/utils";
import {
  downloadPenugasanSinglePdf,
  JENIS_PENUGASAN_LABELS,
  STATUS_PENUGASAN_LABELS,
} from "./penugasan-export";

function formatWibTime(value: Date | string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

const AKSI_LABELS: Record<string, string> = {
  diajukan: "Mengajukan penugasan",
  dikoreksi_ulang: "Mengoreksi & mengajukan ulang",
  minta_koreksi: "Meminta koreksi",
  diteruskan_hrd: "Memverifikasi & meneruskan ke HRD",
  direkap_hrd: "Menyetujui & merekap (HRD)",
  dibatalkan: "Membatalkan pengajuan",
  pic_dialihkan: "Mengalihkan PIC",
};

interface PenugasanDetailModalProps {
  row: PenugasanRow | null;
  onClose: () => void;
  org: PenugasanOrgMeta;
  currentUserId: string;
  isHrd: boolean;
  isSuperAdmin: boolean;
  onEditKoreksi: (row: PenugasanRow) => void;
  onActionSuccess: () => Promise<void>;
}

export function PenugasanDetailModal({
  row,
  onClose,
  org,
  currentUserId,
  isHrd,
  isSuperAdmin,
  onEditKoreksi,
  onActionSuccess,
}: PenugasanDetailModalProps) {
  const [mode, setMode] = useState<"view" | "koreksi" | "approve">("view");
  const [catatan, setCatatan] = useState("");
  const [busy, setBusy] = useState(false);

  if (!row) return null;

  const canPicAct =
    row.status === "menunggu_pic" &&
    (row.picUserId === currentUserId || isSuperAdmin);
  const canHrdAct = row.status === "menunggu_hrd" && (isHrd || isSuperAdmin);
  const canOwnerResubmit =
    row.status === "perlu_koreksi" && row.userId === currentUserId;

  const handleClose = () => {
    setMode("view");
    setCatatan("");
    onClose();
  };

  const handleConfirmApprove = async () => {
    setBusy(true);
    try {
      const res = canPicAct
        ? await picForwardToHrd(row.id, catatan)
        : await hrdRekapPenugasan(row.id, catatan);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        canPicAct
          ? "Penugasan berhasil diteruskan ke HRD."
          : "Penugasan disetujui dan masuk rekap HRD.",
      );
      handleClose();
      await onActionSuccess();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmKoreksi = async () => {
    setBusy(true);
    try {
      const res = await requestKoreksiPenugasan(row.id, catatan);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Permintaan koreksi telah dikirim ke pengaju.");
      handleClose();
      await onActionSuccess();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(row)} onOpenChange={(o) => !o && handleClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <span>Detail Penugasan · {row.kode}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => downloadPenugasanSinglePdf(row, org)}
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Download PDF
            </Button>
          </DialogTitle>
          <DialogDescription>
            Preview dokumen penugasan dan riwayat verifikasi PIC → HRD.
          </DialogDescription>
        </DialogHeader>

        {/* Modern Document Preview */}
        <div className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs">
          <div className="bg-slate-900 px-5 py-3.5 text-white">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-300">
                  {org.namaSistem}
                  {org.singkatan ? ` · ${org.singkatan}` : ""}
                </p>
                <p className="text-sm font-semibold">{row.judulKegiatan}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <Badge className="bg-blue-600 text-white hover:bg-blue-600">
                  {JENIS_PENUGASAN_LABELS[row.jenis]}
                </Badge>
                <Badge
                  variant="secondary"
                  className="bg-white/15 text-white hover:bg-white/20"
                >
                  {STATUS_PENUGASAN_LABELS[row.status]}
                </Badge>
              </div>
            </div>
          </div>

          <div className="space-y-4 p-5 text-sm">
            <div className="grid grid-cols-1 gap-3 rounded-xl bg-muted/40 p-3.5 sm:grid-cols-2">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Pengaju
                </p>
                <p className="font-semibold text-foreground">{row.namaUser}</p>
                {row.jabatanUser && (
                  <p className="text-xs text-muted-foreground">
                    {row.jabatanUser}
                  </p>
                )}
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  PIC Verifikator
                </p>
                <p className="font-semibold text-foreground">
                  {row.picReviewedByNama ?? row.picNama ?? "—"}
                </p>
                {row.hrdApprovedByNama && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">
                    Direkap HRD: {row.hrdApprovedByNama}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-primary" />
                <span className="font-medium">{row.tanggal}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-primary" />
                <span className="font-mono">
                  {row.jamMulai} – {row.jamSelesai} WIB
                </span>
                <span className="text-xs text-muted-foreground">
                  ({formatDurationMinutes(row.durasiMenit)})
                </span>
              </div>
              {(row.program || row.namaKelas) && (
                <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
                  {row.program && (
                    <Badge variant="secondary">{row.program}</Badge>
                  )}
                  {row.namaKelas && (
                    <Badge variant="outline">{row.namaKelas}</Badge>
                  )}
                </div>
              )}
              {row.lokasi && (
                <div className="flex items-center gap-2 sm:col-span-2">
                  <MapPin className="h-4 w-4 text-primary" />
                  <span>{row.lokasi}</span>
                </div>
              )}
            </div>

            {row.isTukarJadwal && (
              <div className="rounded-lg border border-amber-300/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <strong>Tukar Jadwal:</strong>{" "}
                {row.penggantiDariNama
                  ? `Menggantikan ${row.penggantiDariNama}`
                  : "Penyesuaian / tukar jadwal"}
              </div>
            )}

            <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs">
              <p className="font-medium text-muted-foreground">Absensi terhubung:</p>
              {row.absensi ? (
                <p className="mt-0.5 tabular-nums text-foreground">
                  Masuk {formatWibTime(row.absensi.jamMasuk)} · Pulang{" "}
                  {formatWibTime(row.absensi.jamPulang)} ·{" "}
                  {row.absensi.modeKerja.replace("_", " ").toUpperCase()} ·{" "}
                  {row.absensi.sumber === "sesi_penugasan"
                    ? "Sesi Penugasan"
                    : "Hadir di Luar Jadwal"}
                </p>
              ) : (
                <p className="mt-0.5 text-muted-foreground">
                  Belum ada Clock In yang memakai penugasan ini.
                </p>
              )}
            </div>

            {row.keterangan && (
              <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs">
                <p className="font-medium text-muted-foreground">Keterangan:</p>
                <p className="mt-0.5 whitespace-pre-wrap text-foreground">
                  {row.keterangan}
                </p>
              </div>
            )}

            {row.status === "perlu_koreksi" && row.koreksiCatatan && (
              <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-xs text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    Catatan Koreksi ({row.koreksiOlehNama ?? "Verifikator"}):
                  </p>
                  <p className="mt-0.5">{row.koreksiCatatan}</p>
                </div>
              </div>
            )}

            {/* Riwayat / Timeline */}
            {row.riwayat.length > 0 && (
              <div className="border-t border-border/60 pt-3">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Riwayat Aktivitas
                </p>
                <ol className="space-y-2 border-l border-border pl-3.5 text-xs">
                  {row.riwayat.map((item, idx) => (
                    <li key={idx} className="relative">
                      <span className="absolute -left-[19px] top-1 h-2 w-2 rounded-full bg-primary" />
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-medium text-foreground">
                          {item.aktorNama} ·{" "}
                          <span className="font-normal text-muted-foreground">
                            {AKSI_LABELS[item.aksi] ?? item.aksi}
                          </span>
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {new Date(item.waktu).toLocaleString("id-ID", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone: APP_TIME_ZONE,
                          })}
                        </span>
                      </div>
                      {item.catatan && (
                        <p className="mt-0.5 text-muted-foreground">
                          &quot;{item.catatan}&quot;
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </div>

        {/* Inline Action Area (Minta Koreksi / Teruskan / Rekap) */}
        {mode === "koreksi" && (
          <div className="space-y-2 rounded-xl border border-red-200 bg-red-50/40 p-3.5 dark:border-red-900 dark:bg-red-950/20">
            <Label htmlFor="koreksi-note" className="text-xs font-semibold">
              Catatan Koreksi untuk Pengaju (Wajib)
            </Label>
            <Textarea
              id="koreksi-note"
              rows={3}
              placeholder="Jelaskan bagian mana yang tidak sesuai dan perlu diperbaiki pengaju..."
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
            />
          </div>
        )}

        {mode === "approve" && (
          <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 dark:border-emerald-900 dark:bg-emerald-950/20">
            <Label htmlFor="approve-note" className="text-xs font-semibold">
              Catatan {canPicAct ? "PIC" : "HRD"} (Opsional)
            </Label>
            <Textarea
              id="approve-note"
              rows={2}
              placeholder="Tambahkan catatan singkat jika diperlukan..."
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
            />
          </div>
        )}

        <DialogFooter className="flex-wrap gap-2">
          {mode !== "view" ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setMode("view");
                  setCatatan("");
                }}
                disabled={busy}
              >
                Batal
              </Button>
              {mode === "koreksi" ? (
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy || catatan.trim().length < 5}
                  onClick={handleConfirmKoreksi}
                >
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Kirim Permintaan Koreksi
                </Button>
              ) : (
                <Button
                  type="button"
                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                  disabled={busy}
                  onClick={handleConfirmApprove}
                >
                  {busy ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                  )}
                  {canPicAct ? "Teruskan ke HRD" : "Setujui & Rekap HRD"}
                </Button>
              )}
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={handleClose}>
                Tutup
              </Button>
              {canOwnerResubmit && (
                <Button
                  type="button"
                  onClick={() => {
                    handleClose();
                    onEditKoreksi(row);
                  }}
                >
                  <Pencil className="mr-2 h-4 w-4" />
                  Koreksi &amp; Ajukan Ulang
                </Button>
              )}
              {(canPicAct || canHrdAct) && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    className="border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800"
                    onClick={() => setMode("koreksi")}
                  >
                    <AlertTriangle className="mr-2 h-4 w-4" />
                    Minta Koreksi
                  </Button>
                  <Button
                    type="button"
                    className="bg-emerald-600 text-white hover:bg-emerald-700"
                    onClick={() => setMode("approve")}
                  >
                    {canPicAct ? (
                      <>
                        <Send className="mr-2 h-4 w-4" />
                        Teruskan ke HRD
                      </>
                    ) : (
                      <>
                        <UserCheck className="mr-2 h-4 w-4" />
                        Setujui &amp; Rekap
                      </>
                    )}
                  </Button>
                </>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
