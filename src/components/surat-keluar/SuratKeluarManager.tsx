"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { type ColumnDef } from "@tanstack/react-table";
import {
  MoreHorizontal,
  Plus,
  Pencil,
  Trash2,
  Eye,
  Hash,
  Download,
  Files,
  Building2,
  ClipboardList,
  MessageSquareWarning,
} from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SuratKeluarForm } from "./SuratKeluarForm";
import { CatatSuratModal } from "./CatatSuratModal";
import {
  SuratKeluarStepper,
  STATUS_CONFIG,
  JENIS_SURAT_LABEL,
} from "./SuratKeluarStepper";
import {
  bulkAssignNomorSuratKeluar,
  deleteSuratKeluar,
} from "@/server/actions/suratKeluar";
import type {
  SuratKeluarRow,
  PejabatOption,
  DivisiOption,
} from "@/server/actions/suratKeluar";
import {
  cn,
  formatTanggalPendek,
  formatTanggalWaktuJakarta,
  parseIsoDateInJakarta,
} from "@/lib/utils";
import { exportRowsToCsv } from "@/lib/csv";

interface SuratKeluarManagerProps {
  initialData: SuratKeluarRow[];
  selectedSurat?: SuratKeluarRow | null;
  pejabatList: PejabatOption[];
  divisiList: DivisiOption[];
  role: string | null;
  defaultJenisFilter?: string;
}

type FormState =
  | { open: false }
  | { open: true; mode: "create" }
  | { open: true; mode: "edit"; row: SuratKeluarRow };

type DetailState = { open: false } | { open: true; row: SuratKeluarRow };

function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_CONFIG[status] ?? {
    label: status,
    className: "bg-secondary text-secondary-foreground",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        cfg.className,
      )}
    >
      {cfg.label}
    </span>
  );
}

function NomorSuratCell({
  row,
  canGenerate,
  onOpenDetail,
}: {
  row: SuratKeluarRow;
  canGenerate: boolean;
  onOpenDetail: () => void;
}) {
  if (row.nomorSurat) {
    return (
      <span className="font-mono text-xs font-medium text-primary">
        {row.nomorSurat}
      </span>
    );
  }

  if (canGenerate && row.status === "pengarsipan") {
    return (
      <Button
        variant="outline"
        size="sm"
        className="h-6 gap-1 px-2 text-xs"
        onClick={onOpenDetail}
      >
        <Hash className="h-3 w-3" />
        Generate No.
      </Button>
    );
  }

  return <span className="text-muted-foreground text-xs">-</span>;
}

function OptionalText({ value }: { value: string | null | undefined }) {
  return value ? (
    <span className="text-sm text-foreground">{value}</span>
  ) : (
    <span className="text-muted-foreground text-xs">-</span>
  );
}

