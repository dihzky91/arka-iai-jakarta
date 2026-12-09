"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { type ColumnDef } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { Search, CalendarDays, SlidersHorizontal } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { MobileBottomSheet } from "@/components/ui/mobile-bottom-sheet";
import { MobileStatusBadge } from "@/components/ui/mobile-status-badge";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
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
import { listKegiatan } from "@/server/actions/ppl-evaluasi/kegiatan";
import type {
  KategoriPpl,
  KegiatanRow,
  PaginatedResult,
  StatusPpl,
} from "@/server/actions/ppl-evaluasi/types";

const KATEGORI_OPTIONS: KategoriPpl[] = [
  "Perpajakan",
  "Sistem Informasi & Softskill",
  "Akuntansi Keuangan",
  "Audit",
  "Akuntansi Syariah",
  "Akuntansi Manajemen",
  "Akuntansi Manajemen dan Manajemen Keuangan",
  "Akuntansi Perpajakan",
  "Manajemen Keuangan",
  "Akuntansi Keuangan & Softskill",
  "Akuntansi Keuangan dan Manajemen Keuangan",
  "Manajemen Strategik",
  "SAK & PSAK",
];

const STATUS_OPTIONS: { value: StatusPpl; label: string }[] = [
  { value: "aktif", label: "Aktif" },
  { value: "archived", label: "Diarsipkan" },
];

interface KegiatanListClientProps {
  initialData: PaginatedResult<KegiatanRow>;
}

