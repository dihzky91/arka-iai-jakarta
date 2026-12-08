"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  XCircle,
  Eye,
  Paperclip,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  listPengajuanCuti,
  processCutiApproval,
  type CutiRow,
} from "@/server/actions/cuti";
import { formatIsoDateShortId, JENIS_CUTI_LABEL } from "@/lib/cuti-utils";
import { APP_TIME_ZONE } from "@/lib/utils";
import { CutiApprovalCompact } from "./CutiApprovalTimeline";
import { CutiDetailDialog } from "./CutiDetailDialog";

export function CutiApproval({
  refreshKey = 0,
  highlightId,
  onProcessed,
}: {
  refreshKey?: number;
  highlightId?: string | null;
  onProcessed?: () => void;
}) {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [selectedAction, setSelectedAction] = useState<{
    row: CutiRow;
    action: "disetujui" | "ditolak";
  } | null>(null);
  const [detailRow, setDetailRow] = useState<CutiRow | null>(null);
  const [catatan, setCatatan] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [data, setData] = useState<{
    rows: CutiRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listPengajuanCuti({
        scope: "pending_my_approval",
        page,
        pageSize: 20,
      });
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshKey]);

  // Auto-open detail jika datang dari notifikasi ?highlight=...
  useEffect(() => {
    if (!highlightId || !data?.rows) return;
    const match = data.rows.find((r) => r.id === highlightId);
    if (match) setDetailRow(match);
  }, [highlightId, data?.rows]);

  const handleApproveReject = async () => {
    if (!selectedAction) return;
    setSubmitting(true);

    try {
      const res = await processCutiApproval({
        id: selectedAction.row.id,
        action: selectedAction.action,
        expectedStep: selectedAction.row.currentStep ?? undefined,
        catatan: catatan.trim() || undefined,
      });

      if (res.ok) {
        toast.success(
          selectedAction.action === "disetujui"
            ? res.final
              ? "Cuti disetujui final & disinkronkan ke absensi."
              : "Tahap 1 disetujui dan diteruskan ke approver tahap 2."
            : "Pengajuan cuti ditolak.",
        );
        setSelectedAction(null);
        setCatatan("");
        fetchData();
        onProcessed?.();
        router.refresh();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error("Gagal memproses persetujuan cuti.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="border-b border-border/60">
          <CardTitle>Perlu Persetujuan Saya</CardTitle>
          <CardDescription>
            Antrean pengajuan cuti yang saat ini menunggu giliran persetujuan Anda.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : !data || data.rows.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="Tidak ada antrean persetujuan"
              description="Semua pengajuan cuti yang ditujukan kepada Anda sudah diproses."
            />
          ) : (
            <div className="space-y-4">
              {/* Mobile Card View */}
              <div className="space-y-3 md:hidden">
                {data.rows.map((row) => (
                  <div
                    key={row.id}
                    className="space-y-2.5 rounded-xl border border-border/60 bg-card p-3.5 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-foreground">
                          {row.namaUser ?? "-"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {[row.jabatanUser, row.divisiNama]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <Badge variant="secondary">
                        Tahap {row.currentStep}/{row.totalSteps}
                      </Badge>
                    </div>
                    <div className="text-xs">
                      <p className="font-medium text-foreground">
                        {JENIS_CUTI_LABEL[row.jenisCuti] ?? row.jenisCuti} ·{" "}
                        {row.jumlahHari} hari kerja
                      </p>
                      <p className="text-muted-foreground">
                        {formatIsoDateShortId(row.tanggalMulai)}
                        {row.tanggalMulai !== row.tanggalSelesai &&
                          ` — ${formatIsoDateShortId(row.tanggalSelesai)}`}
                      </p>
                    </div>
                    {row.alasan && (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {row.alasan}
                      </p>
                    )}
                    <CutiApprovalCompact row={row} />
                    <div className="flex gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        onClick={() => setDetailRow(row)}
                      >
                        <Eye className="mr-1 h-3.5 w-3.5" />
                        Detail
                      </Button>
                      <Button
                        size="sm"
                        className="flex-1"
                        onClick={() =>
                          setSelectedAction({ row, action: "disetujui" })
                        }
                      >
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                        Setujui
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="flex-1"
                        onClick={() =>
                          setSelectedAction({ row, action: "ditolak" })
                        }
                      >
                        <XCircle className="mr-1 h-3.5 w-3.5" />
                        Tolak
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden overflow-x-auto rounded-xl border border-border/60 bg-card shadow-sm md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Pemohon</TableHead>
                      <TableHead>Jenis & Tanggal</TableHead>
                      <TableHead>Alasan & Info</TableHead>
                      <TableHead>Alur Approval</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.rows.map((row) => (
                      <TableRow
                        key={row.id}
                        className={`transition-colors hover:bg-muted/40 ${
                          highlightId === row.id ? "bg-primary/5" : ""
                        }`}
                      >
                        <TableCell>
                          <p className="font-medium text-foreground">
                            {row.namaUser ?? "-"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {[row.divisiNama, row.jabatanUser]
                              .filter(Boolean)
                              .join(" · ") || "-"}
                          </p>
                          {row.sisaSaldoTahunanPemohon !== null && (
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Sisa tahunan: {row.sisaSaldoTahunanPemohon} hr
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium">
                              {JENIS_CUTI_LABEL[row.jenisCuti] ?? row.jenisCuti}
                            </span>
                            <Badge variant="outline" className="text-[11px]">
                              {row.jumlahHari} hr kerja
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {formatIsoDateShortId(row.tanggalMulai)}
                            {row.tanggalMulai !== row.tanggalSelesai &&
                              ` — ${formatIsoDateShortId(row.tanggalSelesai)}`}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Diajukan:{" "}
                            {row.createdAt
                              ? new Date(row.createdAt).toLocaleDateString(
                                  "id-ID",
                                  { timeZone: APP_TIME_ZONE },
                                )
                              : "-"}
                          </p>
                        </TableCell>
                        <TableCell className="max-w-[240px]">
                          <p className="line-clamp-2 text-sm">
                            {row.alasan ?? "-"}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                            {row.namaDelegasi && (
                              <span className="inline-flex items-center gap-1">
                                <Users className="h-3 w-3" />
                                PIC: {row.namaDelegasi}
                              </span>
                            )}
                            {row.lampiranUrl && (
                              <a
                                href={row.lampiranUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-primary hover:underline"
                              >
                                <Paperclip className="h-3 w-3" />
                                Lampiran
                              </a>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <CutiApprovalCompact row={row} />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDetailRow(row)}
                            >
                              <Eye className="mr-1 h-3.5 w-3.5" />
                              Detail
                            </Button>
                            <Button
                              size="sm"
                              onClick={() =>
                                setSelectedAction({ row, action: "disetujui" })
                              }
                            >
                              <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                              Setujui
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() =>
                                setSelectedAction({ row, action: "ditolak" })
                              }
                            >
                              <XCircle className="mr-1 h-3.5 w-3.5" />
                              Tolak
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {data.totalPages > 1 && (
                <div className="flex justify-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    &larr; Sebelumnya
                  </Button>
                  <span className="self-center text-sm text-muted-foreground">
                    Halaman {page} dari {data.totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= data.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Berikutnya &rarr;
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Dialog Konfirmasi Setujui / Tolak */}
      <Dialog
        open={Boolean(selectedAction)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedAction(null);
            setCatatan("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {selectedAction?.action === "disetujui"
                ? "Konfirmasi Persetujuan Cuti"
                : "Konfirmasi Penolakan Cuti"}
            </DialogTitle>
            <DialogDescription>
              {selectedAction && (
                <>
                  <strong>{selectedAction.row.namaUser}</strong> —{" "}
                  {JENIS_CUTI_LABEL[selectedAction.row.jenisCuti] ??
                    selectedAction.row.jenisCuti}{" "}
                  ({selectedAction.row.jumlahHari} hari kerja,{" "}
                  {formatIsoDateShortId(selectedAction.row.tanggalMulai)}
                  {selectedAction.row.tanggalMulai !==
                    selectedAction.row.tanggalSelesai &&
                    ` – ${formatIsoDateShortId(selectedAction.row.tanggalSelesai)}`}
                  ).
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="approval-catatan">
              {selectedAction?.action === "ditolak"
                ? "Alasan Penolakan (wajib) *"
                : "Catatan Persetujuan (opsional)"}
            </Label>
            <Textarea
              id="approval-catatan"
              placeholder={
                selectedAction?.action === "ditolak"
                  ? "Jelaskan alasan penolakan minimal 3 karakter..."
                  : "Catatan opsional..."
              }
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              rows={3}
            />
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setSelectedAction(null);
                setCatatan("");
              }}
              disabled={submitting}
            >
              Batal
            </Button>
            <Button
              variant={
                selectedAction?.action === "disetujui"
                  ? "default"
                  : "destructive"
              }
              onClick={handleApproveReject}
              disabled={
                submitting ||
                (selectedAction?.action === "ditolak" &&
                  catatan.trim().length < 3)
              }
            >
              {submitting
                ? "Memproses..."
                : selectedAction?.action === "disetujui"
                  ? "Setujui"
                  : "Tolak"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Detail */}
      <CutiDetailDialog
        row={detailRow}
        open={Boolean(detailRow)}
        onOpenChange={(open) => {
          if (!open) setDetailRow(null);
        }}
        onMutated={() => {
          fetchData();
          onProcessed?.();
        }}
      />
    </div>
  );
}