export function SuratKeluarManager({
  initialData,
  selectedSurat,
  pejabatList,
  divisiList,
  role,
  defaultJenisFilter,
}: SuratKeluarManagerProps) {
  const router = useRouter();
  const [formState, setFormState] = useState<FormState>({ open: false });
  const [detailState, setDetailState] = useState<DetailState>(
    selectedSurat ? { open: true, row: selectedSurat } : { open: false },
  );
  const [catatOpen, setCatatOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SuratKeluarRow | null>(null);
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [isDeleting, startDeleteTransition] = useTransition();
  const [isBulkAssigning, startBulkAssignTransition] = useTransition();
  const [jenisFilter, setJenisFilter] = useState<string | null>(
    defaultJenisFilter === "keputusan" || defaultJenisFilter === "mou"
      ? defaultJenisFilter
      : null,
  );
  const [statusFilter, setStatusFilter] = useState<string>("__all__");
  const filteredData = useMemo(
    () =>
      initialData.filter((row) => {
        if (jenisFilter && row.jenisSurat !== jenisFilter) return false;
        if (statusFilter !== "__all__" && (row.status ?? "draft") !== statusFilter) {
          return false;
        }
        return true;
      }),
    [initialData, jenisFilter, statusFilter],
  );

  const summaryCounts = useMemo(() => {
    const total = initialData.length;
    const inReview = initialData.filter(
      (r) =>
        r.status === "draft" ||
        r.status === "menunggu_reviu" ||
        r.status === "revisi" ||
        r.status === "disetujui",
    ).length;
    const archiving = initialData.filter((r) => r.status === "pengarsipan").length;
    const completed = initialData.filter((r) => r.status === "selesai").length;
    return { total, inReview, archiving, completed };
  }, [initialData]);

  const canCreate = role === "admin" || role === "pejabat" || role === "staff";
  const canDelete = role === "admin";
  const canGenerate = role === "admin" || role === "pejabat";
  const bulkAssignableRows = useMemo(
    () =>
      initialData
        .filter((row) => !row.nomorSurat && row.status !== "selesai" && row.status !== "dibatalkan")
        .sort((a, b) => {
          const tanggalCompare =
            parseIsoDateInJakarta(a.tanggalSurat).getTime() -
            parseIsoDateInJakarta(b.tanggalSurat).getTime();
          if (tanggalCompare !== 0) return tanggalCompare;

          const createdCompare =
            (a.createdAt ? new Date(a.createdAt).getTime() : 0) -
            (b.createdAt ? new Date(b.createdAt).getTime() : 0);
          if (createdCompare !== 0) return createdCompare;

          return a.id.localeCompare(b.id);
        }),
    [initialData],
  );

  // Keyboard shortcut: Ctrl+Shift+N to open Catat Surat modal
  const handleKeyboardShortcut = useCallback(
    (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key === "N" && canCreate) {
        e.preventDefault();
        setCatatOpen(true);
      }
    },
    [canCreate],
  );

  useEffect(() => {
    document.addEventListener("keydown", handleKeyboardShortcut);
    return () => document.removeEventListener("keydown", handleKeyboardShortcut);
  }, [handleKeyboardShortcut]);

  const columns = useMemo<ColumnDef<SuratKeluarRow>[]>(() => {
    return [
      {
        id: "index",
        header: "No.",
        cell: ({ row }) => (
          <span className="text-muted-foreground tabular-nums">
            {row.index + 1}
          </span>
        ),
        size: 48,
      },
      {
        id: "perihal",
        header: "Perihal / Tujuan",
        accessorKey: "perihal",
        cell: ({ row }) => (
          <div className="max-w-[280px] space-y-0.5">
            <button
              type="button"
              onClick={() => setDetailState({ open: true, row: row.original })}
              className="cursor-pointer text-left font-medium leading-snug text-foreground hover:text-primary hover:underline"
            >
              {row.original.perihal}
            </button>
            <p className="text-xs leading-tight text-muted-foreground">
              {row.original.tujuan}
              {row.original.tujuanAlamat ? ` · ${row.original.tujuanAlamat}` : ""}
            </p>
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              {row.original.prosesViaSimpeg ? (
                <Badge variant="outline" className="gap-1 text-[10px]">
                  <Building2 className="h-3 w-3" />
                  SIMPEG
                </Badge>
              ) : null}
              {row.original.catatanReviu ? (
                <Badge
                  variant="warning"
                  className="gap-1 text-[10px]"
                  title={`${row.original.catatanReviu} (${formatTanggalWaktuJakarta(row.original.catatanReviuAt)})`}
                >
                  <MessageSquareWarning className="h-3 w-3" />
                  Catatan Reviu
                </Badge>
              ) : null}
            </div>
          </div>
        ),
      },
      {
        id: "nomorSurat",
        header: "No. Surat",
        cell: ({ row }) => (
          <NomorSuratCell
            row={row.original}
            canGenerate={canGenerate}
            onOpenDetail={() =>
              setDetailState({ open: true, row: row.original })
            }
          />
        ),
      },
      {
        id: "tanggalSurat",
        header: "Tanggal",
        accessorKey: "tanggalSurat",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
            {formatTanggalPendek(row.original.tanggalSurat)}
          </span>
        ),
      },
      {
        id: "jenisSurat",
        header: "Jenis",
        accessorKey: "jenisSurat",
        cell: ({ row }) => (
          <Badge variant="secondary" className="whitespace-nowrap text-xs">
            {JENIS_SURAT_LABEL[row.original.jenisSurat] ??
              row.original.jenisSurat}
          </Badge>
        ),
      },
      {
        id: "pembuat",
        header: "Pembuat / Divisi",
        accessorKey: "dibuatOlehNama",
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <OptionalText value={row.original.dibuatOlehNama} />
            {row.original.divisiNama ? (
              <p className="text-xs text-muted-foreground">
                {row.original.divisiNama}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: "draft",
        header: "Dokumen",
        accessorKey: "fileDraftUrl",
        cell: ({ row }) =>
          row.original.fileFinalUrl ? (
            <a
              href={row.original.fileFinalUrl}
              target="_blank"
              rel="noreferrer"
              className="whitespace-nowrap text-sm font-medium text-emerald-600 underline underline-offset-2 dark:text-emerald-400"
            >
              File Final
            </a>
          ) : row.original.fileDraftUrl ? (
            <a
              href={row.original.fileDraftUrl}
              target="_blank"
              rel="noreferrer"
              className="whitespace-nowrap text-sm font-medium text-primary underline underline-offset-2"
            >
              Buka Draft
            </a>
          ) : (
            <span className="whitespace-nowrap text-muted-foreground text-xs">
              Belum ada
            </span>
          ),
      },
      {
        id: "status",
        header: "Status",
        accessorKey: "status",
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <StatusBadge status={row.original.status ?? "draft"} />
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const r = row.original;
          const isDraft = r.status === "draft";
          const isDraftOrCancelled =
            r.status === "draft" || r.status === "dibatalkan";

          return (
            <div className="flex justify-end">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm">
                    <MoreHorizontal className="h-4 w-4" />
                    <span className="sr-only">Aksi</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={() => setDetailState({ open: true, row: r })}
                  >
                    <Eye className="mr-2 h-4 w-4" />
                    Lihat Detail
                  </DropdownMenuItem>

                  {isDraft ? (
                    <DropdownMenuItem
                      onClick={() =>
                        setFormState({ open: true, mode: "edit", row: r })
                      }
                    >
                      <Pencil className="mr-2 h-4 w-4" />
                      Edit
                    </DropdownMenuItem>
                  ) : null}

                  {canDelete && isDraftOrCancelled ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => setDeleteTarget(r)}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Hapus
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ];
  }, [canDelete, canGenerate]);

  function handleDeleteConfirm() {
    if (!deleteTarget) return;

    startDeleteTransition(async () => {
      const res = await deleteSuratKeluar({ id: deleteTarget.id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      toast.success("Surat keluar berhasil dihapus.");
      setDeleteTarget(null);
    });
  }

  function handleExportCsv() {
    exportRowsToCsv(
      initialData.map((row) => ({
        nomor_surat: row.nomorSurat ?? "",
        perihal: row.perihal,
        tujuan: row.tujuan,
        tujuan_alamat: row.tujuanAlamat ?? "",
        tanggal_surat: row.tanggalSurat,
        jenis_surat: JENIS_SURAT_LABEL[row.jenisSurat] ?? row.jenisSurat,
        isi_singkat: row.isiSingkat ?? "",
        status: STATUS_CONFIG[row.status ?? "draft"]?.label ?? (row.status ?? "draft"),
        proses: row.prosesViaSimpeg ? "SIMPEG IAI" : "Arka",
        divisi: row.divisiNama ?? "",
        pembuat: row.dibuatOlehNama ?? "",
        pejabat: row.pejabatNama ?? "",
        file_draft: row.fileDraftUrl ?? "",
        file_final: row.fileFinalUrl ?? "",
        lampiran: row.lampiranUrl ?? "",
        qr_verifikasi: row.qrCodeUrl ?? "",
        catatan_reviu: row.catatanReviu ?? "",
        tentang: row.tentang ?? "",
        tanggal_berlaku: row.tanggalBerlaku ?? "",
        tanggal_berakhir: row.tanggalBerakhir ?? "",
        pihak_kedua: row.pihakKedua ?? "",
        pihak_kedua_alamat: row.pihakKeduaAlamat ?? "",
        nilai_kerjasama: row.nilaiKerjasama ?? "",
      })),
      "arsip-surat-keluar.csv",
    );
    toast.success("CSV surat keluar berhasil diekspor.");
  }

  function handleBulkAssignNomor() {
    if (!bulkAssignableRows.length) return;

    startBulkAssignTransition(async () => {
      const result = await bulkAssignNomorSuratKeluar({
        ids: bulkAssignableRows.map((row) => row.id),
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      const nomorAwal = result.assigned[0]?.nomorSurat;
      const nomorAkhir = result.assigned[result.assigned.length - 1]?.nomorSurat;
      toast.success(
        result.assigned.length === 1
          ? `Nomor surat ${nomorAwal} berhasil digenerate.`
          : `${result.assigned.length} nomor surat berhasil digenerate${nomorAwal && nomorAkhir ? ` (${nomorAwal} s.d. ${nomorAkhir})` : "."}`,
      );
      setBulkAssignOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <div className="space-y-5 sm:space-y-6">
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard
            label="Total Surat Keluar"
            value={String(summaryCounts.total)}
            hint="Seluruh surat keluar & dokumen"
          />
          <SummaryCard
            label="Proses & Reviu"
            value={String(summaryCounts.inReview)}
            hint="Draft, menunggu reviu, atau revisi"
          />
          <SummaryCard
            label="Pengarsipan"
            value={String(summaryCounts.archiving)}
            hint="Siap generate nomor & unggah final"
          />
          <SummaryCard
            label="Selesai"
            value={String(summaryCounts.completed)}
            hint="Sudah bernomor & terarsip lengkap"
          />
        </section>

        <Card className="rounded-[24px]">
          <CardContent className="pt-6">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={jenisFilter === null ? "default" : "outline"}
                  size="sm"
                  onClick={() => setJenisFilter(null)}
                  className="rounded-full"
                >
                  Semua
                </Button>
                <Button
                  variant={jenisFilter === "keputusan" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setJenisFilter("keputusan")}
                  className="rounded-full"
                >
                  SK
                </Button>
                <Button
                  variant={jenisFilter === "mou" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setJenisFilter("mou")}
                  className="rounded-full"
                >
                  MOU
                </Button>
              </div>

              {canCreate ? (
                <div className="grid w-full gap-2 sm:flex sm:w-auto sm:flex-wrap">
                  <Button
                    variant="outline"
                    onClick={handleExportCsv}
                    className="w-full sm:w-auto"
                  >
                    <Download className="h-4 w-4" />
                    Export CSV
                  </Button>
                  {canGenerate && bulkAssignableRows.length ? (
                    <Button
                      variant="outline"
                      onClick={() => setBulkAssignOpen(true)}
                      className="w-full sm:w-auto"
                    >
                      <Files className="h-4 w-4" />
                      Generate Nomor Massal ({bulkAssignableRows.length})
                    </Button>
                  ) : null}
                  <Button
                    variant="outline"
                    onClick={() => setFormState({ open: true, mode: "create" })}
                    className="w-full sm:w-auto"
                  >
                    <Plus className="h-4 w-4" />
                    Surat Workflow
                  </Button>
                  <Button
                    onClick={() => setCatatOpen(true)}
                    className="w-full sm:w-auto"
                  >
                    <ClipboardList className="h-4 w-4" />
                    Catat Surat
                  </Button>
                </div>
              ) : (
                <Button
                  variant="outline"
                  onClick={handleExportCsv}
                  className="w-full sm:w-auto"
                >
                  <Download className="h-4 w-4" />
                  Export CSV
                </Button>
              )}
            </div>

            <DataTable
              columns={columns}
              data={filteredData}
              searchColumnId="perihal"
              searchPlaceholder="Cari perihal surat..."
              emptyMessage="Belum ada surat keluar. Klik 'Catat Surat' untuk pencatatan cepat, atau 'Surat Workflow' untuk surat dengan proses approval. (Ctrl+Shift+N)"
              renderMobileCard={(r) => (
                <div className="space-y-2 rounded-xl border border-border/60 bg-card p-3.5 shadow-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="line-clamp-2 text-sm font-semibold text-foreground">
                        {r.perihal}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {r.nomorSurat ?? "Belum bernomor"} · {r.tujuan}
                      </p>
                    </div>
                    <StatusBadge status={r.status ?? "draft"} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant="secondary" className="text-[11px]">
                      {JENIS_SURAT_LABEL[r.jenisSurat] ?? r.jenisSurat}
                    </Badge>
                    <span>{formatTanggalPendek(r.tanggalSurat)}</span>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9 flex-1"
                      onClick={() => setDetailState({ open: true, row: r })}
                    >
                      <Eye className="mr-1.5 h-3.5 w-3.5" />
                      Lihat Detail
                    </Button>
                    {r.status === "draft" ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 flex-1"
                        onClick={() => setFormState({ open: true, mode: "edit", row: r })}
                      >
                        <Pencil className="mr-1.5 h-3.5 w-3.5" />
                        Edit
                      </Button>
                    ) : null}
                  </div>
                </div>
              )}
              filterSlot={
                <>
                  <Select
                    value={jenisFilter ?? "__all__"}
                    onValueChange={(v) =>
                      setJenisFilter(v === "__all__" ? null : v)
                    }
                  >
                    <SelectTrigger className="h-9 w-[150px] text-xs">
                      <SelectValue placeholder="Semua Jenis" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">Semua Jenis</SelectItem>
                      {Object.entries(JENIS_SURAT_LABEL).map(([key, label]) => (
                        <SelectItem key={key} value={key}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="h-9 w-[150px] text-xs">
                      <SelectValue placeholder="Semua Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">Semua Status</SelectItem>
                      {Object.entries(STATUS_CONFIG).map(([key, cfg]) => (
                        <SelectItem key={key} value={key}>
                          {cfg.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </>
              }
            />
          </CardContent>
        </Card>
      </div>

      <SuratKeluarForm
        open={formState.open}
        onOpenChange={(open) => {
          if (!open) setFormState({ open: false });
        }}
        mode={formState.open ? formState.mode : "create"}
        initialData={
          formState.open && formState.mode === "edit" ? formState.row : null
        }
        pejabatList={pejabatList}
        divisiList={divisiList}
      />

      <CatatSuratModal open={catatOpen} onOpenChange={setCatatOpen} />

      {detailState.open ? (
        <SuratKeluarStepper
          open={detailState.open}
          onOpenChange={(open) => {
            if (!open) {
              setDetailState({ open: false });
              if (selectedSurat) {
                const url = new URL(window.location.href);
                url.searchParams.delete("surat");
                router.replace(url.pathname + url.search, { scroll: false });
              }
            }
          }}
          row={detailState.row}
          role={role}
          onEditClick={() => {
            if (detailState.open) {
              setFormState({
                open: true,
                mode: "edit",
                row: detailState.row,
              });
            }
          }}
        />
      ) : null}

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Surat Keluar?</DialogTitle>
            <DialogDescription>
              Surat{" "}
              <span className="font-medium text-foreground">
                &ldquo;{deleteTarget?.perihal}&rdquo;
              </span>{" "}
              akan dihapus permanen. Aksi ini tidak dapat dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={isDeleting}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteConfirm}
              disabled={isDeleting}
            >
              {isDeleting ? "Menghapus..." : "Hapus"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={bulkAssignOpen}
        onOpenChange={(open) => {
          if (!isBulkAssigning) setBulkAssignOpen(open);
        }}
      >
        <DialogContent className="max-w-[calc(100vw-1rem)] p-4 sm:max-w-2xl sm:p-6">
          <DialogHeader>
            <DialogTitle>Generate Nomor Surat Massal?</DialogTitle>
            <DialogDescription>
              Sistem akan memproses {bulkAssignableRows.length} surat yang belum
              memiliki nomor surat. Urutan
              generate mengikuti tanggal surat tertua lebih dulu.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-80 space-y-2 overflow-y-auto rounded-2xl border border-border bg-muted/20 p-3">
            {bulkAssignableRows.map((row, index) => (
              <div
                key={row.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-border bg-background px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {index + 1}. {row.perihal}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {row.tujuan} · {formatTanggalPendek(row.tanggalSurat)} ·{" "}
                    {JENIS_SURAT_LABEL[row.jenisSurat] ?? row.jenisSurat}
                  </p>
                </div>
                <Badge variant="outline" className="shrink-0">
                  Pengarsipan
                </Badge>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setBulkAssignOpen(false)}
              disabled={isBulkAssigning}
              className="w-full sm:w-auto"
            >
              Batal
            </Button>
            <Button
              onClick={handleBulkAssignNomor}
              disabled={isBulkAssigning}
              className="w-full sm:w-auto"
            >
              <Hash className="h-4 w-4" />
              {isBulkAssigning ? "Memproses..." : "Generate Sekarang"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SummaryCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <Card className="gap-4 rounded-[24px] py-4 sm:py-5">
      <CardContent className="space-y-2">
        <p className="text-xs font-normal uppercase tracking-[0.2em] text-muted-foreground">
          {label}
        </p>
        <p className="text-2xl font-semibold text-foreground sm:text-3xl">
          {value}
        </p>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}
