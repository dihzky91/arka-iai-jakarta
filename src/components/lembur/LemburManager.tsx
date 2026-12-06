"use client";

import { useCallback, useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  Timer,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  approvePengajuanLembur,
  cancelPengajuanLembur,
  createPengajuanLembur,
  getLemburSummary,
  listPengajuanLembur,
  rejectPengajuanLembur,
  type LemburRekapUser,
  type LemburRow,
} from "@/server/actions/lembur";
import {
  calculateOvertimeMinutes,
  formatDurationMinutes,
} from "@/lib/absensi-utils";
import { getTodayIsoInJakarta } from "@/lib/utils";

const STATUS_BADGE: Record<
  LemburRow["status"],
  { label: string; className: string }
> = {
  diajukan: {
    label: "Menunggu",
    className: "bg-amber-100 text-amber-800 hover:bg-amber-100",
  },
  disetujui: {
    label: "Disetujui",
    className: "bg-emerald-100 text-emerald-800 hover:bg-emerald-100",
  },
  ditolak: {
    label: "Ditolak",
    className: "bg-red-100 text-red-800 hover:bg-red-100",
  },
  dibatalkan: {
    label: "Dibatalkan",
    className: "bg-muted text-muted-foreground hover:bg-muted",
  },
};

export function LemburManager({
  currentUserId,
  initialRows,
  initialIsApprover,
  initialSummary,
}: {
  currentUserId: string;
  initialRows: LemburRow[];
  initialIsApprover: boolean;
  initialSummary: {
    pendingCount: number;
    approvedCount: number;
    totalApprovedMenit: number;
    rekapPerUser: LemburRekapUser[];
  };
}) {
  const [rows, setRows] = useState<LemburRow[]>(initialRows);
  const [summary, setSummary] = useState(initialSummary);
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);

  // Form state
  const [tanggal, setTanggal] = useState(() => getTodayIsoInJakarta());
  const [jamMulai, setJamMulai] = useState("18:00");
  const [jamSelesai, setJamSelesai] = useState("20:00");
  const [alasan, setAlasan] = useState("");

  // Reject dialog state
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const previewMenit = useMemo(
    () => calculateOvertimeMinutes(jamMulai, jamSelesai),
    [jamMulai, jamSelesai],
  );

  const myRows = useMemo(
    () => rows.filter((r) => r.userId === currentUserId),
    [rows, currentUserId],
  );

  const reload = useCallback(async () => {
    const [listRes, sumRes] = await Promise.all([
      listPengajuanLembur({ scope: initialIsApprover ? "all" : "mine" }),
      getLemburSummary(),
    ]);
    setRows(listRes.rows);
    setSummary(sumRes);
  }, [initialIsApprover]);

  const handleCreate = async () => {
    setSubmitting(true);
    try {
      const res = await createPengajuanLembur({
        tanggal,
        jamMulai,
        jamSelesai,
        alasan,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Pengajuan lembur berhasil dikirim.");
      setCreateOpen(false);
      setAlasan("");
      await reload();
    } catch {
      toast.error("Gagal mengirim pengajuan lembur.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (id: string) => {
    setActionId(id);
    try {
      const res = await approvePengajuanLembur(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Pengajuan lembur disetujui.");
      await reload();
    } finally {
      setActionId(null);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectTargetId) return;
    setActionId(rejectTargetId);
    try {
      const res = await rejectPengajuanLembur(rejectTargetId, rejectReason);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Pengajuan lembur ditolak.");
      setRejectTargetId(null);
      setRejectReason("");
      await reload();
    } finally {
      setActionId(null);
    }
  };

  const handleCancel = async (id: string) => {
    setActionId(id);
    try {
      const res = await cancelPengajuanLembur(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Pengajuan lembur dibatalkan.");
      await reload();
    } finally {
      setActionId(null);
    }
  };

  const renderTable = (items: LemburRow[], showEmployee: boolean) => {
    if (items.length === 0) {
      return (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Belum ada data pengajuan lembur.
        </div>
      );
    }

    return (
      <>
        {/* Mobile Card List */}
        <div className="space-y-3 md:hidden">
          {items.map((item) => {
            const badge = STATUS_BADGE[item.status];
            const busy = actionId === item.id;
            return (
              <div
                key={item.id}
                className="space-y-2.5 rounded-xl border border-border/60 bg-card p-3.5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    {showEmployee && (
                      <p className="text-sm font-semibold">
                        {item.namaUser ?? "Karyawan"}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {item.tanggal} ·{" "}
                      <span className="font-mono">
                        {item.jamMulai}–{item.jamSelesai}
                      </span>{" "}
                      ({formatDurationMinutes(item.durasiMenit)})
                    </p>
                  </div>
                  <Badge className={badge.className}>{badge.label}</Badge>
                </div>

                <p className="text-sm text-foreground">{item.alasan}</p>
                {item.rejectedReason && (
                  <p className="text-xs text-destructive">
                    Alasan tolak: {item.rejectedReason}
                  </p>
                )}

                {showEmployee &&
                  initialIsApprover &&
                  item.status === "diajukan" && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-10 border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                        disabled={busy}
                        onClick={() => handleApprove(item.id)}
                      >
                        {busy ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="mr-1.5 h-4 w-4" />
                        )}
                        Setujui
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-10 border-red-200 text-red-700 hover:bg-red-50"
                        disabled={busy}
                        onClick={() => setRejectTargetId(item.id)}
                      >
                        <XCircle className="mr-1.5 h-4 w-4" />
                        Tolak
                      </Button>
                    </div>
                  )}

                {!showEmployee &&
                  item.userId === currentUserId &&
                  item.status === "diajukan" && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 w-full text-xs text-destructive hover:text-destructive"
                      disabled={busy}
                      onClick={() => handleCancel(item.id)}
                    >
                      Batalkan Pengajuan
                    </Button>
                  )}
              </div>
            );
          })}
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto rounded-lg border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              {showEmployee && <TableHead>Karyawan</TableHead>}
              <TableHead>Tanggal</TableHead>
              <TableHead>Waktu</TableHead>
              <TableHead>Durasi</TableHead>
              <TableHead>Alasan / Pekerjaan</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => {
              const badge = STATUS_BADGE[item.status];
              const busy = actionId === item.id;
              return (
                <TableRow key={item.id}>
                  {showEmployee && (
                    <TableCell className="font-medium">
                      {item.namaUser ?? "Karyawan"}
                    </TableCell>
                  )}
                  <TableCell className="whitespace-nowrap">
                    {item.tanggal}
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-xs">
                    {item.jamMulai}–{item.jamSelesai}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDurationMinutes(item.durasiMenit)}
                  </TableCell>
                  <TableCell className="max-w-xs">
                    <p className="line-clamp-2 text-sm">{item.alasan}</p>
                    {item.rejectedReason && (
                      <p className="mt-1 text-xs text-destructive">
                        Alasan tolak: {item.rejectedReason}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge className={badge.className}>{badge.label}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1.5">
                      {showEmployee &&
                        initialIsApprover &&
                        item.status === "diajukan" && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                              disabled={busy}
                              onClick={() => handleApprove(item.id)}
                            >
                              {busy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                              )}
                              Setujui
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 border-red-200 text-red-700 hover:bg-red-50"
                              disabled={busy}
                              onClick={() => setRejectTargetId(item.id)}
                            >
                              <XCircle className="mr-1 h-3.5 w-3.5" />
                              Tolak
                            </Button>
                          </>
                        )}
                      {!showEmployee &&
                        item.userId === currentUserId &&
                        item.status === "diajukan" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs text-destructive hover:text-destructive"
                            disabled={busy}
                            onClick={() => handleCancel(item.id)}
                          >
                            Batalkan
                          </Button>
                        )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      </>
    );
  };

  return (
    <div className="space-y-5">
      {/* Ringkasan */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Menunggu Persetujuan
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="text-2xl font-bold">{summary.pendingCount}</span>
            <Clock className="h-5 w-5 text-amber-500" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Disetujui Bulan Ini
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="text-2xl font-bold">{summary.approvedCount}</span>
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Total Durasi Disetujui (Bulan Ini)
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="text-xl font-bold">
              {formatDurationMinutes(summary.totalApprovedMenit)}
            </span>
            <Timer className="h-5 w-5 text-primary" />
          </CardContent>
        </Card>
      </div>

      {/* Tombol Ajukan Lembur */}
      <div className="flex justify-end">
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              Ajukan Lembur
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Ajukan Jam Lembur</DialogTitle>
              <DialogDescription>
                Isi tanggal, rentang jam lembur, dan rincian pekerjaan yang
                dikerjakan.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="lembur-tanggal">Tanggal Lembur</Label>
                <Input
                  id="lembur-tanggal"
                  type="date"
                  value={tanggal}
                  onChange={(e) => setTanggal(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="lembur-mulai">Jam Mulai</Label>
                  <Input
                    id="lembur-mulai"
                    type="time"
                    value={jamMulai}
                    onChange={(e) => setJamMulai(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lembur-selesai">Jam Selesai</Label>
                  <Input
                    id="lembur-selesai"
                    type="time"
                    value={jamSelesai}
                    onChange={(e) => setJamSelesai(e.target.value)}
                  />
                </div>
              </div>

              <div className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                Estimasi durasi:{" "}
                <span className="font-semibold text-foreground">
                  {previewMenit > 0
                    ? formatDurationMinutes(previewMenit)
                    : "Jam selesai harus setelah jam mulai"}
                </span>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="lembur-alasan">Alasan / Rincian Pekerjaan</Label>
                <Textarea
                  id="lembur-alasan"
                  rows={3}
                  value={alasan}
                  onChange={(e) => setAlasan(e.target.value)}
                  placeholder="Contoh: Persiapan berkas ujian Brevet AB & rekap sertifikat..."
                />
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>
                Batal
              </Button>
              <Button
                onClick={handleCreate}
                disabled={submitting || previewMenit < 15}
              >
                {submitting && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Kirim Pengajuan
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Tabs */}
      <Tabs defaultValue={initialIsApprover ? "all" : "mine"}>
        <TabsList className="w-full justify-start overflow-x-auto sm:w-auto">
          <TabsTrigger value="mine">
            <Timer className="mr-2 h-4 w-4" />
            Pengajuan Saya ({myRows.length})
          </TabsTrigger>
          {initialIsApprover && (
            <TabsTrigger value="all">
              <Users className="mr-2 h-4 w-4" />
              Semua & Persetujuan ({rows.length})
            </TabsTrigger>
          )}
          <TabsTrigger value="rekap">
            <Clock className="mr-2 h-4 w-4" />
            Rekap Bulan Ini
          </TabsTrigger>
        </TabsList>

        <TabsContent value="mine" className="mt-4">
          {renderTable(myRows, false)}
        </TabsContent>

        {initialIsApprover && (
          <TabsContent value="all" className="mt-4">
            {renderTable(rows, true)}
          </TabsContent>
        )}

        <TabsContent value="rekap" className="mt-4">
          {summary.rekapPerUser.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              Belum ada lembur yang disetujui bulan ini.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Karyawan</TableHead>
                    <TableHead>Jumlah Sesi</TableHead>
                    <TableHead>Total Durasi Disetujui</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.rekapPerUser.map((r) => (
                    <TableRow key={r.userId}>
                      <TableCell className="font-medium">{r.namaUser}</TableCell>
                      <TableCell>{r.jumlahHari} kali</TableCell>
                      <TableCell className="font-semibold">
                        {formatDurationMinutes(r.totalMenit)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Dialog Tolak Lembur */}
      <Dialog
        open={Boolean(rejectTargetId)}
        onOpenChange={(open) => {
          if (!open) {
            setRejectTargetId(null);
            setRejectReason("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tolak Pengajuan Lembur</DialogTitle>
            <DialogDescription>
              Tuliskan alasan penolakan agar karyawan mengetahui tindak
              lanjutnya.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Alasan penolakan..."
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setRejectTargetId(null);
                setRejectReason("");
              }}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={handleRejectConfirm}
              disabled={rejectReason.trim().length < 3 || Boolean(actionId)}
            >
              Tolak Pengajuan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
