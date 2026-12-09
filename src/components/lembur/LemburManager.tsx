"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BriefcaseBusiness,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Timer,
  UserCheck,
  UserCog,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { MobileStatusBadge, type MobileStatusTone } from "@/components/ui/mobile-status-badge";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  cancelPengajuanPenugasan,
  getCombinedMonthlyRekap,
  getPenugasanPicConfig,
  listPengajuanPenugasan,
  type CombinedRekapDetailItem,
  type CombinedRekapUserRow,
  type PenugasanOrgMeta,
  type PenugasanPicInfo,
  type PenugasanRow,
} from "@/server/actions/penugasan";
import {
  calculateOvertimeMinutes,
  formatDurationMinutes,
} from "@/lib/absensi-utils";
import { getTodayIsoInJakarta } from "@/lib/utils";
import { PenugasanFormModal } from "./PenugasanFormModal";
import { PenugasanDetailModal } from "./PenugasanDetailModal";
import { PicConfigModal } from "./PicConfigModal";
import {
  downloadCombinedRekapExcel,
  downloadCombinedRekapPdf,
  downloadPenugasanSinglePdf,
  JENIS_PENUGASAN_LABELS,
  KATEGORI_REKAP_LABELS,
  STATUS_PENUGASAN_LABELS,
} from "./penugasan-export";

const mobileLemburTones: Record<string, MobileStatusTone> = { diajukan: "pending", disetujui: "success", ditolak: "rejected", dibatalkan: "cancelled", menunggu_pic: "pending", menunggu_hrd: "pending", perlu_koreksi: "rejected", direkap: "success" };

const LEMBUR_STATUS_BADGE: Record<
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

const PENUGASAN_STATUS_BADGE: Record<
  PenugasanRow["status"],
  { label: string; className: string }
> = {
  menunggu_pic: {
    label: "Menunggu PIC",
    className: "bg-amber-100 text-amber-800 hover:bg-amber-100",
  },
  perlu_koreksi: {
    label: "Perlu Koreksi",
    className: "bg-red-100 text-red-800 hover:bg-red-100",
  },
  menunggu_hrd: {
    label: "Menunggu HRD",
    className: "bg-blue-100 text-blue-800 hover:bg-blue-100",
  },
  direkap: {
    label: "Direkap HRD",
    className: "bg-emerald-100 text-emerald-800 hover:bg-emerald-100",
  },
  dibatalkan: {
    label: "Dibatalkan",
    className: "bg-muted text-muted-foreground hover:bg-muted",
  },
};

const BULAN_OPTIONS = [
  { value: 1, label: "Januari" },
  { value: 2, label: "Februari" },
  { value: 3, label: "Maret" },
  { value: 4, label: "April" },
  { value: 5, label: "Mei" },
  { value: 6, label: "Juni" },
  { value: 7, label: "Juli" },
  { value: 8, label: "Agustus" },
  { value: 9, label: "September" },
  { value: 10, label: "Oktober" },
  { value: 11, label: "November" },
  { value: 12, label: "Desember" },
];

