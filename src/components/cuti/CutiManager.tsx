"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Plus,
  ListChecks,
  FileDown,
  CheckSquare,
  Users,
  Eye,
  Search,
  Settings2,
  Paperclip,
  SlidersHorizontal,
} from "lucide-react";
import { MobileBottomSheet } from "@/components/ui/mobile-bottom-sheet";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { Badge } from "@/components/ui/badge";
import { MobileStatusBadge, type MobileStatusTone } from "@/components/ui/mobile-status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getCutiSummaryCounts,
  listPengajuanCuti,
  type CutiRow,
  type CutiSummaryCounts,
} from "@/server/actions/cuti";
import { getSaldoCuti, type SaldoCutiResponse } from "@/server/actions/saldoCuti";
import {
  formatIsoDateShortId,
  JENIS_CUTI_LABEL,
  JENIS_CUTI_OPTIONS,
  STATUS_CUTI_BADGE,
  STATUS_CUTI_LABEL,
} from "@/lib/cuti-utils";
import { APP_TIME_ZONE } from "@/lib/utils";
import { CutiForm } from "./CutiForm";
import { CutiApproval } from "./CutiApproval";
import { CutiApprovalCompact } from "./CutiApprovalTimeline";
import { CutiDetailDialog } from "./CutiDetailDialog";

const cutiStatusTones: Record<string, MobileStatusTone> = { draft: "draft", diajukan: "pending", disetujui: "success", ditolak: "rejected", dibatalkan: "cancelled" };

type ActiveTab = "mine" | "approval" | "all" | "ajukan" | "cc";

function normalizeInitialTab(raw?: string | null): ActiveTab {
  if (raw === "approval" || raw === "all" || raw === "ajukan" || raw === "mine" || raw === "cc") {
    return raw;
  }
  return "mine";
}

