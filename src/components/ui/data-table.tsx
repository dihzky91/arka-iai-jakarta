"use client";

import { useState } from "react";
import {
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { ChevronLeft, ChevronRight, Search, TableProperties } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  searchColumnId?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  pageSize?: number;
  filterSlot?: React.ReactNode;
  /** Jika diisi, layar mobile (< md) menampilkan kartu vertikal alih-alih tabel lebar */
  renderMobileCard?: (row: TData) => React.ReactNode;
}

export function DataTable<TData, TValue>({
  columns,
  data,
  searchColumnId,
  searchPlaceholder = "Cari...",
  emptyMessage = "Tidak ada data.",
  pageSize = 10,
  filterSlot,
  renderMobileCard,
}: DataTableProps<TData, TValue>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);

  const table = useReactTable({
    data,
    columns,
    initialState: { pagination: { pageSize } },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    state: { sorting, columnFilters },
  });

  const searchCol = searchColumnId
    ? table.getColumn(searchColumnId)
    : undefined;

  const pageRows = table.getRowModel().rows;

  return (
    <div className="min-w-0 space-y-3">
      {searchCol || filterSlot ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {searchCol ? (
            <div className="relative w-full sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={(searchCol.getFilterValue() as string) ?? ""}
                onChange={(e) => searchCol.setFilterValue(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="pl-9"
              />
            </div>
          ) : (
            <div />
          )}
          {filterSlot ? (
            <div className="flex flex-wrap items-center gap-2">
              {filterSlot}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Mobile Card View (jika disediakan) */}
      {renderMobileCard || pageRows.length === 0 ? (
        <div className="space-y-2.5 md:hidden">
          {pageRows.length > 0 ? (
            pageRows.map((row) => (
              <div key={row.id} className="min-w-0">{renderMobileCard?.(row.original)}</div>
            ))
          ) : (
            <div className="rounded-xl border border-border/60 bg-card p-4 shadow-sm">
              <EmptyState
                icon={TableProperties}
                title="Tidak ada data"
                description={emptyMessage}
                className="min-h-40"
              />
            </div>
          )}
        </div>
      ) : null}

      {/* Desktop Table (atau fallback di semua ukuran jika tidak ada renderMobileCard) */}
      <div
        className={
          renderMobileCard || pageRows.length === 0
            ? "hidden min-w-0 overflow-x-auto rounded-xl border border-border/60 bg-card shadow-sm md:block"
            : "min-w-0 overflow-x-auto rounded-xl border border-border/60 bg-card shadow-sm"
        }
      >
        <Table className="min-w-[42rem]" scrollLabel={renderMobileCard ? undefined : "Tabel data, dapat digulir mendatar"}>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {pageRows.length > 0 ? (
              pageRows.map((row) => (
                <TableRow
                  key={row.id}
                  className="transition-colors hover:bg-muted/30"
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="p-4">
                  <EmptyState
                    icon={TableProperties}
                    title="Tidak ada data"
                    description={emptyMessage}
                    className="min-h-44"
                  />
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="text-muted-foreground" aria-live="polite">
          {table.getFilteredRowModel().rows.length} baris
          {table.getPageCount() > 1 ? (
            <span>
              {" "}
              · Halaman {table.getState().pagination.pageIndex + 1} /{" "}
              {table.getPageCount()}
            </span>
          ) : null}
        </div>
        {table.getPageCount() > 1 ? (
          <nav aria-label="Paginasi tabel" className="flex flex-wrap items-center gap-2 max-md:grid max-md:grid-cols-2 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              className="max-md:min-h-[44px]"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
            >
              <ChevronLeft className="h-4 w-4" />
              Sebelumnya
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="max-md:min-h-[44px]"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
            >
              Berikutnya
              <ChevronRight className="h-4 w-4" />
            </Button>
          </nav>
        ) : null}
      </div>
    </div>
  );
}
