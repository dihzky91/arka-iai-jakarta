"use client";

import { useState } from "react";
import {
  CheckCircle2,
  XCircle,
  FileDown,
  FileText,
  Paperclip,
  Users,
  Ban,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  cancelPengajuanCuti,
  processCutiApproval,
  type CutiRow,
} from "@/server/actions/cuti";
import {
  formatIsoDateShortId,
  JENIS_CUTI_LABEL,
  STATUS_CUTI_BADGE,
  STATUS_CUTI_LABEL,
} from "@/lib/cuti-utils";
import { CutiApprovalTimeline } from "./CutiApprovalTimeline";
import { PreviewSuratCuti } from "./PreviewSuratCuti";

export function CutiDetailDialog({
  row,
  open,
  onOpenChange,
  onMutated,
}: {
  row: CutiRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMutated: () => void;
}) {
  const [showPreviewSurat, setShowPreviewSurat] = useState(false);
  const [actionMode, setActionMode] = useState<
    "disetujui" | "ditolak" | "batalkan" | null
  >(null);
  const [catatan, setCatatan] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!row) return null;

  const resetAction = () => {
    setActionMode(null);
    setCatatan("");
  };

  const handleConfirmAction = async () => {
    if (!actionMode) return;
    setSubmitting(true);
    try {
      if (actionMode === "batalkan") {
        const res = await cancelPengajuanCuti({
          id: row.id,
          reason: catatan.trim() || undefined,
        });
        if (res.ok) {
          toast.success("Pengajuan cuti berhasil dibatalkan.");
          resetAction();
          onOpenChange(false);
          onMutated();
        } else {
          toast.error(res.error);
        }
      } else {
        const res = await processCutiApproval({
          id: row.id,
          action: actionMode,
          expectedStep: row.currentStep ?? undefined,
          catatan: catatan.trim() || undefined,
        });
        if (res.ok) {
          toast.success(
            actionMode === "disetujui"
              ? res.final
                ? "Cuti disetujui final & disinkronkan ke absensi."
                : "Tahap 1 disetujui dan diteruskan ke approver tahap 2."
              : "Pengajuan cuti ditolak.",
          );
          resetAction();
          onOpenChange(false);
          onMutated();
        } else {
          toast.error(res.error);
        }
      }
    } catch {
      toast.error("Terjadi kesalahan saat memproses aksi.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(val) => {
          if (!val) resetAction();
          onOpenChange(val);
        }}
      >
        <DialogContent className="max-h-[90vh] w-full overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle>Detail Pengajuan Cuti</DialogTitle>
              <Badge className={STATUS_CUTI_BADGE[row.status] ?? ""}>
                {STATUS_CUTI_LABEL[row.status] ?? row.status}
              </Badge>
              {row.approvalCode && (
                <Badge variant="outline" className="font-mono text-xs">
                  {row.approvalCode}
                </Badge>
              )}
            </div>
            <DialogDescription>
              Informasi lengkap pengaju, alur persetujuan, dan lampiran.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            {/* Ringkasan Utama */}
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-border/60 bg-muted/20 p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">Pemohon</p>
                <p className="font-semibold text-foreground">
                  {row.namaUser ?? "-"}
                </p>
                {(row.jabatanUser || row.divisiNama) && (
                  <p className="text-xs text-muted-foreground">
                    {[row.jabatanUser, row.divisiNama].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Jenis & Durasi</p>
                <p className="font-semibold text-foreground">
                  {JENIS_CUTI_LABEL[row.jenisCuti] ?? row.jenisCuti} · {row.jumlahHari} hari kerja
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatIsoDateShortId(row.tanggalMulai)}
                  {row.tanggalMulai !== row.tanggalSelesai &&
                    ` — ${formatIsoDateShortId(row.tanggalSelesai)}`}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-xs text-muted-foreground">Alasan Cuti</p>
                <p className="mt-0.5 whitespace-pre-wrap text-sm text-foreground">
                  {row.alasan ?? "-"}
                </p>
              </div>

              {(row.sisaSaldoTahunanPemohon !== null ||
                row.sisaSaldoKompensasiPemohon !== null) && (
                <div className="flex flex-wrap gap-3 border-t border-border/60 pt-2.5 text-xs text-muted-foreground sm:col-span-2">
                  {row.sisaSaldoTahunanPemohon !== null && (
                    <span>
                      Sisa Cuti Tahunan Pemohon:{" "}
                      <strong className="text-foreground">
                        {row.sisaSaldoTahunanPemohon} hari
                      </strong>
                    </span>
                  )}
                  {row.sisaSaldoKompensasiPemohon !== null && (
                    <span>
                      Sisa Kompensasi:{" "}
                      <strong className="text-foreground">
                        {row.sisaSaldoKompensasiPemohon} hari
                      </strong>
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Delegasi / PIC Pengganti */}
            {row.namaDelegasi && (
              <div className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-card p-3.5">
                <Users className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="text-sm">
                  <p className="text-xs text-muted-foreground">
                    PIC Pengganti / Delegasi Tugas
                  </p>
                  <p className="font-medium text-foreground">{row.namaDelegasi}</p>
                  {row.delegasiCatatan && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {row.delegasiCatatan}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Lampiran */}
            {row.lampiranUrl && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card p-3.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Paperclip className="h-4 w-4 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Lampiran Pendukung</p>
                    <p className="truncate text-sm font-medium text-foreground">
                      {row.lampiranNama ?? "Dokumen Lampiran"}
                    </p>
                  </div>
                </div>
                <Button asChild size="sm" variant="outline">
                  <a
                    href={row.lampiranUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                    Buka
                  </a>
                </Button>
              </div>
            )}

            {/* Alasan Penolakan (jika ditolak) */}
            {row.status === "ditolak" && row.rejectedReason && (
              <div className="rounded-xl border border-red-200 bg-red-50/70 p-3.5 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
                <p className="font-semibold">Alasan Penolakan</p>
                <p className="mt-1">{row.rejectedReason}</p>
              </div>
            )}

            {/* Timeline Approval */}
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-foreground">
                Alur & Jejak Persetujuan
              </h4>
              <CutiApprovalTimeline row={row} />
            </div>

            {/* Inline Confirmation Form untuk Setujui / Tolak / Batalkan */}
            {actionMode && (
              <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
                <Label htmlFor="detail-action-catatan">
                  {actionMode === "ditolak"
                    ? "Alasan Penolakan (wajib)"
                    : actionMode === "batalkan"
                      ? "Alasan Pembatalan (opsional)"
                      : "Catatan Persetujuan (opsional)"}
                </Label>
                <Textarea
                  id="detail-action-catatan"
                  rows={2}
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  placeholder={
                    actionMode === "ditolak"
                      ? "Jelaskan alasan penolakan minimal 3 karakter..."
                      : actionMode === "batalkan"
                        ? "Contoh: Perubahan jadwal kegiatan..."
                        : "Catatan tambahan untuk pemohon atau approver berikutnya..."
                  }
                />
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={resetAction}
                    disabled={submitting}
                  >
                    Batal
                  </Button>
                  <Button
                    size="sm"
                    variant={
                      actionMode === "disetujui" ? "default" : "destructive"
                    }
                    onClick={handleConfirmAction}
                    disabled={
                      submitting ||
                      (actionMode === "ditolak" && catatan.trim().length < 3)
                    }
                  >
                    {submitting
                      ? "Memproses..."
                      : actionMode === "disetujui"
                        ? "Konfirmasi Setujui"
                        : actionMode === "ditolak"
                          ? "Konfirmasi Tolak"
                          : "Konfirmasi Batalkan"}
                  </Button>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowPreviewSurat(true)}
              >
                <FileText className="mr-1.5 h-4 w-4" />
                Preview Surat
              </Button>
              {row.status === "disetujui" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    window.open(`/api/cuti/${row.id}/pdf`, "_blank")
                  }
                >
                  <FileDown className="mr-1.5 h-4 w-4" />
                  Unduh PDF
                </Button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {row.canCancel && !actionMode && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-amber-700 hover:text-amber-800"
                  onClick={() => setActionMode("batalkan")}
                >
                  <Ban className="mr-1.5 h-4 w-4" />
                  Batalkan
                </Button>
              )}
              {row.canApproveNow && !actionMode && (
                <>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setActionMode("ditolak")}
                  >
                    <XCircle className="mr-1.5 h-4 w-4" />
                    Tolak
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => setActionMode("disetujui")}
                  >
                    <CheckCircle2 className="mr-1.5 h-4 w-4" />
                    Setujui
                  </Button>
                </>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Preview Surat */}
      <Dialog open={showPreviewSurat} onOpenChange={setShowPreviewSurat}>
        <DialogContent className="max-h-[92vh] w-full overflow-y-auto p-4 sm:max-w-4xl sm:p-6">
          <DialogHeader>
            <DialogTitle>Preview Surat Cuti</DialogTitle>
            <DialogDescription>
              Pratinjau dokumen pengajuan cuti lengkap dengan rincian saldo dan status persetujuan.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl bg-muted/40 p-3 sm:p-6">
            {showPreviewSurat && <PreviewSuratCuti pengajuanCutiId={row.id} />}
          </div>
          <DialogFooter>
            {row.status === "disetujui" && (
              <Button
                variant="default"
                onClick={() => window.open(`/api/cuti/${row.id}/pdf`, "_blank")}
              >
                <FileDown className="mr-1.5 h-4 w-4" />
                Unduh PDF
              </Button>
            )}
            <Button variant="outline" onClick={() => setShowPreviewSurat(false)}>
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
