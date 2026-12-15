"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";
import { Plus, Trash2, Info, CalendarSync, Upload, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  listCutiBersama,
  createCutiBersama,
  deleteCutiBersama,
  toggleMemotongSaldo,
  getKonfigurasiCuti,
  previewKalenderLibur,
  importKalenderLibur,
  type PreviewKalenderLiburItem,
} from "@/server/actions/saldoCuti";
import type { CutiBersama } from "@/server/db/schema";

type ImportRowState = PreviewKalenderLiburItem & { selected: boolean };

export function CutiBersamaManager() {
  const currentYear = new Date().getFullYear();
  const [tahun, setTahun] = useState(currentYear);
  const [rows, setRows] = useState<CutiBersama[]>([]);
  const [kuotaTahunan, setKuotaTahunan] = useState(12);
  const [maksimalPotong, setMaksimalPotong] = useState(2);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [confirmToggleTarget, setConfirmToggleTarget] = useState<{
    id: number;
    keterangan: string;
    tanggal: string;
  } | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const [importSubmitting, setImportSubmitting] = useState(false);
  const [importRows, setImportRows] = useState<ImportRowState[]>([]);
  const icsInputRef = useRef<HTMLInputElement | null>(null);
  const [form, setForm] = useState({ tanggal: "", keterangan: "" });

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [data, config] = await Promise.all([
        listCutiBersama(tahun),
        getKonfigurasiCuti(tahun),
      ]);
      setRows(data);
      setKuotaTahunan(config.kuotaCutiTahunan);
      setMaksimalPotong(config.maksimalPotongCutiBersama);
    } catch {
      toast.error("Gagal memuat data cuti bersama.");
    } finally {
      setLoading(false);
    }
  }, [tahun]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await createCutiBersama({
        tahun,
        tanggal: form.tanggal,
        keterangan: form.keterangan,
      });
      if (res.ok) {
        toast.success(res.data.pesan);
        setForm({ tanggal: "", keterangan: "" });
        setShowForm(false);
        fetchData();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error("Gagal menambah cuti bersama.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (deleteId === null) return;
    setSubmitting(true);
    try {
      const res = await deleteCutiBersama(deleteId);
      if (res.ok) {
        toast.success("Cuti bersama dihapus.");
        setDeleteId(null);
        fetchData();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error("Gagal menghapus cuti bersama.");
    } finally {
      setSubmitting(false);
    }
  };

  const totalMemotong = rows.filter((r) => r.memotongSaldo).length;
  const totalLiburSaja = rows.filter((r) => !r.memotongSaldo).length;

  const executeToggle = async (id: number, targetValue: boolean) => {
    const res = await toggleMemotongSaldo({ id, memotongSaldo: targetValue });
    if (res.ok) {
      toast.success("Status pemotongan diperbarui.");
      fetchData();
    } else {
      toast.error(res.error);
    }
  };

  const handleToggle = async (row: CutiBersama) => {
    const nextValue = !row.memotongSaldo;
    if (nextValue && totalMemotong >= maksimalPotong) {
      setConfirmToggleTarget({
        id: row.id,
        keterangan: row.keterangan,
        tanggal: row.tanggal,
      });
      return;
    }
    await executeToggle(row.id, nextValue);
  };

  const loadImportPreview = async (
    payload: { source: "google_id" } | { source: "ics_text"; icsContent: string },
  ) => {
    setImportLoading(true);
    try {
      const res = await previewKalenderLibur({ tahun, ...payload });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setImportRows(
        res.items.map((item) => ({
          ...item,
          selected: !item.sudahTerdaftar,
        })),
      );
    } catch {
      toast.error("Gagal memuat preview kalender libur.");
    } finally {
      setImportLoading(false);
    }
  };

  const handleIcsFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const icsContent = await file.text();
      await loadImportPreview({ source: "ics_text", icsContent });
    } catch {
      toast.error("Gagal membaca file .ics.");
    }
  };

  const handleConfirmImport = async () => {
    const selectedItems = importRows
      .filter((r) => r.selected && !r.sudahTerdaftar)
      .map((r) => ({
        tanggal: r.tanggal,
        keterangan: r.keterangan.trim(),
        jenis: r.jenis,
        memotongSaldo: r.jenis === "cuti_bersama" ? r.memotongSaldo : false,
      }));

    if (selectedItems.length === 0) {
      toast.error("Pilih minimal satu tanggal baru untuk disimpan.");
      return;
    }

    setImportSubmitting(true);
    try {
      const res = await importKalenderLibur({ tahun, items: selectedItems });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        `Berhasil menyimpan ${res.data.nationalHolidaysAdded} Libur Nasional dan ${res.data.cutiBersamaAdded} Cuti Bersama (${res.data.cutiBersamaPotongSaldo} potong saldo).`,
      );
      setShowImport(false);
      setImportRows([]);
      fetchData();
    } catch {
      toast.error("Gagal menyimpan hasil import kalender.");
    } finally {
      setImportSubmitting(false);
    }
  };

  const selectedImportRows = importRows.filter((r) => r.selected && !r.sudahTerdaftar);
  const selectedImportPotongCount = selectedImportRows.filter(
    (r) => r.jenis === "cuti_bersama" && r.memotongSaldo,
  ).length;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 border-b border-border/60 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Cuti Bersama Tahun {tahun}</CardTitle>
            <CardDescription>
              Kelola tanggal cuti bersama nasional dan dampaknya terhadap saldo karyawan.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={2020}
              max={2100}
              value={tahun}
              onChange={(e) => setTahun(Number(e.target.value))}
              className="w-24"
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setImportRows([]);
                setShowImport(true);
              }}
            >
              <CalendarSync className="mr-1 h-4 w-4" />
              Import Kalender
            </Button>
            <Button size="sm" onClick={() => setShowForm(true)}>
              <Plus className="mr-1 h-4 w-4" />
              Tambah
            </Button>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {/* Summary */}
          {rows.length > 0 && (
            <div className="mb-4 flex items-center gap-4 rounded-lg border border-border/60 bg-muted/30 p-3 text-sm">
              <Info className="h-4 w-4 text-muted-foreground shrink-0" />
              <span>
                Total: <strong>{rows.length}</strong> hari ·
                Memotong saldo: <strong>{totalMemotong}</strong> hari ·
                Libur saja: <strong>{totalLiburSaja}</strong> hari ·
                Sisa cuti tahunan karyawan: <strong>{kuotaTahunan - totalMemotong}</strong> hari
              </span>
            </div>
          )}

          {loading ? (
            <p className="text-sm text-muted-foreground">Memuat...</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada cuti bersama untuk tahun {tahun}.</p>
          ) : (
            <>
              {/* Mobile Card List */}
              <div className="space-y-3 md:hidden">
                {rows.map((row) => (
                  <div
                    key={row.id}
                    className="space-y-2.5 rounded-2xl border border-border/60 bg-card p-4 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {row.keterangan}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(row.tanggal + "T00:00:00").toLocaleDateString(
                            "id-ID",
                            {
                              weekday: "short",
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            },
                          )}
                        </p>
                      </div>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => setDeleteId(row.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className="flex items-center justify-between rounded-xl bg-muted/35 px-3 py-2 text-xs">
                      <span className="text-muted-foreground">
                        Potong Saldo Cuti
                      </span>
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={row.memotongSaldo}
                          onCheckedChange={() => handleToggle(row)}
                        />
                        <Badge
                          className={
                            row.memotongSaldo
                              ? "bg-red-100 text-red-800"
                              : "bg-gray-100 text-gray-800"
                          }
                        >
                          {row.memotongSaldo ? "Ya" : "Tidak"}
                        </Badge>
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
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Keterangan</TableHead>
                    <TableHead>Potong Saldo</TableHead>
                    <TableHead>Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id} className="transition-colors hover:bg-muted/40">
                      <TableCell>
                        {new Date(row.tanggal + "T00:00:00").toLocaleDateString("id-ID", {
                          weekday: "short",
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </TableCell>
                      <TableCell>{row.keterangan}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={row.memotongSaldo}
                            onCheckedChange={() => handleToggle(row)}
                          />
                          <Badge className={row.memotongSaldo ? "bg-red-100 text-red-800" : "bg-gray-100 text-gray-800"}>
                            {row.memotongSaldo ? "Ya" : "Tidak"}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleteId(row.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Dialog Tambah */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah Cuti Bersama</DialogTitle>
            <DialogDescription>
              Tambahkan tanggal cuti bersama. Jika batas maksimal pemotongan belum tercapai,
              saldo seluruh karyawan akan otomatis berkurang.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-2">
              <Label>Tanggal</Label>
              <Input
                type="date"
                value={form.tanggal}
                onChange={(e) => setForm((f) => ({ ...f, tanggal: e.target.value }))}
                required
              />
            </div>
            <div className="space-y-2">
              <Label>Keterangan</Label>
              <Input
                placeholder="Contoh: Cuti Bersama Idul Fitri"
                value={form.keterangan}
                onChange={(e) => setForm((f) => ({ ...f, keterangan: e.target.value }))}
                maxLength={200}
                required
              />
            </div>
            <DialogFooter>
              <Button variant="outline" type="button" onClick={() => setShowForm(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Menyimpan..." : "Simpan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Hapus */}
      <Dialog open={deleteId !== null} onOpenChange={() => setDeleteId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Cuti Bersama</DialogTitle>
            <DialogDescription>
              Yakin ingin menghapus tanggal cuti bersama ini? Jika tanggal ini memotong saldo,
              saldo seluruh karyawan akan dikembalikan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>
              Batal
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={submitting}>
              {submitting ? "Menghapus..." : "Hapus"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Soft Warning Toggle Melebihi Batas */}
      <Dialog
        open={confirmToggleTarget !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmToggleTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              Melebihi Batas Konfigurasi
            </DialogTitle>
            <DialogDescription>
              Mengaktifkan pemotongan saldo untuk{" "}
              <strong>{confirmToggleTarget?.keterangan}</strong> (
              {confirmToggleTarget?.tanggal}) akan membuat total cuti bersama yang
              memotong saldo menjadi <strong>{totalMemotong + 1} hari</strong>,
              melebihi batas konfigurasi saat ini (<strong>{maksimalPotong} hari</strong>).
              Tetap lanjutkan?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmToggleTarget(null)}>
              Batal
            </Button>
            <Button
              onClick={async () => {
                if (!confirmToggleTarget) return;
                const targetId = confirmToggleTarget.id;
                setConfirmToggleTarget(null);
                await executeToggle(targetId, true);
              }}
            >
              Ya, Tetap Potong Saldo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Preview & Import Kalender Libur */}
      <Dialog
        open={showImport}
        onOpenChange={(open) => {
          if (!importSubmitting) setShowImport(open);
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Import & Review Kalender Libur ({tahun})</DialogTitle>
            <DialogDescription>
              Ambil daftar libur nasional dari Google Calendar Indonesia atau upload file{" "}
              <code>.ics</code>, lalu review jenis libur dan status potong saldo sebelum
              disimpan.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => loadImportPreview({ source: "google_id" })}
              disabled={importLoading || importSubmitting}
            >
              <CalendarSync className="mr-1.5 h-4 w-4" />
              {importLoading ? "Mengambil..." : "Ambil Kalender Libur Indonesia"}
            </Button>
            <input
              ref={icsInputRef}
              type="file"
              accept=".ics,text/calendar"
              className="hidden"
              onChange={handleIcsFileChange}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => icsInputRef.current?.click()}
              disabled={importLoading || importSubmitting}
            >
              <Upload className="mr-1.5 h-4 w-4" />
              Upload File .ics
            </Button>
          </div>

          {importRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs">
                <span>
                  Terdeteksi <strong>{importRows.length}</strong> tanggal · Dipilih:{" "}
                  <strong>{selectedImportRows.length}</strong> baru · Potong saldo baru:{" "}
                  <strong>{selectedImportPotongCount}</strong> hari
                </span>
                {totalMemotong + selectedImportPotongCount > maksimalPotong && (
                  <span className="flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Total potong ({totalMemotong + selectedImportPotongCount} hari) melebihi
                    batas konfigurasi ({maksimalPotong} hari)
                  </span>
                )}
              </div>

              <div className="max-h-80 overflow-y-auto rounded-lg border border-border/60">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">Pilih</TableHead>
                      <TableHead className="w-32">Tanggal</TableHead>
                      <TableHead>Keterangan</TableHead>
                      <TableHead className="w-40">Jenis</TableHead>
                      <TableHead className="w-28">Potong Saldo</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {importRows.map((row, idx) => (
                      <TableRow
                        key={row.tanggal}
                        className={row.sudahTerdaftar ? "opacity-55" : undefined}
                      >
                        <TableCell>
                          <Checkbox
                            checked={row.selected}
                            disabled={row.sudahTerdaftar}
                            onCheckedChange={(checked) =>
                              setImportRows((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, selected: Boolean(checked) } : item,
                                ),
                              )
                            }
                          />
                        </TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          {new Date(row.tanggal + "T00:00:00").toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </TableCell>
                        <TableCell>
                          <Input
                            value={row.keterangan}
                            disabled={row.sudahTerdaftar || !row.selected}
                            maxLength={200}
                            className="h-8 text-xs"
                            onChange={(e) =>
                              setImportRows((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, keterangan: e.target.value } : item,
                                ),
                              )
                            }
                          />
                          {row.sudahTerdaftar && (
                            <span className="mt-0.5 block text-[11px] text-muted-foreground">
                              Sudah terdaftar (
                              {row.existingSource === "cuti_bersama"
                                ? "Cuti Bersama"
                                : "Libur Nasional"}
                              )
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Select
                            value={row.jenis}
                            disabled={row.sudahTerdaftar || !row.selected}
                            onValueChange={(val) =>
                              setImportRows((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        jenis: val as "national_holiday" | "cuti_bersama",
                                        memotongSaldo:
                                          val === "national_holiday"
                                            ? false
                                            : item.memotongSaldo,
                                      }
                                    : item,
                                ),
                              )
                            }
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="national_holiday">Libur Nasional</SelectItem>
                              <SelectItem value="cuti_bersama">Cuti Bersama</SelectItem>
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <Switch
                              checked={row.memotongSaldo}
                              disabled={
                                row.sudahTerdaftar ||
                                !row.selected ||
                                row.jenis !== "cuti_bersama"
                              }
                              onCheckedChange={(checked) =>
                                setImportRows((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, memotongSaldo: checked } : item,
                                  ),
                                )
                              }
                            />
                            <span className="text-xs text-muted-foreground">
                              {row.jenis === "cuti_bersama"
                                ? row.memotongSaldo
                                  ? "Ya"
                                  : "Tidak"
                                : "-"}
                            </span>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowImport(false)}
              disabled={importSubmitting}
            >
              Batal
            </Button>
            <Button
              onClick={handleConfirmImport}
              disabled={importSubmitting || selectedImportRows.length === 0}
            >
              {importSubmitting
                ? "Menyimpan..."
                : `Simpan Pilihan (${selectedImportRows.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