export function LemburManager({
  currentUserId,
  currentUserName,
  initialRows,
  initialIsApprover,
  initialSummary,
  initialPenugasanRows,
  initialIsPic,
  initialIsSuperAdmin,
  initialPic,
  orgMeta,
}: {
  currentUserId: string;
  currentUserName: string;
  initialRows: LemburRow[];
  initialIsApprover: boolean;
  initialSummary: {
    pendingCount: number;
    approvedCount: number;
    totalApprovedMenit: number;
    rekapPerUser: LemburRekapUser[];
  };
  initialPenugasanRows: PenugasanRow[];
  initialIsPic: boolean;
  initialIsSuperAdmin: boolean;
  initialPic: PenugasanPicInfo | null;
  orgMeta: PenugasanOrgMeta;
}) {
  // Lembur state
  const [rows, setRows] = useState<LemburRow[]>(initialRows);
  const [summary, setSummary] = useState(initialSummary);
  const [createLemburOpen, setCreateLemburOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);

  // Lembur form state
  const [tanggal, setTanggal] = useState(() => getTodayIsoInJakarta());
  const [jamMulai, setJamMulai] = useState("18:00");
  const [jamSelesai, setJamSelesai] = useState("20:00");
  const [alasan, setAlasan] = useState("");
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // Penugasan state
  const [penugasanRows, setPenugasanRows] =
    useState<PenugasanRow[]>(initialPenugasanRows);
  const [pic, setPic] = useState<PenugasanPicInfo | null>(initialPic);
  const [penugasanModalOpen, setPenugasanModalOpen] = useState(false);
  const [editKoreksiTarget, setEditKoreksiTarget] =
    useState<PenugasanRow | null>(null);
  const [detailTarget, setDetailTarget] = useState<PenugasanRow | null>(null);
  const [picModalOpen, setPicModalOpen] = useState(false);

  // Rekap HRD state
  const todayIso = getTodayIsoInJakarta();
  const [rekapYear, setRekapYear] = useState(() => Number(todayIso.slice(0, 4)));
  const [rekapMonth, setRekapMonth] = useState(() =>
    Number(todayIso.slice(5, 7)),
  );
  const [rekapKategori, setRekapKategori] = useState<
    "all" | "lembur" | "pengawas_ujian" | "admin_jaga" | "lainnya"
  >("all");
  const [rekapLoading, setRekapLoading] = useState(false);
  const [rekapData, setRekapData] = useState<{
    perUser: CombinedRekapUserRow[];
    details: CombinedRekapDetailItem[];
  } | null>(null);

  const previewMenit = useMemo(
    () => calculateOvertimeMinutes(jamMulai, jamSelesai),
    [jamMulai, jamSelesai],
  );

  // Filtered subsets
  const myLemburRows = useMemo(
    () => rows.filter((r) => r.userId === currentUserId),
    [rows, currentUserId],
  );

  const myPenugasanRows = useMemo(
    () => penugasanRows.filter((r) => r.userId === currentUserId),
    [penugasanRows, currentUserId],
  );

  const picQueueRows = useMemo(
    () =>
      penugasanRows.filter(
        (r) =>
          (r.picUserId === currentUserId || initialIsSuperAdmin) &&
          r.status === "menunggu_pic",
      ),
    [penugasanRows, currentUserId, initialIsSuperAdmin],
  );

  const hrdQueuePenugasanRows = useMemo(
    () => penugasanRows.filter((r) => r.status === "menunggu_hrd"),
    [penugasanRows],
  );

  const pendingTotal = useMemo(() => {
    const penugasanPending = penugasanRows.filter(
      (r) =>
        r.status === "menunggu_pic" ||
        r.status === "menunggu_hrd" ||
        r.status === "perlu_koreksi",
    ).length;
    return summary.pendingCount + penugasanPending;
  }, [summary.pendingCount, penugasanRows]);

  const approvedPenugasanBulanIni = useMemo(() => {
    const ym = todayIso.slice(0, 7);
    return penugasanRows.filter(
      (r) => r.status === "direkap" && r.tanggal.startsWith(ym),
    );
  }, [penugasanRows, todayIso]);

  const totalApprovedCount =
    summary.approvedCount + approvedPenugasanBulanIni.length;
  const totalApprovedMenit =
    summary.totalApprovedMenit +
    approvedPenugasanBulanIni.reduce((acc, r) => acc + r.durasiMenit, 0);

  const loadRekap = useCallback(
    async (y: number, m: number) => {
      if (!initialIsApprover) return;
      setRekapLoading(true);
      try {
        const res = await getCombinedMonthlyRekap(y, m);
        setRekapData({ perUser: res.perUser, details: res.details });
      } catch {
        setRekapData({ perUser: [], details: [] });
      } finally {
        setRekapLoading(false);
      }
    },
    [initialIsApprover],
  );

  useEffect(() => {
    if (initialIsApprover) {
      void loadRekap(rekapYear, rekapMonth);
    }
  }, [initialIsApprover, rekapYear, rekapMonth, loadRekap]);

  const reloadAll = useCallback(async () => {
    const [lemburRes, sumRes, penugasanRes, picRes] = await Promise.all([
      listPengajuanLembur({ scope: initialIsApprover ? "all" : "mine" }),
      getLemburSummary(),
      listPengajuanPenugasan(),
      getPenugasanPicConfig(),
    ]);
    setRows(lemburRes.rows);
    setSummary(sumRes);
    setPenugasanRows(penugasanRes.rows);
    setPic(picRes.pic);
    if (initialIsApprover) {
      await loadRekap(rekapYear, rekapMonth);
    }
  }, [initialIsApprover, loadRekap, rekapYear, rekapMonth]);

  // Lembur handlers
  const handleCreateLembur = async () => {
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
      setCreateLemburOpen(false);
      setAlasan("");
      await reloadAll();
    } catch {
      toast.error("Gagal mengirim pengajuan lembur.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveLembur = async (id: string) => {
    setActionId(id);
    try {
      const res = await approvePengajuanLembur(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Pengajuan lembur disetujui.");
      await reloadAll();
    } finally {
      setActionId(null);
    }
  };

  const handleRejectLemburConfirm = async () => {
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
      await reloadAll();
    } finally {
      setActionId(null);
    }
  };

  const handleCancelLembur = async (id: string) => {
    setActionId(id);
    try {
      const res = await cancelPengajuanLembur(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Pengajuan lembur dibatalkan.");
      await reloadAll();
    } finally {
      setActionId(null);
    }
  };

  const handleCancelPenugasan = async (id: string) => {
    setActionId(id);
    try {
      const res = await cancelPengajuanPenugasan(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Pengajuan penugasan dibatalkan.");
      await reloadAll();
    } finally {
      setActionId(null);
    }
  };

  // Filtered rekap data by kategori
  const filteredRekap = useMemo(() => {
    const details = (rekapData?.details ?? []).filter((d) =>
      rekapKategori === "all" ? true : d.kategori === rekapKategori,
    );
    if (rekapKategori === "all") {
      return { perUser: rekapData?.perUser ?? [], details };
    }
    const map = new Map<string, CombinedRekapUserRow>();
    for (const d of details) {
      let row = map.get(d.userId);
      if (!row) {
        row = {
          userId: d.userId,
          namaUser: d.namaUser,
          jabatanUser: d.jabatanUser,
          jumlahLembur: 0,
          menitLembur: 0,
          jumlahPengawasUjian: 0,
          jumlahAdminJaga: 0,
          jumlahLainnya: 0,
          totalPenugasan: 0,
          menitPenugasan: 0,
          totalMenitGabungan: 0,
        };
        map.set(d.userId, row);
      }
      if (d.kategori === "lembur") {
        row.jumlahLembur += 1;
        row.menitLembur += d.durasiMenit;
      } else {
        if (d.kategori === "pengawas_ujian") row.jumlahPengawasUjian += 1;
        else if (d.kategori === "admin_jaga") row.jumlahAdminJaga += 1;
        else row.jumlahLainnya += 1;
        row.totalPenugasan += 1;
        row.menitPenugasan += d.durasiMenit;
      }
      row.totalMenitGabungan += d.durasiMenit;
    }
    return {
      perUser: [...map.values()].sort(
        (a, b) => b.totalMenitGabungan - a.totalMenitGabungan,
      ),
      details,
    };
  }, [rekapData, rekapKategori]);

  const filterLabel =
    rekapKategori === "all" ? "Semua Kategori" : KATEGORI_REKAP_LABELS[rekapKategori];

  // Render Penugasan Table
  const renderPenugasanTable = (items: PenugasanRow[], showEmployee: boolean) => {
    if (items.length === 0) {
      return (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Belum ada data pengajuan penugasan.
        </div>
      );
    }

    return (
      <>
        {/* Mobile Card List */}
        <div className="space-y-3 md:hidden">
          {items.map((item) => {
            const badge = PENUGASAN_STATUS_BADGE[item.status];
            const busy = actionId === item.id;
            const isOwner = item.userId === currentUserId;
            const canReview =
              (item.status === "menunggu_pic" &&
                (item.picUserId === currentUserId || initialIsSuperAdmin)) ||
              (item.status === "menunggu_hrd" && initialIsApprover);

            return (
              <div
                key={item.id}
                className="space-y-3 rounded-2xl border border-border/60 bg-card p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {showEmployee && (
                      <p className="truncate text-sm font-semibold text-foreground">
                        {item.namaUser}
                      </p>
                    )}
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs text-muted-foreground">
                        {item.kode}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {JENIS_PENUGASAN_LABELS[item.jenis]}
                      </Badge>
                    </div>
                  </div>
                  <MobileStatusBadge tone={mobileLemburTones[item.status]}>{badge.label}</MobileStatusBadge>
                </div>

                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">
                    {item.judulKegiatan}
                  </p>
                  {(item.program || item.namaKelas) && (
                    <p className="text-xs text-muted-foreground">
                      {[item.program, item.namaKelas]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {item.tanggal} ·{" "}
                    <span className="font-mono">
                      {item.jamMulai}–{item.jamSelesai}
                    </span>{" "}
                    ({formatDurationMinutes(item.durasiMenit)})
                  </p>
                  {item.picNama && item.status === "menunggu_pic" && (
                    <p className="text-[11px] text-muted-foreground">
                      PIC: {item.picNama}
                    </p>
                  )}
                </div>

                {item.isTukarJadwal && (
                  <p className="rounded-lg bg-amber-50/80 px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                    Tukar jadwal
                    {item.penggantiDariNama
                      ? ` (ganti ${item.penggantiDariNama})`
                      : ""}
                  </p>
                )}

                {item.status === "perlu_koreksi" && item.koreksiCatatan && (
                  <div className="flex items-start gap-1.5 rounded-lg bg-red-50 px-2.5 py-2 text-xs text-destructive dark:bg-red-950/40">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>Koreksi: {item.koreksiCatatan}</span>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    size="sm"
                    variant={canReview ? "default" : "outline"}
                    className="flex-1"
                    onClick={() => setDetailTarget(item)}
                  >
                    <Eye className="mr-1.5 h-3.5 w-3.5" />
                    {canReview ? "Review" : "Preview"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadPenugasanSinglePdf(item, orgMeta)}
                  >
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    PDF
                  </Button>
                  {isOwner && item.status === "perlu_koreksi" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="w-full"
                      onClick={() => {
                        setEditKoreksiTarget(item);
                        setPenugasanModalOpen(true);
                      }}
                    >
                      <Pencil className="mr-1.5 h-3.5 w-3.5" />
                      Koreksi &amp; Ajukan Ulang
                    </Button>
                  )}
                  {isOwner &&
                    (item.status === "menunggu_pic" ||
                      item.status === "perlu_koreksi") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="w-full text-muted-foreground"
                        disabled={busy}
                        onClick={() => handleCancelPenugasan(item.id)}
                      >
                        Batalkan
                      </Button>
                    )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto rounded-xl border border-border/60 md:block">
          <Table>
          <TableHeader>
            <TableRow>
              {showEmployee && <TableHead>Pengaju</TableHead>}
              <TableHead>Kode &amp; Jenis</TableHead>
              <TableHead>Kegiatan / Kelas</TableHead>
              <TableHead>Tanggal &amp; Jam</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => {
              const badge = PENUGASAN_STATUS_BADGE[item.status];
              const busy = actionId === item.id;
              const isOwner = item.userId === currentUserId;
              const canReview =
                (item.status === "menunggu_pic" &&
                  (item.picUserId === currentUserId || initialIsSuperAdmin)) ||
                (item.status === "menunggu_hrd" && initialIsApprover);

              return (
                <TableRow key={item.id}>
                  {showEmployee && (
                    <TableCell>
                      <div className="font-medium">{item.namaUser}</div>
                      {item.jabatanUser && (
                        <div className="text-xs text-muted-foreground">
                          {item.jabatanUser}
                        </div>
                      )}
                    </TableCell>
                  )}
                  <TableCell className="whitespace-nowrap">
                    <div className="font-mono text-xs font-medium text-foreground">
                      {item.kode}
                    </div>
                    <Badge variant="outline" className="mt-1 text-[11px]">
                      {JENIS_PENUGASAN_LABELS[item.jenis]}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-xs">
                    <div className="font-medium text-foreground">
                      {item.judulKegiatan}
                    </div>
                    {(item.program || item.namaKelas) && (
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {[item.program, item.namaKelas]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    )}
                    {item.isTukarJadwal && (
                      <div className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                        Tukar jadwal
                        {item.penggantiDariNama
                          ? ` (ganti ${item.penggantiDariNama})`
                          : ""}
                      </div>
                    )}
                    {item.status === "perlu_koreksi" && item.koreksiCatatan && (
                      <div className="mt-1 flex items-start gap-1 text-xs text-destructive">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>Koreksi: {item.koreksiCatatan}</span>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div className="text-sm font-medium">{item.tanggal}</div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {item.jamMulai}–{item.jamSelesai} (
                      {formatDurationMinutes(item.durasiMenit)})
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge className={badge.className}>{badge.label}</Badge>
                    {item.picNama && item.status === "menunggu_pic" && (
                      <div className="mt-1 text-[11px] text-muted-foreground">
                        PIC: {item.picNama}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant={canReview ? "default" : "outline"}
                        onClick={() => setDetailTarget(item)}
                      >
                        <Eye className="mr-1 h-3.5 w-3.5" />
                        {canReview ? "Review" : "Preview"}
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title="Download PDF"
                        onClick={() => downloadPenugasanSinglePdf(item, orgMeta)}
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                      {isOwner && item.status === "perlu_koreksi" && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setEditKoreksiTarget(item);
                            setPenugasanModalOpen(true);
                          }}
                        >
                          <Pencil className="mr-1 h-3.5 w-3.5" />
                          Koreksi
                        </Button>
                      )}
                      {isOwner &&
                        (item.status === "menunggu_pic" ||
                          item.status === "perlu_koreksi") && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => handleCancelPenugasan(item.id)}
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

  // Render Lembur Table
  const renderLemburTable = (items: LemburRow[], showEmployee: boolean) => {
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
            const badge = LEMBUR_STATUS_BADGE[item.status];
            const busy = actionId === item.id;
            return (
              <div
                key={item.id}
                className="space-y-2.5 rounded-2xl border border-border/60 bg-card p-4 shadow-xs"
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
                  <MobileStatusBadge tone={mobileLemburTones[item.status]}>{badge.label}</MobileStatusBadge>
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
                        disabled={busy}
                        onClick={() => handleApproveLembur(item.id)}
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <>
                            <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                            Setujui
                          </>
                        )}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setRejectTargetId(item.id);
                          setRejectReason("");
                        }}
                      >
                        <XCircle className="mr-1 h-3.5 w-3.5" />
                        Tolak
                      </Button>
                    </div>
                  )}

                {item.userId === currentUserId &&
                  item.status === "diajukan" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="w-full text-muted-foreground"
                      disabled={busy}
                      onClick={() => handleCancelLembur(item.id)}
                    >
                      Batalkan
                    </Button>
                  )}
              </div>
            );
          })}
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto rounded-xl border border-border/60 md:block">
          <Table>
          <TableHeader>
            <TableRow>
              {showEmployee && <TableHead>Karyawan</TableHead>}
              <TableHead>Tanggal</TableHead>
              <TableHead>Jam &amp; Durasi</TableHead>
              <TableHead>Alasan / Pekerjaan</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => {
              const badge = LEMBUR_STATUS_BADGE[item.status];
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
                  <TableCell className="whitespace-nowrap">
                    <span className="font-mono text-xs">
                      {item.jamMulai}–{item.jamSelesai}
                    </span>{" "}
                    <span className="text-xs text-muted-foreground">
                      ({formatDurationMinutes(item.durasiMenit)})
                    </span>
                  </TableCell>
                  <TableCell className="max-w-xs">
                    <p className="text-sm">{item.alasan}</p>
                    {item.rejectedReason && (
                      <p className="mt-0.5 text-xs text-destructive">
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
                              disabled={busy}
                              onClick={() => handleApproveLembur(item.id)}
                            >
                              {busy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <>
                                  <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                                  Setujui
                                </>
                              )}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => {
                                setRejectTargetId(item.id);
                                setRejectReason("");
                              }}
                            >
                              <XCircle className="mr-1 h-3.5 w-3.5" />
                              Tolak
                            </Button>
                          </>
                        )}
                      {item.userId === currentUserId &&
                        item.status === "diajukan" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => handleCancelLembur(item.id)}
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

  const defaultTab =
    initialIsPic && picQueueRows.length > 0
      ? "pic"
      : initialIsApprover
        ? "hrd"
        : "mine";

  const yearOptions = [rekapYear - 1, rekapYear, rekapYear + 1];

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="rounded-[24px] border border-border/60 shadow-sm">
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Menunggu Proses / Koreksi
              </p>
              <p className="mt-1 text-2xl font-bold">{pendingTotal}</p>
            </div>
            <Clock className="h-5 w-5 text-amber-500" />
          </CardContent>
        </Card>

        <Card className="rounded-[24px] border border-border/60 shadow-sm">
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Disetujui / Direkap Bulan Ini
              </p>
              <p className="mt-1 text-2xl font-bold">{totalApprovedCount}</p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          </CardContent>
        </Card>

        <Card className="rounded-[24px] border border-border/60 shadow-sm">
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Total Durasi Disetujui (Bulan Ini)
              </p>
              <p className="mt-1 text-2xl font-bold">
                {formatDurationMinutes(totalApprovedMenit)}
              </p>
            </div>
            <Timer className="h-5 w-5 text-blue-600" />
          </CardContent>
        </Card>
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/30 px-3 py-1">
            <UserCheck className="h-3.5 w-3.5 text-primary" />
            PIC Penugasan:{" "}
            <strong className="text-foreground">
              {pic ? pic.namaLengkap : "Belum ditetapkan"}
            </strong>
          </span>
          {initialIsSuperAdmin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPicModalOpen(true)}
            >
              <UserCog className="mr-1.5 h-3.5 w-3.5" />
              Atur / Delegasikan PIC
            </Button>
          )}
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          {/* Tombol Baru: Ajukan Penugasan */}
          <Button
            type="button"
            variant="outline"
            className="w-full border-emerald-600/40 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 hover:text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 sm:w-auto"
            onClick={() => {
              setEditKoreksiTarget(null);
              setPenugasanModalOpen(true);
            }}
          >
            <BriefcaseBusiness className="mr-1.5 h-4 w-4 shrink-0" />
            <span className="truncate">Ajukan Penugasan</span>
          </Button>

          {/* Tombol Biru: Ajukan Lembur (tetap dipertahankan) */}
          <Dialog open={createLemburOpen} onOpenChange={setCreateLemburOpen}>
            <DialogTrigger asChild>
              <Button className="w-full bg-blue-600 text-white hover:bg-blue-700 sm:w-auto">
                <Plus className="mr-1.5 h-4 w-4 shrink-0" />
                <span className="truncate">Ajukan Lembur</span>
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Ajukan Lembur</DialogTitle>
                <DialogDescription>
                  Isi tanggal, rentang jam lembur, dan uraian pekerjaan yang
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
                <div className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                  Estimasi durasi:{" "}
                  <strong className="text-foreground">
                    {previewMenit > 0
                      ? formatDurationMinutes(previewMenit)
                      : "Jam selesai harus > jam mulai"}
                  </strong>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lembur-alasan">Uraian Pekerjaan</Label>
                  <Textarea
                    id="lembur-alasan"
                    rows={3}
                    placeholder="Contoh: Penyelesaian laporan bulanan keuangan..."
                    value={alasan}
                    onChange={(e) => setAlasan(e.target.value)}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateLemburOpen(false)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  disabled={
                    submitting || previewMenit <= 0 || alasan.trim().length < 5
                  }
                  onClick={handleCreateLembur}
                  className="bg-blue-600 text-white hover:bg-blue-700"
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
      </div>

      {/* Main Tabs */}
      <Tabs defaultValue={defaultTab} className="space-y-4">
        <TabsList className="flex h-auto w-full flex-nowrap justify-start gap-1 overflow-x-auto rounded-2xl p-1 sm:flex-wrap">
          <TabsTrigger value="mine" className="gap-1.5">
            <Clock className="h-4 w-4" />
            Pengajuan Saya ({myPenugasanRows.length + myLemburRows.length})
          </TabsTrigger>
          {(initialIsPic || initialIsSuperAdmin) && (
            <TabsTrigger value="pic" className="gap-1.5">
              <UserCheck className="h-4 w-4" />
              Verifikasi PIC ({picQueueRows.length})
            </TabsTrigger>
          )}
          {initialIsApprover && (
            <TabsTrigger value="hrd" className="gap-1.5">
              <Users className="h-4 w-4" />
              Semua &amp; HRD (
              {hrdQueuePenugasanRows.length + summary.pendingCount})
            </TabsTrigger>
          )}
          {initialIsApprover && (
            <TabsTrigger value="rekap" className="gap-1.5">
              <FileText className="h-4 w-4" />
              Rekap Bulan Ini
            </TabsTrigger>
          )}
        </TabsList>

        {/* Tab 1: Pengajuan Saya */}
        <TabsContent value="mine" className="space-y-6">
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold text-foreground">
              Penugasan Saya ({myPenugasanRows.length})
            </h3>
            {renderPenugasanTable(myPenugasanRows, false)}
          </div>
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold text-foreground">
              Lembur Saya ({myLemburRows.length})
            </h3>
            {renderLemburTable(myLemburRows, false)}
          </div>
        </TabsContent>

        {/* Tab 2: Verifikasi PIC */}
        {(initialIsPic || initialIsSuperAdmin) && (
          <TabsContent value="pic" className="space-y-4">
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              Klik <strong>Review</strong> pada pengajuan di bawah untuk
              memeriksa detail, meneruskan ke HRD, atau meminta koreksi dari
              pengaju.
            </div>
            {renderPenugasanTable(picQueueRows, true)}
          </TabsContent>
        )}

        {/* Tab 3: Semua & Antrean HRD */}
        {initialIsApprover && (
          <TabsContent value="hrd" className="space-y-6">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">
                  Daftar Penugasan ({penugasanRows.length})
                  {hrdQueuePenugasanRows.length > 0 && (
                    <Badge className="ml-2 bg-blue-600 text-white hover:bg-blue-600">
                      {hrdQueuePenugasanRows.length} Menunggu Rekap HRD
                    </Badge>
                  )}
                </h3>
              </div>
              {renderPenugasanTable(penugasanRows, true)}
            </div>

            <div className="space-y-2.5">
              <h3 className="text-sm font-semibold text-foreground">
                Daftar Pengajuan Lembur ({rows.length})
              </h3>
              {renderLemburTable(rows, true)}
            </div>
          </TabsContent>
        )}

        {/* Tab 4: Rekap Bulan Ini (HRD) + Export Excel & PDF */}
        {initialIsApprover && (
          <TabsContent value="rekap" className="space-y-4">
            <Card className="rounded-[24px] border border-border/60 shadow-sm">
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-base">
                    Rekapitulasi HRD — Penugasan &amp; Lembur
                  </CardTitle>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Menampilkan lembur berstatus Disetujui dan penugasan
                    berstatus Direkap HRD.
                  </p>
                </div>
                <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                  <Select
                    value={String(rekapMonth)}
                    onValueChange={(v) => setRekapMonth(Number(v))}
                  >
                    <SelectTrigger className="w-full sm:w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {BULAN_OPTIONS.map((b) => (
                        <SelectItem key={b.value} value={String(b.value)}>
                          {b.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={String(rekapYear)}
                    onValueChange={(v) => setRekapYear(Number(v))}
                  >
                    <SelectTrigger className="w-full sm:w-24">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {yearOptions.map((y) => (
                        <SelectItem key={y} value={String(y)}>
                          {y}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={rekapKategori}
                    onValueChange={(v) =>
                      setRekapKategori(
                        v as
                          | "all"
                          | "lembur"
                          | "pengawas_ujian"
                          | "admin_jaga"
                          | "lainnya",
                      )
                    }
                  >
                    <SelectTrigger className="col-span-2 w-full sm:w-44">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Semua Kategori</SelectItem>
                      <SelectItem value="lembur">Lembur</SelectItem>
                      <SelectItem value="pengawas_ujian">
                        Pengawas Ujian
                      </SelectItem>
                      <SelectItem value="admin_jaga">Admin Jaga</SelectItem>
                      <SelectItem value="lainnya">Penugasan Lainnya</SelectItem>
                    </SelectContent>
                  </Select>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full sm:w-auto"
                    disabled={rekapLoading}
                    onClick={() =>
                      downloadCombinedRekapExcel({
                        year: rekapYear,
                        month: rekapMonth,
                        perUser: filteredRekap.perUser,
                        details: filteredRekap.details,
                      })
                    }
                  >
                    <FileSpreadsheet className="mr-1.5 h-4 w-4 text-emerald-600" />
                    Excel
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    className="w-full sm:w-auto"
                    disabled={rekapLoading}
                    onClick={() =>
                      downloadCombinedRekapPdf({
                        year: rekapYear,
                        month: rekapMonth,
                        perUser: filteredRekap.perUser,
                        details: filteredRekap.details,
                        org: orgMeta,
                        filterLabel,
                      })
                    }
                  >
                    <Download className="mr-1.5 h-4 w-4" />
                    PDF
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="space-y-6">
                {rekapLoading ? (
                  <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Memuat rekap bulanan...
                  </div>
                ) : filteredRekap.perUser.length === 0 ? (
                  <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                    Belum ada lembur disetujui atau penugasan direkap pada
                    periode ini.
                  </div>
                ) : (
                  <>
                    {/* Mobile Summary Cards */}
                    <div className="space-y-3 md:hidden">
                      {filteredRekap.perUser.map((u) => (
                        <div
                          key={u.userId}
                          className="space-y-2 rounded-2xl border border-border/60 bg-card p-4 shadow-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold text-foreground">
                                {u.namaUser}
                              </p>
                              {u.jabatanUser && (
                                <p className="text-xs text-muted-foreground">
                                  {u.jabatanUser}
                                </p>
                              )}
                            </div>
                            <Badge variant="secondary" className="font-semibold">
                              {formatDurationMinutes(u.totalMenitGabungan)}
                            </Badge>
                          </div>
                          <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/35 p-2.5 text-xs">
                            <div>
                              <span className="text-muted-foreground">
                                Lembur:{" "}
                              </span>
                              <strong>
                                {u.jumlahLembur}x (
                                {formatDurationMinutes(u.menitLembur)})
                              </strong>
                            </div>
                            <div>
                              <span className="text-muted-foreground">
                                Penugasan:{" "}
                              </span>
                              <strong>
                                {u.totalPenugasan}x (
                                {formatDurationMinutes(u.menitPenugasan)})
                              </strong>
                            </div>
                            <div className="col-span-2 text-[11px] text-muted-foreground">
                              Pengawas: {u.jumlahPengawasUjian}x · Admin Jaga:{" "}
                              {u.jumlahAdminJaga}x · Lainnya: {u.jumlahLainnya}x
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop Summary Table */}
                    <div className="hidden overflow-x-auto rounded-xl border border-border/60 md:block">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Pegawai</TableHead>
                            <TableHead className="text-center">Lembur</TableHead>
                            <TableHead className="text-center">
                              Pengawas
                            </TableHead>
                            <TableHead className="text-center">
                              Admin Jaga
                            </TableHead>
                            <TableHead className="text-center">
                              Lainnya
                            </TableHead>
                            <TableHead className="text-right">
                              Durasi Lembur
                            </TableHead>
                            <TableHead className="text-right">
                              Durasi Penugasan
                            </TableHead>
                            <TableHead className="text-right">
                              Total Durasi
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredRekap.perUser.map((u) => (
                            <TableRow key={u.userId}>
                              <TableCell>
                                <div className="font-medium">{u.namaUser}</div>
                                {u.jabatanUser && (
                                  <div className="text-xs text-muted-foreground">
                                    {u.jabatanUser}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="text-center">
                                {u.jumlahLembur}x
                              </TableCell>
                              <TableCell className="text-center">
                                {u.jumlahPengawasUjian}x
                              </TableCell>
                              <TableCell className="text-center">
                                {u.jumlahAdminJaga}x
                              </TableCell>
                              <TableCell className="text-center">
                                {u.jumlahLainnya}x
                              </TableCell>
                              <TableCell className="text-right text-xs">
                                {formatDurationMinutes(u.menitLembur)}
                              </TableCell>
                              <TableCell className="text-right text-xs">
                                {formatDurationMinutes(u.menitPenugasan)}
                              </TableCell>
                              <TableCell className="text-right font-semibold">
                                {formatDurationMinutes(u.totalMenitGabungan)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>

                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Rincian Aktivitas ({filteredRekap.details.length})
                      </h4>
                      <div className="overflow-x-auto rounded-xl border border-border/60">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Tanggal</TableHead>
                              <TableHead>Pegawai</TableHead>
                              <TableHead>Kategori</TableHead>
                              <TableHead>Kegiatan / Kelas</TableHead>
                              <TableHead>Waktu &amp; Durasi</TableHead>
                              <TableHead>Verifikasi</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {filteredRekap.details.map((d) => (
                              <TableRow key={`${d.kategori}-${d.id}`}>
                                <TableCell className="whitespace-nowrap text-xs">
                                  {d.tanggal}
                                </TableCell>
                                <TableCell className="font-medium text-sm">
                                  {d.namaUser}
                                </TableCell>
                                <TableCell>
                                  <Badge variant="outline" className="text-xs">
                                    {KATEGORI_REKAP_LABELS[d.kategori]}
                                  </Badge>
                                </TableCell>
                                <TableCell className="max-w-xs text-xs">
                                  <div className="font-medium text-foreground">
                                    {d.judulKegiatan}
                                  </div>
                                  {(d.program || d.namaKelas) && (
                                    <div className="text-muted-foreground">
                                      {[d.program, d.namaKelas]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </div>
                                  )}
                                  {d.isTukarJadwal && (
                                    <div className="text-amber-700 dark:text-amber-400">
                                      Tukar jadwal
                                      {d.penggantiDariNama
                                        ? ` (ganti ${d.penggantiDariNama})`
                                        : ""}
                                    </div>
                                  )}
                                </TableCell>
                                <TableCell className="whitespace-nowrap font-mono text-xs">
                                  {d.jamMulai}–{d.jamSelesai} (
                                  {formatDurationMinutes(d.durasiMenit)})
                                </TableCell>
                                <TableCell className="text-xs text-muted-foreground">
                                  {d.picNama && <div>PIC: {d.picNama}</div>}
                                  {d.hrdNama && <div>HRD: {d.hrdNama}</div>}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      {/* Dialog Tolak Lembur */}
      <Dialog
        open={Boolean(rejectTargetId)}
        onOpenChange={(open) => !open && setRejectTargetId(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tolak Pengajuan Lembur</DialogTitle>
            <DialogDescription>
              Berikan alasan penolakan yang jelas kepada karyawan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 py-2">
            <Label htmlFor="reject-reason">Alasan Penolakan</Label>
            <Textarea
              id="reject-reason"
              rows={3}
              placeholder="Contoh: Lembur belum dikoordinasikan dengan atasan..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRejectTargetId(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={rejectReason.trim().length < 5 || Boolean(actionId)}
              onClick={handleRejectLemburConfirm}
            >
              {actionId && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Tolak Pengajuan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Ajukan / Koreksi Penugasan */}
      <PenugasanFormModal
        open={penugasanModalOpen}
        onOpenChange={(o) => {
          setPenugasanModalOpen(o);
          if (!o) setEditKoreksiTarget(null);
        }}
        currentUserName={currentUserName}
        pic={pic}
        org={orgMeta}
        editTarget={editKoreksiTarget}
        onSuccess={reloadAll}
      />

      {/* Modal Preview & Review Penugasan */}
      <PenugasanDetailModal
        row={detailTarget}
        onClose={() => setDetailTarget(null)}
        org={orgMeta}
        currentUserId={currentUserId}
        isHrd={initialIsApprover}
        isSuperAdmin={initialIsSuperAdmin}
        onEditKoreksi={(r) => {
          setEditKoreksiTarget(r);
          setPenugasanModalOpen(true);
        }}
        onActionSuccess={reloadAll}
      />

      {/* Modal Atur / Delegasi PIC (SuperAdmin) */}
      <PicConfigModal
        open={picModalOpen}
        onOpenChange={setPicModalOpen}
        currentPic={pic}
        onUpdated={reloadAll}
      />
    </div>
  );
}