function CutiListTable({
  scope,
  refreshKey,
  highlightId,
  onMutated,
}: {
  scope: "mine" | "all" | "cc";
  refreshKey: number;
  highlightId?: string | null;
  onMutated: () => void;
}) {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("all");
  const [jenisFilter, setJenisFilter] = useState("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [draftStatus, setDraftStatus] = useState("all");
  const [draftJenis, setDraftJenis] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [detailRow, setDetailRow] = useState<CutiRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    rows: CutiRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearchQuery(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listPengajuanCuti({
        scope,
        status: statusFilter !== "all" ? statusFilter : undefined,
        jenisCuti: jenisFilter !== "all" ? jenisFilter : undefined,
        search: searchQuery.trim() || undefined,
        page,
        pageSize: 20,
      });
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [scope, statusFilter, jenisFilter, searchQuery, page]);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshKey]);

  useEffect(() => {
    if (!highlightId || !data?.rows) return;
    const match = data.rows.find((r) => r.id === highlightId);
    if (match) setDetailRow(match);
  }, [highlightId, data?.rows]);

  const showPemohonColumn = scope !== "mine";

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={
              showPemohonColumn
                ? "Cari nama pemohon, alasan, kode..."
                : "Cari alasan atau kode approval..."
            }
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="md:hidden">
          <MobileBottomSheet
            open={filterOpen}
            onOpenChange={(open) => {
              if (open) { setDraftStatus(statusFilter); setDraftJenis(jenisFilter); }
              setFilterOpen(open);
            }}
            trigger={<Button variant="outline" className="min-h-[44px] w-full"><SlidersHorizontal className="size-4" /> Filter{statusFilter !== "all" || jenisFilter !== "all" ? " aktif" : ""}</Button>}
            title="Filter Pengajuan Cuti"
            description="Pilih status dan jenis cuti, lalu terapkan filter."
          >
            <div className="space-y-3">
              <label className="block space-y-1 text-sm font-medium">
                Status
                <select className="block min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm" value={draftStatus} onChange={(event) => setDraftStatus(event.target.value)}>
                  <option value="all">Semua Status</option>
                  {Object.entries(STATUS_CUTI_LABEL).filter(([value]) => value !== "draft").map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="block space-y-1 text-sm font-medium">
                Jenis cuti
                <select className="block min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm" value={draftJenis} onChange={(event) => setDraftJenis(event.target.value)}>
                  <option value="all">Semua Jenis</option>
                  {JENIS_CUTI_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              <div className="flex gap-2">
                <Button variant="outline" className="min-h-[44px]" onClick={() => { setDraftStatus("all"); setDraftJenis("all"); }}>Reset</Button>
                <Button className="min-h-[44px] flex-1" onClick={() => { setStatusFilter(draftStatus); setJenisFilter(draftJenis); setPage(1); setFilterOpen(false); }}>Terapkan Filter</Button>
              </div>
            </div>
          </MobileBottomSheet>
        </div>
        <div className="hidden flex-wrap gap-2 md:flex">
          <Select
            value={statusFilter}
            onValueChange={(v) => {
              setStatusFilter(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-[165px]">
              <SelectValue placeholder="Semua Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Status</SelectItem>
              <SelectItem value="diajukan">Menunggu Persetujuan</SelectItem>
              <SelectItem value="disetujui">Disetujui</SelectItem>
              <SelectItem value="ditolak">Ditolak</SelectItem>
              <SelectItem value="dibatalkan">Dibatalkan</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={jenisFilter}
            onValueChange={(v) => {
              setJenisFilter(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-[165px]">
              <SelectValue placeholder="Semua Jenis" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Jenis</SelectItem>
              {JENIS_CUTI_OPTIONS.map((j) => (
                <SelectItem key={j.value} value={j.value}>
                  {j.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {loading ? (
        <div role="status" aria-label="Memuat pengajuan cuti">
          <div className="space-y-2.5 md:hidden" aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <div key={index} className="space-y-3 rounded-xl border border-border/60 bg-card p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-3/4 motion-reduce:animate-none" />
                    <Skeleton className="h-3 w-1/2 motion-reduce:animate-none" />
                  </div>
                  <Skeleton className="h-6 w-24 motion-reduce:animate-none" />
                </div>
                <Skeleton className="h-3 w-full motion-reduce:animate-none" />
                <Skeleton className="h-8 w-full motion-reduce:animate-none" />
              </div>
            ))}
          </div>
          <div className="hidden space-y-3 md:block" aria-hidden="true">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        </div>
      ) : !data || data.rows.length === 0 ? (
        <div className="rounded-xl border border-border/60 bg-card p-6">
          <EmptyState
            icon={ListChecks}
            title="Belum ada data pengajuan cuti"
            description={
              scope === "mine"
                ? "Pengajuan cuti Anda akan muncul di sini lengkap dengan status persetujuannya."
                : "Belum ada pengajuan cuti yang sesuai dengan filter."
            }
          />
        </div>
      ) : (
        <div className="space-y-4">
          {/* Mobile Card View */}
          <div className="space-y-2.5 md:hidden">
            {data.rows.map((row) => (
              <div
                key={row.id}
                className="space-y-2 rounded-xl border border-border/60 bg-card p-3.5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    {showPemohonColumn && (
                      <p className="text-sm font-semibold text-foreground">
                        {row.namaUser ?? "-"}
                        {row.divisiNama && (
                          <span className="ml-1 text-xs font-normal text-muted-foreground">
                            · {row.divisiNama}
                          </span>
                        )}
                      </p>
                    )}
                    <p
                      className={
                        showPemohonColumn
                          ? "text-xs font-medium text-foreground"
                          : "text-sm font-semibold text-foreground"
                      }
                    >
                      {JENIS_CUTI_LABEL[row.jenisCuti] ?? row.jenisCuti} ·{" "}
                      {row.jumlahHari} hari kerja
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatIsoDateShortId(row.tanggalMulai)}
                      {row.tanggalMulai !== row.tanggalSelesai &&
                        ` — ${formatIsoDateShortId(row.tanggalSelesai)}`}
                    </p>
                  </div>
                  <MobileStatusBadge tone={cutiStatusTones[row.status]}>
                    {STATUS_CUTI_LABEL[row.status] ?? row.status}
                  </MobileStatusBadge>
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
                    className="flex-1 motion-safe:transition-transform motion-safe:active:scale-[0.98]"
                    onClick={() => setDetailRow(row)}
                  >
                    <Eye className="mr-1.5 h-3.5 w-3.5" />
                    Detail
                  </Button>
                  {row.status === "disetujui" && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      onClick={() =>
                        window.open(`/api/cuti/${row.id}/pdf`, "_blank")
                      }
                    >
                      <FileDown className="mr-1.5 h-3.5 w-3.5" />
                      PDF
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-border/60 bg-card shadow-sm md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  {showPemohonColumn && <TableHead>Pemohon</TableHead>}
                  <TableHead>Tgl Diajukan</TableHead>
                  <TableHead>Jenis & Tanggal</TableHead>
                  <TableHead>Alasan</TableHead>
                  <TableHead>Alur Persetujuan</TableHead>
                  <TableHead>Status</TableHead>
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
                    {showPemohonColumn && (
                      <TableCell>
                        <p className="font-medium text-foreground">
                          {row.namaUser ?? "-"}
                        </p>
                        {(row.divisiNama || row.jabatanUser) && (
                          <p className="text-xs text-muted-foreground">
                            {[row.divisiNama, row.jabatanUser]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                      </TableCell>
                    )}
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {row.createdAt
                        ? new Date(row.createdAt).toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            timeZone: APP_TIME_ZONE,
                          })
                        : "-"}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium">
                          {JENIS_CUTI_LABEL[row.jenisCuti] ?? row.jenisCuti}
                        </span>
                        <Badge variant="outline" className="text-[11px]">
                          {row.jumlahHari} hr
                        </Badge>
                      </div>
                      <p className="mt-0.5 whitespace-nowrap text-xs text-muted-foreground">
                        {formatIsoDateShortId(row.tanggalMulai)}
                        {row.tanggalMulai !== row.tanggalSelesai &&
                          ` — ${formatIsoDateShortId(row.tanggalSelesai)}`}
                      </p>
                    </TableCell>
                    <TableCell className="max-w-[200px]">
                      <p className="truncate text-sm">{row.alasan ?? "-"}</p>
                      <div className="mt-0.5 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                        {row.namaDelegasi && (
                          <span className="truncate">
                            PIC: {row.namaDelegasi}
                          </span>
                        )}
                        {row.lampiranUrl && (
                          <span className="inline-flex items-center gap-0.5 text-primary">
                            <Paperclip className="h-3 w-3" />
                            Lampiran
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <CutiApprovalCompact row={row} />
                    </TableCell>
                    <TableCell>
                      <Badge className={STATUS_CUTI_BADGE[row.status] ?? ""}>
                        {STATUS_CUTI_LABEL[row.status] ?? row.status}
                      </Badge>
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
                        {row.status === "disetujui" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              window.open(`/api/cuti/${row.id}/pdf`, "_blank")
                            }
                          >
                            <FileDown className="mr-1 h-3.5 w-3.5" />
                            PDF
                          </Button>
                        )}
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

      <CutiDetailDialog
        row={detailRow}
        open={Boolean(detailRow)}
        onOpenChange={(open) => {
          if (!open) setDetailRow(null);
        }}
        onMutated={() => {
          fetchData();
          onMutated();
        }}
      />
    </div>
  );
}

export function CutiManager({
  currentUserId,
  canManageSaldo = false,
  initialTab,
  highlightId,
}: {
  currentUserId: string;
  canManageSaldo?: boolean;
  initialTab?: string | null;
  highlightId?: string | null;
}) {
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    normalizeInitialTab(initialTab),
  );
  const [refreshKey, setRefreshKey] = useState(0);
  const [saldo, setSaldo] = useState<SaldoCutiResponse | null>(null);
  const [summary, setSummary] = useState<CutiSummaryCounts | null>(null);
  const [linkedRow, setLinkedRow] = useState<CutiRow | null>(null);
  const [linkError, setLinkError] = useState(false);

  // Resolve notifications by document ID, not by the current paginated list.
  useEffect(() => {
    if (!highlightId) return;
    let cancelled = false;
    setLinkedRow(null);
    setLinkError(false);
    listPengajuanCuti({ scope: "visible", id: highlightId, pageSize: 1 })
      .then(({ rows }) => {
        if (cancelled) return;
        if (rows[0]) setLinkedRow(rows[0]);
        else setLinkError(true);
      })
      .catch(() => { if (!cancelled) setLinkError(true); });
    return () => { cancelled = true; };
  }, [highlightId]);

  const fetchMeta = useCallback(() => {
    const tahun = new Date().getFullYear();
    getCutiSummaryCounts()
      .then((result) => {
        setSummary(result);
        if (!result.canCreate) {
          setSaldo(null);
          return;
        }
        return getSaldoCuti(currentUserId, tahun)
          .then(setSaldo)
          .catch(() => setSaldo(null));
      })
      .catch(() => {
        setSummary(null);
        setSaldo(null);
      });
  }, [currentUserId]);

  useEffect(() => {
    fetchMeta();
  }, [fetchMeta, refreshKey]);

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  return (
    <div className="space-y-4">
      {/* Saldo Widget */}
      {summary?.canCreate && saldo && (saldo.tahunan || saldo.kompensasi) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {saldo.tahunan && (
            <div className="rounded-xl border border-border/60 bg-card p-4 shadow-sm">
              <p className="text-sm text-muted-foreground">Cuti Tahunan</p>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-2xl font-semibold">
                  {saldo.tahunan.sisaCuti}
                </span>
                <span className="text-sm text-muted-foreground">
                  / {saldo.tahunan.kuotaAwal} hari
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{
                    width: `${
                      saldo.tahunan.kuotaAwal > 0
                        ? Math.min(
                            100,
                            (saldo.tahunan.sisaCuti / saldo.tahunan.kuotaAwal) *
                              100,
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Terpakai: {saldo.tahunan.cutiTerpakai} · Cuti bersama:{" "}
                {saldo.tahunan.cutiBersamaTerpakai}
                {saldo.tahunan.pendingHari > 0 && (
                  <span className="font-medium text-blue-600 dark:text-blue-400">
                    {" "}
                    · Pending: {saldo.tahunan.pendingHari}
                  </span>
                )}
              </p>
            </div>
          )}
          {saldo.kompensasi && (
            <div className="rounded-xl border border-border/60 bg-card p-4 shadow-sm">
              <p className="text-sm text-muted-foreground">Cuti Kompensasi</p>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-2xl font-semibold">
                  {saldo.kompensasi.sisa}
                </span>
                <span className="text-sm text-muted-foreground">
                  / {saldo.kompensasi.kuota} hari
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{
                    width: `${
                      saldo.kompensasi.kuota > 0
                        ? Math.min(
                            100,
                            (saldo.kompensasi.sisa / saldo.kompensasi.kuota) *
                              100,
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Terpakai: {saldo.kompensasi.terpakai}
                {saldo.kompensasi.pendingHari > 0 && (
                  <span className="font-medium text-blue-600 dark:text-blue-400">
                    {" "}
                    · Pending: {saldo.kompensasi.pendingHari}
                  </span>
                )}
              </p>
            </div>
          )}
          {saldo.tahunan && (
            <div className="rounded-xl border border-border/60 bg-card p-4 shadow-sm">
              <p className="text-sm text-muted-foreground">Cuti Bersama</p>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-2xl font-semibold">
                  {saldo.tahunan.cutiBersamaTerpakai}
                </span>
                <span className="text-sm text-muted-foreground">hari</span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Memotong saldo cuti tahunan (maksimal sesuai konfigurasi)
              </p>
            </div>
          )}
        </div>
      )}

      <Tabs
        value={activeTab === "ajukan" && !summary?.canCreate ? "mine" : activeTab}
        onValueChange={(v) => setActiveTab(v as ActiveTab)}
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList className="max-md:w-full max-md:flex-nowrap max-md:justify-start max-md:overflow-x-auto md:flex-wrap">
            <TabsTrigger value="mine">
              <ListChecks className="mr-1.5 h-4 w-4" />
              Cuti Saya
              {summary && summary.myPendingCount > 0 && (
                <Badge
                  variant="secondary"
                  className="ml-1.5 h-5 rounded-full px-1.5 text-[11px]"
                >
                  {summary.myPendingCount}
                </Badge>
              )}
            </TabsTrigger>

            <TabsTrigger value="cc">
              <Users className="mr-1.5 h-4 w-4" />
              Tembusan
            </TabsTrigger>
            {summary?.canApprove && (
              <TabsTrigger value="approval">
                <CheckSquare className="mr-1.5 h-4 w-4" />
                Perlu Persetujuan
                {summary.pendingMyApprovalCount > 0 && (
                  <Badge className="ml-1.5 h-5 rounded-full bg-red-600 px-1.5 text-[11px] text-white">
                    {summary.pendingMyApprovalCount}
                  </Badge>
                )}
              </TabsTrigger>
            )}

            {summary?.canViewAll && (
              <TabsTrigger value="all">
                <Users className="mr-1.5 h-4 w-4" />
                Semua Pengajuan
                {summary.totalPendingAll > 0 && (
                  <Badge
                    variant="outline"
                    className="ml-1.5 h-5 rounded-full px-1.5 text-[11px]"
                  >
                    {summary.totalPendingAll}
                  </Badge>
                )}
              </TabsTrigger>
            )}

            {summary?.canCreate && (
              <TabsTrigger value="ajukan">
                <Plus className="mr-1.5 h-4 w-4" />
                Ajukan Cuti
              </TabsTrigger>
            )}
          </TabsList>

          {canManageSaldo && (
            <Button asChild size="sm" variant="outline">
              <Link href="/cuti/kelola">
                <Settings2 className="mr-1.5 h-4 w-4" />
                Kelola Saldo & Flow
              </Link>
            </Button>
          )}
        </div>

        <TabsContent value="mine">
          <CutiListTable
            scope="mine"
            refreshKey={refreshKey}
            highlightId={null}
            onMutated={triggerRefresh}
          />
        </TabsContent>

        <TabsContent value="cc">
          <CutiListTable scope="cc" refreshKey={refreshKey} onMutated={triggerRefresh} />
        </TabsContent>

        {summary?.canApprove && (
          <TabsContent value="approval">
            <CutiApproval
              refreshKey={refreshKey}
              highlightId={null}
              onProcessed={triggerRefresh}
            />
          </TabsContent>
        )}

        {summary?.canViewAll && (
          <TabsContent value="all">
            <CutiListTable
              scope="all"
              refreshKey={refreshKey}
              highlightId={null}
              onMutated={triggerRefresh}
            />
          </TabsContent>
        )}

        {summary?.canCreate && (
          <TabsContent value="ajukan">
            <CutiForm
              currentUserId={currentUserId}
              onSuccess={() => {
                triggerRefresh();
                setActiveTab("mine");
              }}
            />
          </TabsContent>
        )}
      </Tabs>
      {linkError && <p role="alert" className="text-sm text-muted-foreground">Pengajuan tidak ditemukan atau Anda tidak memiliki akses.</p>}
      <CutiDetailDialog row={linkedRow} open={Boolean(linkedRow)}
        onOpenChange={(open) => { if (!open) setLinkedRow(null); }}
        onMutated={triggerRefresh} />
    </div>
  );
}
