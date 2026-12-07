"use client";

import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { PenilaianListRow, PeriodeRow } from "@/server/actions/penilaianKinerja";

interface PenilaianTableProps {
  data: PenilaianListRow[];
  total: number;
  periodes: PeriodeRow[];
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  submitted: "Disubmit",
  reviewed: "Direview",
  finalized: "Final",
};

const STATUS_VARIANTS: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
  draft: "outline",
  submitted: "secondary",
  reviewed: "default",
  finalized: "default",
};

export function PenilaianTable({ data, total, periodes }: PenilaianTableProps) {
  const router = useRouter();

  return (
    <div className="space-y-4">
      <div className="text-sm text-muted-foreground">
        Total: {total} penilaian
      </div>

      {/* Mobile Card List */}
      <div className="space-y-3 md:hidden">
        {data.length === 0 ? (
          <div className="rounded-xl border border-dashed py-8 text-center text-sm text-muted-foreground">
            Belum ada data penilaian.
          </div>
        ) : (
          data.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => router.push(`/penilaian-kinerja/${row.id}`)}
              className="w-full space-y-2.5 rounded-2xl border border-border/60 bg-card p-4 text-left shadow-xs transition hover:border-primary/40 active:scale-[0.99]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {row.namaKaryawan}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[row.jabatan, row.divisiNama].filter(Boolean).join(" · ") ||
                      "-"}
                  </p>
                </div>
                <Badge
                  variant={STATUS_VARIANTS[row.status] ?? "outline"}
                  className="shrink-0"
                >
                  {STATUS_LABELS[row.status] ?? row.status}
                </Badge>
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-xl bg-muted/35 p-2.5 text-center">
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">
                    Tugas
                  </p>
                  <p className="font-mono text-sm font-medium">
                    {row.totalNilaiTugas
                      ? parseFloat(row.totalNilaiTugas).toFixed(1)
                      : "-"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">
                    Perilaku
                  </p>
                  <p className="font-mono text-sm font-medium">
                    {row.totalNilaiPerilaku
                      ? parseFloat(row.totalNilaiPerilaku).toFixed(1)
                      : "-"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">
                    Akhir
                  </p>
                  <p className="font-mono text-sm font-bold text-primary">
                    {row.nilaiAkhir
                      ? parseFloat(row.nilaiAkhir).toFixed(1)
                      : "-"}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{row.periodeNama}</span>
                <span>Penilai: {row.namaPenilai}</span>
              </div>
            </button>
          ))
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-x-auto rounded-xl border border-border/60 md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Karyawan</TableHead>
              <TableHead>Jabatan</TableHead>
              <TableHead>Divisi</TableHead>
              <TableHead>Periode</TableHead>
              <TableHead className="text-center">Tugas</TableHead>
              <TableHead className="text-center">Perilaku</TableHead>
              <TableHead className="text-center">Akhir</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Penilai</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={9}
                  className="text-center text-muted-foreground py-8"
                >
                  Belum ada data penilaian.
                </TableCell>
              </TableRow>
            ) : (
              data.map((row) => (
                <TableRow
                  key={row.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => router.push(`/penilaian-kinerja/${row.id}`)}
                >
                  <TableCell className="font-medium">
                    {row.namaKaryawan}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {row.jabatan ?? "-"}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {row.divisiNama ?? "-"}
                  </TableCell>
                  <TableCell>{row.periodeNama}</TableCell>
                  <TableCell className="text-center font-mono">
                    {row.totalNilaiTugas
                      ? parseFloat(row.totalNilaiTugas).toFixed(1)
                      : "-"}
                  </TableCell>
                  <TableCell className="text-center font-mono">
                    {row.totalNilaiPerilaku
                      ? parseFloat(row.totalNilaiPerilaku).toFixed(1)
                      : "-"}
                  </TableCell>
                  <TableCell className="text-center font-mono font-semibold">
                    {row.nilaiAkhir
                      ? parseFloat(row.nilaiAkhir).toFixed(1)
                      : "-"}
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANTS[row.status] ?? "outline"}>
                      {STATUS_LABELS[row.status] ?? row.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm">
                    {row.namaPenilai}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
