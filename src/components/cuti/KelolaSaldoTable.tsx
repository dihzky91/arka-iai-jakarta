"use client";

import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { Pencil, RefreshCw, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getAllSaldoCuti,
  koreksiSaldoBatch,
  syncSaldoKaryawanBaru,
  type SaldoCutiRow,
} from "@/server/actions/saldoCuti";

export function KelolaSaldoTable() {
  const currentYear = new Date().getFullYear();
  const [tahun, setTahun] = useState(currentYear);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [editingRow, setEditingRow] = useState<SaldoCutiRow | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    kuotaAwal: 12,
    cutiTerpakai: 0,
    cutiBersamaTerpakai: 0,
    kompensasiKuota: 2,
    kompensasiTerpakai: 0,
    catatan: "",
  });

  const [data, setData] = useState<{
    rows: SaldoCutiRow[];
    total: number;
    missingActiveUsersCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
  } | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getAllSaldoCuti(tahun, { page, pageSize: 50 });
      setData(res);
    } catch {
      toast.error("Gagal memuat data saldo.");
    } finally {
      setLoading(false);
    }
  }, [tahun, page]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSyncMissing = async () => {
    setSyncing(true);
    try {
      const res = await syncSaldoKaryawanBaru({ tahun });
      if (res.ok) {
        toast.success(res.data.pesan);
        fetchData();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error("Gagal menyinkronkan saldo karyawan baru.");
    } finally {
      setSyncing(false);
    }
  };

  const openEdit = (row: SaldoCutiRow) => {
    setEditingRow(row);
    setEditForm({
      kuotaAwal: row.kuotaAwal,
      cutiTerpakai: row.cutiTerpakai,
      cutiBersamaTerpakai: row.cutiBersamaTerpakai,
      kompensasiKuota: row.kompensasiKuota ?? 2,
      kompensasiTerpakai: row.kompensasiTerpakai ?? 0,
      catatan: "",
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    setSavingEdit(true);
    try {
      const res = await koreksiSaldoBatch({
        userId: editingRow.userId,
        tahun,
        ...editForm,
      });
      if (res.ok) {
        toast.success(`Saldo ${editingRow.namaLengkap ?? "karyawan"} berhasil diperbarui.`);
        setEditingRow(null);
        fetchData();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error("Gagal menyimpan koreksi saldo.");
    } finally {
      setSavingEdit(false);
    }
  };

  const previewSisaTahunan = Math.max(
    0,
    editForm.kuotaAwal - editForm.cutiTerpakai - editForm.cutiBersamaTerpakai,
  );
  const previewSisaKomp = Math.max(
    0,
    editForm.kompensasiKuota - editForm.kompensasiTerpakai,
  );

  return (
    <>
      <Card>
        <CardHeader className="flex flex-col gap-3 border-b border-border/60 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Saldo Cuti Karyawan</CardTitle>
            <CardDescription>
              Lihat, sinkronkan karyawan baru, dan koreksi saldo cuti untuk tahun yang dipilih.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleSyncMissing}
              disabled={syncing}
            >
              <RefreshCw
                className={`mr-1.5 h-4 w-4 ${syncing ? "animate-spin" : ""}`}
              />
              {syncing ? "Menyinkronkan..." : "Sync Karyawan Baru"}
            </Button>
            <Input
              type="number"
              min={2020}
              max={2100}
              value={tahun}
              onChange={(e) => {
                setTahun(Number(e.target.value));
                setPage(1);
              }}
              className="w-24"
            />
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          {/* Banner jika ada karyawan aktif yang belum punya saldo */}
          {!loading && data && data.missingActiveUsersCount > 0 && (
            <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200 sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">
                    {data.missingActiveUsersCount} karyawan aktif belum memiliki saldo cuti tahun {tahun}.
                  </p>
                  <p className="text-xs opacity-90">
                    Klik &ldquo;Sync Karyawan Baru&rdquo; untuk membuatkan saldo otomatis tanpa mengubah saldo karyawan yang sudah ada.
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                onClick={handleSyncMissing}
                disabled={syncing}
                className="shrink-0"
              >
                <RefreshCw
                  className={`mr-1.5 h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                />
                Sync Sekarang
              </Button>
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : !data || data.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Belum ada data saldo untuk tahun {tahun}. Klik &ldquo;Sync Karyawan Baru&rdquo; atau buka tab Generate Saldo.
            </p>
          ) : (
            <div className="space-y-4">
              {/* Mobile Card List */}
              <div className="space-y-3 md:hidden">
                {data.rows.map((row) => (
                  <div
                    key={row.userId}
                    className="space-y-2.5 rounded-2xl border border-border/60 bg-card p-4 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {row.namaLengkap ?? "-"}
                        </p>
                        {(row.divisiNama || row.jabatan) && (
                          <p className="truncate text-xs text-muted-foreground">
                            {[row.divisiNama, row.jabatan]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="shrink-0"
                        onClick={() => openEdit(row)}
                      >
                        <Pencil className="mr-1 h-3.5 w-3.5" />
                        Koreksi
                      </Button>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-muted/35 p-2.5 text-center text-xs">
                      <div>
                        <p className="text-[10px] text-muted-foreground">
                          Kuota
                        </p>
                        <p className="font-semibold">{row.kuotaAwal}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">
                          Terpakai
                        </p>
                        <p className="font-semibold">
                          {row.cutiTerpakai} (+{row.cutiBersamaTerpakai} CB)
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">
                          Sisa
                        </p>
                        <p
                          className={
                            row.sisaCuti <= 2
                              ? "font-bold text-destructive"
                              : "font-bold text-emerald-700 dark:text-emerald-400"
                          }
                        >
                          {row.sisaCuti}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden overflow-x-auto rounded-xl border border-border/60 bg-card shadow-sm md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nama Karyawan</TableHead>
                      <TableHead className="text-center">Kuota</TableHead>
                      <TableHead className="text-center">Terpakai</TableHead>
                      <TableHead className="text-center">Cuti Bersama</TableHead>
                      <TableHead className="text-center">Sisa Tahunan</TableHead>
                      <TableHead className="text-center">Kompensasi</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.rows.map((row) => (
                      <TableRow
                        key={row.userId}
                        className="transition-colors hover:bg-muted/40"
                      >
                        <TableCell>
                          <p className="font-medium text-foreground">
                            {row.namaLengkap ?? "-"}
                          </p>
                          {(row.divisiNama || row.jabatan) && (
                            <p className="text-xs text-muted-foreground">
                              {[row.divisiNama, row.jabatan]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-center">{row.kuotaAwal}</TableCell>
                        <TableCell className="text-center">{row.cutiTerpakai}</TableCell>
                        <TableCell className="text-center">
                          {row.cutiBersamaTerpakai}
                        </TableCell>
                        <TableCell className="text-center">
                          <span
                            className={
                              row.sisaCuti <= 2
                                ? "font-semibold text-destructive"
                                : "font-medium"
                            }
                          >
                            {row.sisaCuti}
                          </span>
                        </TableCell>
                        <TableCell className="text-center">
                          {row.kompensasiSisa !== null
                            ? `${row.kompensasiSisa}/${row.kompensasiKuota}`
                            : "-"}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEdit(row)}
                          >
                            <Pencil className="mr-1 h-3.5 w-3.5" />
                            Koreksi
                          </Button>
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

      {/* Dialog Koreksi Saldo */}
      <Dialog
        open={Boolean(editingRow)}
        onOpenChange={(open) => {
          if (!open) setEditingRow(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Koreksi Saldo Cuti ({tahun})</DialogTitle>
            <DialogDescription>
              Sesuaikan kuota atau pemakaian cuti untuk{" "}
              <strong>{editingRow?.namaLengkap ?? "karyawan"}</strong> (mis. pro-rata
              karyawan baru atau penyesuaian HRD).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-3.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Cuti Tahunan
              </p>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="k-kuotaAwal">Kuota Awal</Label>
                  <Input
                    id="k-kuotaAwal"
                    type="number"
                    min={0}
                    max={60}
                    value={editForm.kuotaAwal}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        kuotaAwal: Number(e.target.value),
                      }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="k-terpakai">Terpakai</Label>
                  <Input
                    id="k-terpakai"
                    type="number"
                    min={0}
                    max={60}
                    value={editForm.cutiTerpakai}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        cutiTerpakai: Number(e.target.value),
                      }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="k-cb">Cuti Bersama</Label>
                  <Input
                    id="k-cb"
                    type="number"
                    min={0}
                    max={30}
                    value={editForm.cutiBersamaTerpakai}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        cutiBersamaTerpakai: Number(e.target.value),
                      }))
                    }
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Sisa cuti tahunan setelah koreksi:{" "}
                <strong className="text-foreground">
                  {previewSisaTahunan} hari
                </strong>
              </p>
            </div>

            <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-3.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Cuti Kompensasi
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="k-kompKuota">Kuota Kompensasi</Label>
                  <Input
                    id="k-kompKuota"
                    type="number"
                    min={0}
                    max={30}
                    value={editForm.kompensasiKuota}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        kompensasiKuota: Number(e.target.value),
                      }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="k-kompTerpakai">Terpakai</Label>
                  <Input
                    id="k-kompTerpakai"
                    type="number"
                    min={0}
                    max={30}
                    value={editForm.kompensasiTerpakai}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        kompensasiTerpakai: Number(e.target.value),
                      }))
                    }
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Sisa cuti kompensasi setelah koreksi:{" "}
                <strong className="text-foreground">
                  {previewSisaKomp} hari
                </strong>
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="k-catatan">Catatan Koreksi (Opsional)</Label>
              <Textarea
                id="k-catatan"
                rows={2}
                maxLength={300}
                placeholder="Contoh: Pro-rata masuk bulan Juli / penyesuaian manual..."
                value={editForm.catatan}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, catatan: e.target.value }))
                }
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingRow(null)}
                disabled={savingEdit}
              >
                Batal
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit ? "Menyimpan..." : "Simpan Koreksi"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