export function KegiatanListClient({ initialData }: KegiatanListClientProps) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [search, setSearch] = useState("");
  const [kategori, setKategori] = useState<KategoriPpl | "all">("all");
  const [status, setStatus] = useState<StatusPpl | "all">("all");
  const [page, setPage] = useState(1);
  const [filterOpen, setFilterOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const fetchData = useCallback(
    (opts: {
      search?: string;
      kategori?: KategoriPpl | "all";
      status?: StatusPpl | "all";
      page?: number;
    }) => {
      startTransition(async () => {
        const result = await listKegiatan({
          page: opts.page ?? 1,
          pageSize: 10,
          search: opts.search || undefined,
          kategori: opts.kategori && opts.kategori !== "all" ? opts.kategori : undefined,
          status: opts.status && opts.status !== "all" ? opts.status : undefined,
        });
        setData(result);
      });
    },
    [],
  );

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    fetchData({ search, kategori, status, page: 1 });
  }

  function handleKategoriChange(value: string) {
    const newKategori = value as KategoriPpl | "all";
    setKategori(newKategori);
    setPage(1);
    fetchData({ search, kategori: newKategori, status, page: 1 });
  }

  function handleStatusChange(value: string) {
    const newStatus = value as StatusPpl | "all";
    setStatus(newStatus);
    setPage(1);
    fetchData({ search, kategori, status: newStatus, page: 1 });
  }

  function handlePageChange(newPage: number) {
    setPage(newPage);
    fetchData({ search, kategori, status, page: newPage });
  }

  function applyMobileFilters(nextKategori: KategoriPpl | "all", nextStatus: StatusPpl | "all") {
    setKategori(nextKategori);
    setStatus(nextStatus);
    setPage(1);
    setFilterOpen(false);
    fetchData({ search, kategori: nextKategori, status: nextStatus, page: 1 });
  }

  const columns = useMemo<ColumnDef<KegiatanRow>[]>(
    () => [
      {
        accessorKey: "namaKegiatan",
        header: "Nama Kegiatan",
        cell: ({ row }) => (
          <button
            onClick={() => router.push(`/ppl-evaluasi/${row.original.id}`)}
            className="text-left font-medium hover:underline cursor-pointer"
          >
            {row.original.namaKegiatan}
          </button>
        ),
      },
      {
        accessorKey: "kategoriPpl",
        header: "Kategori PPL",
        cell: ({ row }) => (
          <Badge variant="secondary">{row.original.kategoriPpl}</Badge>
        ),
      },
      {
        accessorKey: "tanggalMulai",
        header: "Tanggal",
        cell: ({ row }) => {
          const mulai = row.original.tanggalMulai;
          const selesai = row.original.tanggalSelesai;
          const formatDate = (d: string) => {
            try {
              return format(new Date(d), "d MMM yyyy", { locale: localeId });
            } catch {
              return d;
            }
          };
          if (mulai === selesai) {
            return <span className="text-sm">{formatDate(mulai)}</span>;
          }
          return (
            <span className="text-sm">
              {formatDate(mulai)} – {formatDate(selesai)}
            </span>
          );
        },
      },
      {
        accessorKey: "skp",
        header: "SKP",
        cell: ({ row }) => (
          <span className="tabular-nums font-medium">{row.original.skp}</span>
        ),
      },
      {
        accessorKey: "statusEvent",
        header: "Status",
        cell: ({ row }) => {
          const status = row.original.statusEvent;
          return (
            <Badge
              variant={status === "aktif" ? "default" : "outline"}
            >
              {status === "aktif" ? "Aktif" : "Diarsipkan"}
            </Badge>
          );
        },
      },
    ],
    [router],
  );

  return (
    <Card className="rounded-[24px]">
      <CardContent className="pt-6">
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <form onSubmit={handleSearchSubmit} className="relative w-full max-w-sm">
              <Search className="absolute left-3 top-1/2 hidden -translate-y-1/2 h-4 w-4 text-muted-foreground md:block" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari kegiatan..."
                aria-label="Cari kegiatan"
                className="max-md:pr-11 md:pl-9"
                onBlur={() => {
                  if (window.matchMedia("(min-width: 48rem)").matches && search !== "") {
                    fetchData({ search, kategori, status, page: 1 });
                    setPage(1);
                  }
                }}
              />
              <Button type="submit" variant="ghost" className="absolute inset-y-0 right-0 h-full min-w-[44px] md:hidden" aria-label="Cari" disabled={isPending}>
                <Search />
              </Button>
            </form>
            <div className="md:hidden">
              <MobileBottomSheet
                open={filterOpen}
                onOpenChange={setFilterOpen}
                title="Filter Kegiatan PPL"
                description="Saring kegiatan berdasarkan kategori dan status."
                trigger={<Button variant="outline" className="min-h-[44px] w-full" disabled={isPending}><SlidersHorizontal /> Filter{kategori !== "all" || status !== "all" ? " aktif" : ""}</Button>}
              >
                <form
                  className="grid min-w-0 gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const fields = new FormData(event.currentTarget);
                    applyMobileFilters(fields.get("kategori") as KategoriPpl | "all", fields.get("status") as StatusPpl | "all");
                  }}
                >
                  <label className="grid min-w-0 gap-1 text-sm font-medium">
                    Kategori
                    <select name="kategori" defaultValue={kategori} className="min-h-[44px] w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base">
                      <option value="all">Semua Kategori</option>
                      {KATEGORI_OPTIONS.map((option) => <option key={option}>{option}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm font-medium">
                    Status
                    <select name="status" defaultValue={status} className="min-h-[44px] w-full rounded-xl border border-input bg-background px-3 text-base">
                      <option value="all">Semua Status</option>
                      {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => applyMobileFilters("all", "all")}>Reset</Button>
                    <Button type="submit" className="min-h-[44px] flex-1">Terapkan Filter</Button>
                  </div>
                </form>
              </MobileBottomSheet>
            </div>
            <Select value={kategori} onValueChange={handleKategoriChange}>
              <SelectTrigger className="hidden w-[220px] md:flex">
                <SelectValue placeholder="Semua Kategori" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Kategori</SelectItem>
                {KATEGORI_OPTIONS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={handleStatusChange}>
              <SelectTrigger className="hidden w-[160px] md:flex">
                <SelectValue placeholder="Semua Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Status</SelectItem>
                {STATUS_OPTIONS.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Table */}
          <div className={isPending ? "opacity-60 pointer-events-none" : ""}>
            <DataTable
              columns={columns}
              data={data.data}
              emptyMessage="Belum ada kegiatan PPL. Klik 'Tambah Kegiatan' untuk memulai."
              renderMobileCard={(item) => (
                <div className="space-y-3 rounded-xl border border-border/60 bg-card p-3.5 shadow-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 wrap-anywhere text-sm font-semibold">{item.namaKegiatan}</p>
                    <MobileStatusBadge tone={item.statusEvent === "aktif" ? "success" : "draft"}>{item.statusEvent === "aktif" ? "Aktif" : "Diarsipkan"}</MobileStatusBadge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge variant="secondary">{item.kategoriPpl}</Badge><span>{item.skp} SKP</span></div>
                  <p className="text-xs text-muted-foreground">{item.tanggalMulai}{item.tanggalMulai !== item.tanggalSelesai ? ` – ${item.tanggalSelesai}` : ""}</p>
                  <Button variant="outline" className="min-h-[44px] w-full" onClick={() => router.push(`/ppl-evaluasi/${item.id}`)}>Detail Kegiatan</Button>
                </div>
              )}
              pageSize={data.pageSize}
            />
          </div>

          {/* Server-side Pagination */}
          {data.totalPages > 1 && (
            <div className="flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div className="text-muted-foreground">
                {data.total} kegiatan · Halaman {data.page} / {data.totalPages}
              </div>
              <nav aria-label="Paginasi kegiatan PPL" className="flex flex-wrap items-center gap-2 max-md:grid max-md:grid-cols-2 sm:justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  className="max-md:min-h-[44px]"
                  onClick={() => handlePageChange(page - 1)}
                  disabled={page <= 1 || isPending}
                >
                  Sebelumnya
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="max-md:min-h-[44px]"
                  onClick={() => handlePageChange(page + 1)}
                  disabled={page >= data.totalPages || isPending}
                >
                  Berikutnya
                </Button>
              </nav>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
