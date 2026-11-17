"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ClipboardList, ChevronLeft, ChevronRight, Copy, Eye, Loader2, MessageSquareShare, Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  deleteBatch,
  getBatchesForShare,
  listBatches,
  type BatchDetailRow,
  type BatchRow,
  type StaffWhatsappTarget,
} from "@/server/actions/sertifikat/nomor/batches";
import { ShareBatchNumbersDialog } from "@/components/sertifikat/ShareBatchNumbersDialog";
import { ImportHistoricalBatchesDialog } from "@/components/sertifikat/ImportHistoricalBatchesDialog";
import type { CertificateProgramRow } from "@/server/actions/sertifikat/nomor/programs";
import type { CertificateClassTypeRow } from "@/server/actions/sertifikat/nomor/classTypes";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatTanggal(d: Date | string) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(d));
}

function StatusBadge({ status }: { status: BatchRow["status"] }) {
  const map: Record<BatchRow["status"], { label: string; className: string }> = {
    active: {
      label: "Aktif",
      className: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/30 dark:text-emerald-300",
    },
    revised: {
      label: "Direvisi",
      className: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-300",
    },
    cancelled: {
      label: "Dibatalkan",
      className: "border-red-200 bg-red-50 text-red-700 dark:border-red-900/70 dark:bg-red-950/30 dark:text-red-300",
    },
  };
  const { label, className } = map[status];
  return (
    <Badge variant="outline" className={className}>
      {label}
    </Badge>
  );
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface BatchTableProps {
  initialBatches: BatchRow[];
  programs: CertificateProgramRow[];
  classTypes: CertificateClassTypeRow[];
  staffTargets?: StaffWhatsappTarget[];
  canDelete?: boolean;
}

// ─── Komponen ─────────────────────────────────────────────────────────────────

export function BatchTable({
  initialBatches,
  programs,
  classTypes,
  staffTargets = [],
  canDelete = false,
}: BatchTableProps) {
  const router = useRouter();
  const [batches, setBatches] = useState<BatchRow[]>(initialBatches);
  const [programId, setProgramId]     = useState("");
  const [classTypeId, setClassTypeId] = useState("");
  const [status, setStatus]           = useState<BatchRow["status"] | "">("");
  const [angkatan, setAngkatan]       = useState("");
  const [search, setSearch]           = useState("");
  const [page, setPage]               = useState(1);
  const [pageSize, setPageSize]       = useState(15);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [shareBatches, setShareBatches] = useState<BatchDetailRow[]>([]);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BatchRow | null>(null);
  const [isPending, startTransition]  = useTransition();
  const [isShareLoading, startShareTransition] = useTransition();

  const hasFilters = programId || classTypeId || status || angkatan || search;
  const totalPages = Math.max(1, Math.ceil(batches.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const paginatedBatches = batches.slice(startIdx, startIdx + pageSize);
  const selectableBatches = paginatedBatches.filter((b) => b.status !== "cancelled");
  const allSelectableSelected =
    selectableBatches.length > 0 &&
    selectableBatches.every((b) => selectedIds.includes(b.id));

  function toggleSelectAll() {
    if (allSelectableSelected) {
      const pageIdSet = new Set(selectableBatches.map((b) => b.id));
      setSelectedIds((prev) => prev.filter((id) => !pageIdSet.has(id)));
    } else {
      setSelectedIds((prev) =>
        Array.from(new Set([...prev, ...selectableBatches.map((b) => b.id)])),
      );
    }
  }

  function toggleSelectRow(batchId: string) {
    setSelectedIds((prev) =>
      prev.includes(batchId)
        ? prev.filter((id) => id !== batchId)
        : [...prev, batchId],
    );
  }

  function handleCopySelectedNumbers() {
    if (selectedIds.length === 0) return;
    startShareTransition(async () => {
      const details = await getBatchesForShare(selectedIds);
      const numbers = details.flatMap((b) =>
        b.items.filter((i) => i.status === "active").map((i) => i.fullNumber),
      );
      if (numbers.length === 0) {
        toast.error("Tidak ada nomor aktif pada batch terpilih.");
        return;
      }
      try {
        await navigator.clipboard.writeText(numbers.join("\n"));
        toast.success(`${numbers.length} nomor dari ${details.length} batch berhasil disalin.`);
      } catch {
        toast.error("Gagal menyalin ke clipboard.");
      }
    });
  }

  function handleOpenShareDialog() {
    if (selectedIds.length === 0) return;
    startShareTransition(async () => {
      const details = await getBatchesForShare(selectedIds);
      if (details.length === 0) {
        toast.error("Gagal memuat data batch terpilih.");
        return;
      }
      setShareBatches(details);
      setShareDialogOpen(true);
    });
  }

  function handleCopySingleBatch(batch: BatchRow) {
    startShareTransition(async () => {
      const details = await getBatchesForShare([batch.id]);
      const numbers = details.flatMap((b) =>
        b.items.filter((i) => i.status === "active").map((i) => i.fullNumber),
      );
      if (numbers.length === 0) {
        toast.error("Tidak ada nomor aktif pada batch ini.");
        return;
      }
      try {
        await navigator.clipboard.writeText(numbers.join("\n"));
        toast.success(`${numbers.length} nomor (${batch.firstCertificateNumber} s/d ${batch.lastCertificateNumber}) disalin.`);
      } catch {
        toast.error("Gagal menyalin ke clipboard.");
      }
    });
  }

  function handleConfirmDeleteBatch() {
    if (!deleteTarget) return;
    const target = deleteTarget;

    startShareTransition(async () => {
      const result = await deleteBatch(target.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setDeleteTarget(null);
      setBatches((prev) => prev.filter((item) => item.id !== target.id));
      setSelectedIds((prev) => prev.filter((id) => id !== target.id));
      toast.success(
        result.rolledBackTo !== undefined
          ? `Batch dihapus. Serial global dikembalikan ke ${result.rolledBackTo}.`
          : "Batch berhasil dihapus.",
      );
      router.refresh();
    });
  }

  function fetchBatches(overrides: Record<string, string> = {}) {
    setPage(1);
    startTransition(async () => {
      const p   = overrides.programId   ?? programId;
      const ct  = overrides.classTypeId ?? classTypeId;
      const s   = overrides.status      ?? status;
      const ang = overrides.angkatan    ?? angkatan;
      const q   = overrides.search      ?? search;

      const result = await listBatches({
        programId:   p   || undefined,
        classTypeId: ct  || undefined,
        status:      (s as BatchRow["status"]) || undefined,
        angkatan:    ang ? Number(ang) : undefined,
        search:      q.trim() || undefined,
      });
      setBatches(result);
    });
  }

  function clearFilters() {
    setProgramId("");
    setClassTypeId("");
    setStatus("");
    setAngkatan("");
    setSearch("");
    setPage(1);
    startTransition(async () => {
      const result = await listBatches();
      setBatches(result);
    });
  }

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="rounded-[24px] border border-border/60 bg-card p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Cari nomor sertifikat (mis. 23902.4225), serial (4225), atau nama kelas..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && fetchBatches()}
              className="pl-9"
            />
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => fetchBatches()}>
            Cari
          </Button>
          {canDelete ? <ImportHistoricalBatchesDialog /> : null}
          <Button asChild size="sm">
            <Link href="/sertifikat/nomor/generate">
              <Plus className="h-4 w-4 mr-1" />
              Generate Batch
            </Link>
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto_auto]">
          {/* Program */}
          <Select
            value={programId || "__all__"}
            onValueChange={(v) => {
              const val = v === "__all__" ? "" : v;
              setProgramId(val);
              fetchBatches({ programId: val });
            }}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Semua Program" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">Semua Program</SelectItem>
              {programs.map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Jenis Kelas */}
          <Select
            value={classTypeId || "__all__"}
            onValueChange={(v) => {
              const val = v === "__all__" ? "" : v;
              setClassTypeId(val);
              fetchBatches({ classTypeId: val });
            }}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Semua Jenis Kelas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">Semua Jenis Kelas</SelectItem>
              {classTypes.map((ct) => (
                <SelectItem key={ct.id} value={ct.id}>
                  {ct.name} ({ct.code})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Status */}
          <Select
            value={status || "__all__"}
            onValueChange={(v) => {
              const val = v === "__all__" ? "" : v;
              setStatus(val as BatchRow["status"] | "");
              fetchBatches({ status: val });
            }}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Semua Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">Semua Status</SelectItem>
              <SelectItem value="active">Aktif</SelectItem>
              <SelectItem value="revised">Direvisi</SelectItem>
              <SelectItem value="cancelled">Dibatalkan</SelectItem>
            </SelectContent>
          </Select>

          {/* Angkatan */}
          <Input
            type="number"
            placeholder="Angkatan (mis. 223)"
            value={angkatan}
            onChange={(e) => setAngkatan(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && fetchBatches()}
            className="w-full lg:w-44"
          />

          {/* Tombol hapus filter */}
          <div className="flex gap-2">
            {hasFilters ? (
              <Button variant="outline" size="icon" onClick={clearFilters} title="Hapus filter">
                <X className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Bar aksi multi-pilih */}
      {selectedIds.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3">
          <div className="flex items-center gap-2 text-sm">
            <span className="font-semibold text-primary">
              {selectedIds.length} batch dipilih
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setSelectedIds([])}
            >
              Bersihkan
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isShareLoading}
              onClick={handleCopySelectedNumbers}
            >
              {isShareLoading ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Copy className="mr-1.5 h-3.5 w-3.5" />
              )}
              Copy Semua Nomor
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isShareLoading}
              onClick={handleOpenShareDialog}
            >
              {isShareLoading ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <MessageSquareShare className="mr-1.5 h-3.5 w-3.5" />
              )}
              Template / Kirim WA ({selectedIds.length} Batch)
            </Button>
          </div>
        </div>
      ) : null}

      {/* Tabel */}
      <div className="rounded-[24px] border border-border/60 bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={allSelectableSelected}
                    onCheckedChange={toggleSelectAll}
                    aria-label="Pilih semua batch aktif"
                    disabled={selectableBatches.length === 0}
                  />
                </TableHead>
                <TableHead>Tanggal</TableHead>
                <TableHead>Program</TableHead>
                <TableHead>Angkatan</TableHead>
                <TableHead>Jenis Kelas</TableHead>
                <TableHead className="text-center">Jumlah</TableHead>
                <TableHead>Nomor Pertama</TableHead>
                <TableHead>Nomor Terakhir</TableHead>
                <TableHead>Dibuat Oleh</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isPending ? (
                <TableRow>
                  <TableCell colSpan={11} className="py-16 text-center text-muted-foreground">
                    Memuat data…
                  </TableCell>
                </TableRow>
              ) : batches.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={11} className="p-4">
                    <EmptyState
                      icon={ClipboardList}
                      title="Belum ada batch sertifikat"
                      description={
                        hasFilters
                          ? "Tidak ada batch sertifikat yang sesuai dengan filter saat ini."
                          : "Generate batch sertifikat untuk mulai mengelola nomor, program, dan angkatan."
                      }
                      action={
                        <Button asChild size="sm">
                          <Link href="/sertifikat/nomor/generate">
                            <Plus className="h-4 w-4" />
                            Generate Batch
                          </Link>
                        </Button>
                      }
                      className="min-h-44"
                    />
                  </TableCell>
                </TableRow>
              ) : (
                paginatedBatches.map((batch) => (
                  <TableRow key={batch.id} className="hover:bg-muted/30 transition-colors">
                    <TableCell>
                      <Checkbox
                        checked={selectedIds.includes(batch.id)}
                        onCheckedChange={() => toggleSelectRow(batch.id)}
                        disabled={batch.status === "cancelled"}
                        aria-label={`Pilih batch ${batch.programName} angkatan ${batch.angkatan}`}
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {formatTanggal(batch.createdAt)}
                    </TableCell>
                    <TableCell>
                      <p className="font-medium">{batch.programName}</p>
                      {batch.kelasName ? (
                        <p className="text-xs text-muted-foreground">{batch.kelasName}</p>
                      ) : null}
                    </TableCell>
                    <TableCell>{batch.angkatan}</TableCell>
                    <TableCell>
                      {batch.classTypeName}{" "}
                      <span className="font-mono text-xs text-muted-foreground">
                        ({batch.classTypeCode})
                      </span>
                    </TableCell>
                    <TableCell className="text-center">{batch.quantityRequested}</TableCell>
                    <TableCell className="font-mono text-sm">{batch.firstCertificateNumber}</TableCell>
                    <TableCell className="font-mono text-sm">{batch.lastCertificateNumber}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {batch.createdByName ?? "—"}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={batch.status} />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        {batch.status !== "cancelled" ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            disabled={isShareLoading}
                            onClick={() => handleCopySingleBatch(batch)}
                            title="Copy nomor batch ini"
                            aria-label={`Copy nomor batch ${batch.programName} angkatan ${batch.angkatan}`}
                          >
                            <Copy className="h-4 w-4" />
                          </Button>
                        ) : null}
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/sertifikat/nomor/${batch.id}`}>
                            <Eye className="h-4 w-4 mr-1" />
                            Detail
                          </Link>
                        </Button>
                        {canDelete ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            disabled={isShareLoading}
                            onClick={() => setDeleteTarget(batch)}
                            title="Hapus batch"
                            aria-label={`Hapus batch ${batch.programName} angkatan ${batch.angkatan}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {batches.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-sm text-muted-foreground">
          <div className="flex items-center gap-2">
            <span>
              Menampilkan <span className="font-medium text-foreground">{startIdx + 1}</span>–
              <span className="font-medium text-foreground">
                {Math.min(startIdx + pageSize, batches.length)}
              </span>{" "}
              dari <span className="font-medium text-foreground">{batches.length}</span> batch
            </span>
            <Select
              value={String(pageSize)}
              onValueChange={(v) => {
                setPageSize(Number(v));
                setPage(1);
              }}
            >
              <SelectTrigger className="h-8 w-[84px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="15">15 / hal</SelectItem>
                <SelectItem value="25">25 / hal</SelectItem>
                <SelectItem value="50">50 / hal</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-4 w-4 mr-1" />
              Sebelumnya
            </Button>
            <span className="text-xs px-1">
              Hal {safePage} / {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Berikutnya
              <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </div>
      )}

      <ShareBatchNumbersDialog
        batches={shareBatches}
        staffTargets={staffTargets}
        open={shareDialogOpen}
        onOpenChange={setShareDialogOpen}
        hideTrigger
      />

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Batch Sertifikat?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `Batch ${deleteTarget.programName} Angkatan ${deleteTarget.angkatan} (${deleteTarget.firstCertificateNumber} s/d ${deleteTarget.lastCertificateNumber}) beserta seluruh nomor di dalamnya akan dihapus permanen. Jika ini batch terakhir, serial global otomatis dikembalikan ke nomor sebelumnya.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isShareLoading}>Batal</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={isShareLoading}
              onClick={handleConfirmDeleteBatch}
            >
              {isShareLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              Hapus Permanen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
