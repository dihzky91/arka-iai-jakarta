"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  MapPin,
  RefreshCw,
  Send,
  Trash2,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { Textarea } from "@/components/ui/textarea";
import {
  createBatchPengajuanPenugasan,
  createPengajuanPenugasan,
  getCandidateSchedulesForPenugasan,
  resubmitPengajuanPenugasan,
  type CandidateScheduleItem,
  type PenugasanInput,
  type PenugasanOrgMeta,
  type PenugasanPicInfo,
  type PenugasanRow,
} from "@/server/actions/penugasan";
import {
  calculateOvertimeMinutes,
  formatDurationMinutes,
} from "@/lib/absensi-utils";
import { getTodayIsoInJakarta } from "@/lib/utils";
import { JENIS_PENUGASAN_LABELS } from "./penugasan-export";

type BatchDraftItem = {
  key: string;
  jenis: PenugasanRow["jenis"];
  sumberJadwal: "penugasan_pengawas" | "admin_jaga" | "jadwal_admin_jaga";
  sumberJadwalId: string;
  program: string;
  namaKelas: string;
  judulKegiatan: string;
  tanggal: string;
  jamMulai: string;
  jamSelesai: string;
  lokasi: string;
  isTukarJadwal: boolean;
  penggantiDariNama: string;
  keterangan: string;
};

interface PenugasanFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUserName: string;
  pic: PenugasanPicInfo | null;
  org: PenugasanOrgMeta;
  editTarget?: PenugasanRow | null;
  onSuccess: () => Promise<void>;
}

function candidateToDraft(item: CandidateScheduleItem): BatchDraftItem {
  return {
    key: `${item.sumberJadwal}:${item.sumberJadwalId}`,
    jenis: item.jenis,
    sumberJadwal: item.sumberJadwal,
    sumberJadwalId: item.sumberJadwalId,
    program: item.program,
    namaKelas: item.namaKelas,
    judulKegiatan: item.judulKegiatan,
    tanggal: item.tanggal,
    jamMulai: item.jamMulai,
    jamSelesai: item.jamSelesai,
    lokasi: item.lokasi ?? "",
    isTukarJadwal: !item.isOwnSchedule,
    penggantiDariNama: !item.isOwnSchedule ? item.pengawasNama : "",
    keterangan: "",
  };
}

export function PenugasanFormModal({
  open,
  onOpenChange,
  currentUserName,
  pic,
  org,
  editTarget,
  onSuccess,
}: PenugasanFormModalProps) {
  const isResubmit = Boolean(editTarget);

  const [step, setStep] = useState<"form" | "preview">("form");
  const [submitting, setSubmitting] = useState(false);

  // Schedule picker state
  const [loadingSchedules, setLoadingSchedules] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const [scheduleSearch, setScheduleSearch] = useState("");
  const [candidates, setCandidates] = useState<CandidateScheduleItem[]>([]);
  const [selectedItems, setSelectedItems] = useState<BatchDraftItem[]>([]);
  const [showSchedulePicker, setShowSchedulePicker] = useState(true);

  // Single / manual form fields (dipakai jika 0 atau 1 jadwal dipilih, atau mode koreksi)
  const [jenis, setJenis] = useState<PenugasanRow["jenis"]>("pengawas_ujian");
  const [sumberJadwal, setSumberJadwal] = useState<
    "penugasan_pengawas" | "admin_jaga" | "jadwal_admin_jaga" | "manual"
  >("manual");
  const [sumberJadwalId, setSumberJadwalId] = useState<string | null>(null);
  const [program, setProgram] = useState("");
  const [namaKelas, setNamaKelas] = useState("");
  const [judulKegiatan, setJudulKegiatan] = useState("");
  const [tanggal, setTanggal] = useState(() => getTodayIsoInJakarta());
  const [jamMulai, setJamMulai] = useState("08:00");
  const [jamSelesai, setJamSelesai] = useState("12:00");
  const [lokasi, setLokasi] = useState("");
  const [isTukarJadwal, setIsTukarJadwal] = useState(false);
  const [penggantiDariNama, setPenggantiDariNama] = useState("");
  const [keterangan, setKeterangan] = useState("");

  const isMultiMode = !isResubmit && selectedItems.length > 1;

  // Reset form saat modal dibuka / editTarget berubah
  useEffect(() => {
    if (!open) return;
    setStep("form");
    setScheduleSearch("");
    setSelectedItems([]);
    if (editTarget) {
      setShowSchedulePicker(false);
      setJenis(editTarget.jenis);
      setSumberJadwal(
        (editTarget.sumberJadwal as
          | "penugasan_pengawas"
          | "admin_jaga"
          | "jadwal_admin_jaga"
          | "manual") ?? "manual",
      );
      setSumberJadwalId(editTarget.sumberJadwalId);
      setProgram(editTarget.program ?? "");
      setNamaKelas(editTarget.namaKelas ?? "");
      setJudulKegiatan(editTarget.judulKegiatan);
      setTanggal(editTarget.tanggal);
      setJamMulai(editTarget.jamMulai);
      setJamSelesai(editTarget.jamSelesai);
      setLokasi(editTarget.lokasi ?? "");
      setIsTukarJadwal(editTarget.isTukarJadwal);
      setPenggantiDariNama(editTarget.penggantiDariNama ?? "");
      setKeterangan(editTarget.keterangan ?? "");
    } else {
      setShowSchedulePicker(true);
      setOnlyMine(false);
      setJenis("pengawas_ujian");
      setSumberJadwal("manual");
      setSumberJadwalId(null);
      setProgram("");
      setNamaKelas("");
      setJudulKegiatan("");
      setTanggal(getTodayIsoInJakarta());
      setJamMulai("08:00");
      setJamSelesai("12:00");
      setLokasi("");
      setIsTukarJadwal(false);
      setPenggantiDariNama("");
      setKeterangan("");
    }
  }, [open, editTarget]);

  // Load kandidat jadwal pengawas/admin jaga (semua jadwal tersedia, milik sendiri di atas)
  useEffect(() => {
    if (!open || isResubmit || !showSchedulePicker) return;
    let active = true;
    setLoadingSchedules(true);
    getCandidateSchedulesForPenugasan({ onlyMine })
      .then((res) => {
        if (active) setCandidates(res);
      })
      .catch(() => {
        if (active) setCandidates([]);
      })
      .finally(() => {
        if (active) setLoadingSchedules(false);
      });
    return () => {
      active = false;
    };
  }, [open, isResubmit, showSchedulePicker, onlyMine]);

  const handleChangeJenis = (nextJenis: PenugasanRow["jenis"]) => {
    setJenis(nextJenis);
    setScheduleSearch("");
    // Reset pilihan jadwal agar tidak mismatch dengan jenis penugasan baru
    setSelectedItems([]);
    setSumberJadwal("manual");
    setSumberJadwalId(null);
    if (nextJenis === "lainnya") {
      setIsTukarJadwal(false);
      setPenggantiDariNama("");
    }
  };

  const applyDraftToSingleForm = (draft: BatchDraftItem) => {
    setJenis(draft.jenis);
    setSumberJadwal(draft.sumberJadwal);
    setSumberJadwalId(draft.sumberJadwalId);
    setProgram(draft.program);
    setNamaKelas(draft.namaKelas);
    setJudulKegiatan(draft.judulKegiatan);
    setTanggal(draft.tanggal);
    setJamMulai(draft.jamMulai);
    setJamSelesai(draft.jamSelesai);
    setLokasi(draft.lokasi);
    setIsTukarJadwal(draft.isTukarJadwal);
    setPenggantiDariNama(draft.penggantiDariNama);
    setKeterangan(draft.keterangan);
  };

  const resetSingleToManual = () => {
    setSumberJadwal("manual");
    setSumberJadwalId(null);
  };

  const selectedKeySet = useMemo(
    () => new Set(selectedItems.map((i) => i.key)),
    [selectedItems],
  );

  const handleToggleSchedule = (item: CandidateScheduleItem) => {
    if (item.alreadyClaimed) return;
    const key = `${item.sumberJadwal}:${item.sumberJadwalId}`;

    setSelectedItems((prev) => {
      const exists = prev.some((p) => p.key === key);
      let next: BatchDraftItem[];
      if (exists) {
        next = prev.filter((p) => p.key !== key);
      } else {
        next = [...prev, candidateToDraft(item)];
      }

      if (next.length === 1 && next[0]) {
        applyDraftToSingleForm(next[0]);
      } else if (next.length === 0) {
        resetSingleToManual();
      }
      return next;
    });
  };

  const handleRemoveBatchItem = (key: string) => {
    setSelectedItems((prev) => {
      const next = prev.filter((p) => p.key !== key);
      if (next.length === 1 && next[0]) {
        applyDraftToSingleForm(next[0]);
      } else if (next.length === 0) {
        resetSingleToManual();
      }
      return next;
    });
  };

  const handleUpdateBatchItem = (
    key: string,
    patch: Partial<BatchDraftItem>,
  ) => {
    setSelectedItems((prev) =>
      prev.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  };

  const handleClearAllSelected = () => {
    setSelectedItems([]);
    resetSingleToManual();
  };

  const durasiMenit = useMemo(
    () => calculateOvertimeMinutes(jamMulai, jamSelesai),
    [jamMulai, jamSelesai],
  );

  const filteredCandidates = useMemo(() => {
    if (jenis === "lainnya") return [];
    const q = scheduleSearch.trim().toLowerCase();
    return candidates.filter((item) => {
      if (jenis === "pengawas_ujian" && item.jenis !== "pengawas_ujian") {
        return false;
      }
      if (jenis === "admin_jaga") {
        if (item.jenis !== "admin_jaga") return false;
        const tipeLower = (item.tipeKelas || "").toLowerCase();
        if (!tipeLower.includes("sore") && !tipeLower.includes("ekstra")) {
          return false;
        }
      }
      if (!q) return true;
      return [
        item.judulKegiatan,
        item.namaKelas,
        item.program,
        item.tipeKelas,
        item.pengawasNama,
        item.tanggal,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [candidates, scheduleSearch, jenis]);

  const multiTotalMenit = useMemo(
    () =>
      selectedItems.reduce(
        (acc, item) =>
          acc + calculateOvertimeMinutes(item.jamMulai, item.jamSelesai),
        0,
      ),
    [selectedItems],
  );

  const multiAllValid = useMemo(
    () =>
      selectedItems.length > 1 &&
      selectedItems.every(
        (item) =>
          item.judulKegiatan.trim().length >= 3 &&
          Boolean(item.tanggal) &&
          calculateOvertimeMinutes(item.jamMulai, item.jamSelesai) > 0,
      ),
    [selectedItems],
  );

  const canGoPreview = isMultiMode
    ? multiAllValid && Boolean(pic)
    : judulKegiatan.trim().length >= 3 &&
      durasiMenit > 0 &&
      Boolean(tanggal) &&
      Boolean(pic);

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      if (isMultiMode) {
        const batchPayload: PenugasanInput[] = selectedItems.map((item) => ({
          jenis: item.jenis,
          sumberJadwal: item.sumberJadwal,
          sumberJadwalId: item.sumberJadwalId,
          program: item.program.trim() || null,
          namaKelas: item.namaKelas.trim() || null,
          judulKegiatan: item.judulKegiatan.trim(),
          tanggal: item.tanggal,
          jamMulai: item.jamMulai,
          jamSelesai: item.jamSelesai,
          lokasi: item.lokasi.trim() || null,
          isTukarJadwal: item.isTukarJadwal,
          penggantiDariNama: item.isTukarJadwal
            ? item.penggantiDariNama.trim() || null
            : null,
          keterangan: item.keterangan.trim() || null,
        }));
        const res = await createBatchPengajuanPenugasan(batchPayload);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(
          `${res.count} pengajuan penugasan berhasil dikirim ke PIC.`,
        );
        onOpenChange(false);
        await onSuccess();
        return;
      }

      const payload: PenugasanInput = {
        jenis,
        sumberJadwal,
        sumberJadwalId,
        program: program.trim() || null,
        namaKelas: namaKelas.trim() || null,
        judulKegiatan: judulKegiatan.trim(),
        tanggal,
        jamMulai,
        jamSelesai,
        lokasi: lokasi.trim() || null,
        isTukarJadwal,
        penggantiDariNama: isTukarJadwal
          ? penggantiDariNama.trim() || null
          : null,
        keterangan: keterangan.trim() || null,
      };

      if (editTarget) {
        const res = await resubmitPengajuanPenugasan(editTarget.id, payload);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success("Koreksi penugasan berhasil diajukan ulang ke PIC.");
      } else {
        const res = await createPengajuanPenugasan(payload);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(
          `Pengajuan penugasan (${res.kode}) berhasil dikirim ke PIC.`,
        );
      }
      onOpenChange(false);
      await onSuccess();
    } catch {
      toast.error("Gagal mengirim pengajuan penugasan.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {step === "preview" ? (
              <>
                <Eye className="h-5 w-5 text-blue-600" />
                {isMultiMode
                  ? `Preview ${selectedItems.length} Pengajuan Penugasan`
                  : "Preview Pengajuan Penugasan"}
              </>
            ) : isResubmit ? (
              <>
                <RefreshCw className="h-5 w-5 text-amber-600" />
                Koreksi &amp; Ajukan Ulang Penugasan
              </>
            ) : (
              "Ajukan Penugasan"
            )}
          </DialogTitle>
          <DialogDescription>
            {step === "preview"
              ? "Periksa kembali rincian penugasan sebelum dikirim ke PIC untuk diverifikasi dan diteruskan ke HRD."
              : "Centang satu atau beberapa jadwal Brevet AB / C / BFA sekaligus (bisa diedit bila tukar jadwal), atau isi manual di bawah."}
          </DialogDescription>
        </DialogHeader>

        {!pic && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">PIC Penugasan belum ditetapkan</p>
              <p className="text-xs opacity-90">
                Hubungi SuperAdmin untuk menetapkan PIC Penugasan terlebih dahulu
                melalui tombol &quot;Atur / Delegasikan PIC&quot;.
              </p>
            </div>
          </div>
        )}

        {editTarget?.koreksiCatatan && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">
                Catatan Koreksi ({editTarget.koreksiOlehNama ?? "PIC"})
              </p>
              <p className="mt-0.5 text-sm">{editTarget.koreksiCatatan}</p>
            </div>
          </div>
        )}

        {step === "form" ? (
          <div className="space-y-4 py-1">
            {/* 1. Jenis Penugasan ditaruh paling atas agar langsung memfilter jadwal */}
            <div className="space-y-1.5">
              <Label>Jenis Penugasan</Label>
              <Select
                value={jenis}
                onValueChange={(v) =>
                  handleChangeJenis(v as PenugasanRow["jenis"])
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pengawas_ujian">Pengawas Ujian</SelectItem>
                  <SelectItem value="admin_jaga">
                    Admin Jaga (Reguler Sore / Reguler Ekstra)
                  </SelectItem>
                  <SelectItem value="lainnya">Penugasan Lainnya</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 2. Multi-select Schedule Picker (otomatis terfilter sesuai jenis, grey-out jika Lainnya) */}
            {!isResubmit && (
              <div
                className={`space-y-2.5 rounded-xl border border-border/70 p-3.5 transition ${
                  jenis === "lainnya"
                    ? "bg-muted/40 opacity-55 select-none"
                    : "bg-muted/20"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="h-4 w-4 text-primary" />
                    <span className="text-sm font-medium">
                      {jenis === "pengawas_ujian"
                        ? "Pilih Jadwal Pengawas Ujian (Bisa Pilih Banyak)"
                        : jenis === "admin_jaga"
                          ? "Pilih Jadwal Admin Jaga — Reguler Sore / Ekstra"
                          : "Pilih Jadwal (Nonaktif untuk Penugasan Lainnya)"}
                    </span>
                    {selectedItems.length > 0 && jenis !== "lainnya" && (
                      <Badge className="bg-primary text-primary-foreground text-[11px]">
                        {selectedItems.length} dipilih
                      </Badge>
                    )}
                  </div>
                  {jenis !== "lainnya" && (
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1.5">
                        <Checkbox
                          id="only-mine-schedule"
                          checked={onlyMine}
                          onCheckedChange={(v) => setOnlyMine(v === true)}
                        />
                        <Label
                          htmlFor="only-mine-schedule"
                          className="cursor-pointer text-xs text-muted-foreground"
                        >
                          Hanya jadwal saya
                        </Label>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        onClick={() => setShowSchedulePicker((v) => !v)}
                      >
                        {showSchedulePicker ? "Sembunyikan" : "Tampilkan"}
                      </Button>
                    </div>
                  )}
                </div>

                {jenis === "lainnya" ? (
                  <p className="text-xs text-muted-foreground">
                    Untuk <strong>Penugasan Lainnya</strong>, pilihan jadwal
                    ujian/admin jaga dinonaktifkan. Silakan langsung isi{" "}
                    <strong>Kegiatan / Materi Penugasan</strong> dan detail di
                    bawah.
                  </p>
                ) : (
                  showSchedulePicker && (
                    <>
                      {loadingSchedules ? (
                        <div className="flex items-center justify-center py-4 text-xs text-muted-foreground">
                          <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                          Memuat jadwal...
                        </div>
                      ) : filteredCandidates.length === 0 && !scheduleSearch ? (
                        <p className="py-2 text-xs text-muted-foreground">
                          {jenis === "admin_jaga"
                            ? "Tidak ada jadwal Admin Jaga (Reguler Sore / Reguler Ekstra) pada rentang waktu ini. Anda tetap dapat mengisi manual di bawah."
                            : "Tidak ada jadwal Pengawas Ujian pada rentang waktu ini. Anda tetap dapat mengisi manual di bawah."}
                        </p>
                      ) : (
                        <div className="space-y-2">
                          <Input
                            value={scheduleSearch}
                            onChange={(e) => setScheduleSearch(e.target.value)}
                            placeholder="Cari kelas, materi, nama pengawas, atau tanggal..."
                            className="h-8 bg-background text-xs"
                          />
                          {filteredCandidates.length === 0 ? (
                            <p className="py-2 text-center text-xs text-muted-foreground">
                              Tidak ada jadwal yang cocok dengan pencarian.
                            </p>
                          ) : (
                            <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                              {filteredCandidates.map((item) => {
                                const key = `${item.sumberJadwal}:${item.sumberJadwalId}`;
                                const isSelected = selectedKeySet.has(key);
                                return (
                                  <div
                                    key={key}
                                    role="button"
                                    tabIndex={item.alreadyClaimed ? -1 : 0}
                                    onClick={() => handleToggleSchedule(item)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        handleToggleSchedule(item);
                                      }
                                    }}
                                    className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition ${
                                      item.alreadyClaimed
                                        ? "cursor-not-allowed border-border/50 bg-muted/40 opacity-55"
                                        : isSelected
                                          ? "cursor-pointer border-primary bg-primary/5 ring-1 ring-primary"
                                          : "cursor-pointer border-border/60 bg-card hover:border-primary/50 hover:bg-muted/30"
                                    }`}
                                  >
                                    <Checkbox
                                      checked={isSelected}
                                      disabled={item.alreadyClaimed}
                                      onCheckedChange={() =>
                                        handleToggleSchedule(item)
                                      }
                                      onClick={(e) => e.stopPropagation()}
                                      className="mt-0.5"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <Badge
                                            variant="secondary"
                                            className="text-[10px]"
                                          >
                                            {item.program}
                                          </Badge>
                                          <Badge
                                            variant="outline"
                                            className="text-[10px]"
                                          >
                                            {item.tipeKelas}
                                          </Badge>
                                          {item.isOwnSchedule ? (
                                            <Badge
                                              variant="outline"
                                              className="border-emerald-300 bg-emerald-50 text-[10px] text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                            >
                                              Jadwal Anda
                                            </Badge>
                                          ) : (
                                            <Badge
                                              variant="outline"
                                              className="border-amber-300 bg-amber-50 text-[10px] text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                                            >
                                              Jadwal: {item.pengawasNama} (Tukar)
                                            </Badge>
                                          )}
                                          {item.alreadyClaimed && (
                                            <Badge
                                              variant="outline"
                                              className="text-[10px] text-muted-foreground"
                                            >
                                              Sudah Diajukan
                                            </Badge>
                                          )}
                                        </div>
                                        <span className="font-mono text-xs text-muted-foreground">
                                          {item.tanggal} · {item.jamMulai}–
                                          {item.jamSelesai}
                                        </span>
                                      </div>
                                      <p className="mt-1 text-xs font-medium text-foreground">
                                        {item.judulKegiatan} — {item.namaKelas}
                                      </p>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {selectedItems.length > 0 && (
                        <div className="flex items-center justify-between rounded-lg bg-primary/5 px-2.5 py-1.5 text-xs">
                          <span className="font-medium text-primary">
                            {selectedItems.length === 1
                              ? "1 jadwal dipilih — kolom di bawah otomatis terisi & tetap bisa diedit."
                              : `${selectedItems.length} jadwal dipilih — Anda bisa sesuaikan jam / keterangan masing-masing di bawah.`}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-xs"
                            onClick={handleClearAllSelected}
                          >
                            Batal Pilih
                          </Button>
                        </div>
                      )}
                    </>
                  )
                )}
              </div>
            )}

            {/* MULTI-ITEM EDITOR (ketika >= 2 jadwal dipilih) */}
            {isMultiMode ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-foreground">
                    Rincian {selectedItems.length} Jadwal Dipilih (Editable)
                  </h4>
                  <span className="text-xs text-muted-foreground">
                    Total durasi:{" "}
                    <strong className="text-foreground">
                      {formatDurationMinutes(multiTotalMenit)}
                    </strong>
                  </span>
                </div>

                <div className="space-y-2.5">
                  {selectedItems.map((item, idx) => {
                    const itemMenit = calculateOvertimeMinutes(
                      item.jamMulai,
                      item.jamSelesai,
                    );
                    return (
                      <div
                        key={item.key}
                        className="space-y-2.5 rounded-xl border border-border/70 bg-card p-3.5 shadow-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-muted-foreground">
                                #{idx + 1}
                              </span>
                              <Badge variant="secondary" className="text-[10px]">
                                {JENIS_PENUGASAN_LABELS[item.jenis]}
                              </Badge>
                              {item.program && (
                                <Badge variant="outline" className="text-[10px]">
                                  {item.program}
                                </Badge>
                              )}
                              {item.isTukarJadwal && (
                                <Badge
                                  variant="outline"
                                  className="border-amber-300 bg-amber-50 text-[10px] text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                                >
                                  Tukar Jadwal
                                  {item.penggantiDariNama
                                    ? `: ${item.penggantiDariNama}`
                                    : ""}
                                </Badge>
                              )}
                            </div>
                            <p className="mt-1 text-sm font-medium text-foreground">
                              {item.judulKegiatan}
                              {item.namaKelas ? ` — ${item.namaKelas}` : ""}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => handleRemoveBatchItem(item.key)}
                            title="Hapus dari pilihan"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <div className="space-y-1">
                            <Label className="text-[11px]">Tanggal</Label>
                            <Input
                              type="date"
                              className="h-8 text-xs"
                              value={item.tanggal}
                              onChange={(e) =>
                                handleUpdateBatchItem(item.key, {
                                  tanggal: e.target.value,
                                })
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px]">Jam Mulai</Label>
                            <Input
                              type="time"
                              className="h-8 text-xs"
                              value={item.jamMulai}
                              onChange={(e) =>
                                handleUpdateBatchItem(item.key, {
                                  jamMulai: e.target.value,
                                })
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px]">
                              Jam Selesai (
                              {itemMenit > 0
                                ? formatDurationMinutes(itemMenit)
                                : "invalid"}
                              )
                            </Label>
                            <Input
                              type="time"
                              className="h-8 text-xs"
                              value={item.jamSelesai}
                              onChange={(e) =>
                                handleUpdateBatchItem(item.key, {
                                  jamSelesai: e.target.value,
                                })
                              }
                            />
                          </div>
                        </div>

                        <Input
                          className="h-8 text-xs"
                          placeholder="Keterangan tambahan untuk jadwal ini (opsional)..."
                          value={item.keterangan}
                          onChange={(e) =>
                            handleUpdateBatchItem(item.key, {
                              keterangan: e.target.value,
                            })
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* SINGLE / MANUAL FORM INPUTS */
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="tgs-judul">Kegiatan / Materi Penugasan</Label>
                    <Input
                      id="tgs-judul"
                      placeholder={
                        jenis === "lainnya"
                          ? "Contoh: Jaga Event Seminar / Dinas Luar / Piket"
                          : "Contoh: Pengawas Ujian PPh Badan / Admin Jaga Brevet AB"
                      }
                      value={judulKegiatan}
                      onChange={(e) => setJudulKegiatan(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tgs-tanggal">Tanggal Penugasan</Label>
                    <Input
                      id="tgs-tanggal"
                      type="date"
                      value={tanggal}
                      onChange={(e) => setTanggal(e.target.value)}
                    />
                  </div>
                </div>

                {jenis !== "lainnya" && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="tgs-program">Program (Opsional)</Label>
                      <Input
                        id="tgs-program"
                        placeholder="Contoh: Brevet AB, Brevet C, BFA"
                        value={program}
                        onChange={(e) => setProgram(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tgs-kelas">Kelas / Unit (Opsional)</Label>
                      <Input
                        id="tgs-kelas"
                        placeholder="Contoh: Brevet AB Angkatan 45"
                        value={namaKelas}
                        onChange={(e) => setNamaKelas(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="tgs-mulai">Jam Mulai</Label>
                    <Input
                      id="tgs-mulai"
                      type="time"
                      value={jamMulai}
                      onChange={(e) => setJamMulai(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tgs-selesai">Jam Selesai</Label>
                    <Input
                      id="tgs-selesai"
                      type="time"
                      value={jamSelesai}
                      onChange={(e) => setJamSelesai(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tgs-lokasi">Lokasi (Opsional)</Label>
                    <Input
                      id="tgs-lokasi"
                      placeholder="Online / Ruang / Gedung"
                      value={lokasi}
                      onChange={(e) => setLokasi(e.target.value)}
                    />
                  </div>
                </div>

                <div className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                  Durasi terhitung:{" "}
                  <strong className="text-foreground">
                    {durasiMenit > 0
                      ? formatDurationMinutes(durasiMenit)
                      : "Jam selesai harus > jam mulai"}
                  </strong>
                  {pic && (
                    <>
                      {" · "}PIC Verifikator:{" "}
                      <strong className="text-foreground">
                        {pic.namaLengkap}
                      </strong>
                    </>
                  )}
                </div>

                {/* Tukar Jadwal (hanya relevan untuk Pengawas Ujian / Admin Jaga) */}
                {jenis !== "lainnya" && (
                  <div className="space-y-2 rounded-xl border border-border/60 p-3">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="tgs-tukar"
                        checked={isTukarJadwal}
                        onCheckedChange={(v) => setIsTukarJadwal(v === true)}
                      />
                      <Label
                        htmlFor="tgs-tukar"
                        className="cursor-pointer text-sm"
                      >
                        Tukar jadwal / menggantikan rekan lain
                      </Label>
                    </div>
                    {isTukarJadwal && (
                      <div className="space-y-1.5 pt-1">
                        <Label htmlFor="tgs-pengganti" className="text-xs">
                          Nama Rekan yang Digantikan
                        </Label>
                        <Input
                          id="tgs-pengganti"
                          placeholder="Masukkan nama pengawas / admin jaga sebelumnya"
                          value={penggantiDariNama}
                          onChange={(e) => setPenggantiDariNama(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="tgs-ket">Keterangan Tambahan (Opsional)</Label>
                  <Textarea
                    id="tgs-ket"
                    rows={3}
                    placeholder="Tambahkan catatan penyesuaian jadwal, rincian tugas, atau informasi untuk PIC & HRD..."
                    value={keterangan}
                    onChange={(e) => setKeterangan(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>
        ) : (
          /* STEP 2: MODERN PREVIEW (Single atau Multi-Item) */
          <div className="space-y-4 py-1">
            <div className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm">
              {/* Banner */}
              <div className="bg-slate-900 px-5 py-4 text-white">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-slate-300">
                      {org.namaSistem}
                      {org.singkatan ? ` · ${org.singkatan}` : ""}
                    </p>
                    <h3 className="mt-0.5 text-base font-semibold tracking-tight">
                      {isMultiMode
                        ? `RINGKASAN ${selectedItems.length} PENGAJUAN PENUGASAN`
                        : "FORMULIR PENGAJUAN PENUGASAN"}
                    </h3>
                  </div>
                  <Badge className="bg-blue-600 text-white hover:bg-blue-600">
                    {isMultiMode
                      ? `${selectedItems.length} Kegiatan`
                      : JENIS_PENUGASAN_LABELS[jenis]}
                  </Badge>
                </div>
              </div>

              {/* Body */}
              <div className="space-y-4 p-5">
                <div className="grid grid-cols-1 gap-3 rounded-xl bg-muted/40 p-3.5 text-sm sm:grid-cols-2">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      Pengaju
                    </p>
                    <p className="mt-0.5 font-semibold text-foreground">
                      {currentUserName}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      PIC Verifikator
                    </p>
                    <p className="mt-0.5 font-semibold text-foreground">
                      {pic?.namaLengkap ?? "—"}
                    </p>
                  </div>
                </div>

                {isMultiMode ? (
                  <div className="space-y-2.5">
                    {selectedItems.map((item, idx) => {
                      const menit = calculateOvertimeMinutes(
                        item.jamMulai,
                        item.jamSelesai,
                      );
                      return (
                        <div
                          key={item.key}
                          className="rounded-xl border border-border/60 bg-muted/15 p-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-muted-foreground">
                                #{idx + 1}
                              </span>
                              <Badge variant="secondary" className="text-[10px]">
                                {JENIS_PENUGASAN_LABELS[item.jenis]}
                              </Badge>
                              {item.program && (
                                <Badge variant="outline" className="text-[10px]">
                                  {item.program}
                                </Badge>
                              )}
                            </div>
                            <span className="font-mono text-muted-foreground">
                              {item.tanggal} · {item.jamMulai}–{item.jamSelesai}{" "}
                              ({formatDurationMinutes(menit)})
                            </span>
                          </div>
                          <p className="mt-1 text-sm font-semibold text-foreground">
                            {item.judulKegiatan}
                            {item.namaKelas ? ` — ${item.namaKelas}` : ""}
                          </p>
                          {item.isTukarJadwal && (
                            <p className="mt-0.5 text-amber-700 dark:text-amber-400">
                              Tukar jadwal
                              {item.penggantiDariNama
                                ? ` (menggantikan ${item.penggantiDariNama})`
                                : ""}
                            </p>
                          )}
                          {item.keterangan && (
                            <p className="mt-0.5 text-muted-foreground">
                              Ket: {item.keterangan}
                            </p>
                          )}
                        </div>
                      );
                    })}
                    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2 text-xs">
                      <span className="text-muted-foreground">
                        Total durasi gabungan ({selectedItems.length} penugasan)
                      </span>
                      <strong className="text-foreground">
                        {formatDurationMinutes(multiTotalMenit)}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5 text-sm">
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Kegiatan / Materi
                      </p>
                      <p className="font-semibold text-foreground">
                        {judulKegiatan}
                      </p>
                    </div>

                    {(program || namaKelas) && (
                      <div className="flex flex-wrap gap-2">
                        {program && <Badge variant="secondary">{program}</Badge>}
                        {namaKelas && <Badge variant="outline">{namaKelas}</Badge>}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <CalendarDays className="h-4 w-4 text-primary" />
                        <span className="font-medium text-foreground">
                          {tanggal}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <Clock className="h-4 w-4 text-primary" />
                        <span className="font-mono text-foreground">
                          {jamMulai} – {jamSelesai} WIB
                        </span>
                        <span className="text-xs">
                          ({formatDurationMinutes(durasiMenit)})
                        </span>
                      </div>
                      {lokasi && (
                        <div className="flex items-center gap-2 text-muted-foreground sm:col-span-2">
                          <MapPin className="h-4 w-4 text-primary" />
                          <span className="text-foreground">{lokasi}</span>
                        </div>
                      )}
                    </div>

                    {isTukarJadwal && (
                      <div className="rounded-lg border border-amber-300/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                        <strong>Tukar Jadwal:</strong>{" "}
                        {penggantiDariNama
                          ? `Menggantikan ${penggantiDariNama}`
                          : "Penyesuaian / tukar jadwal"}
                      </div>
                    )}

                    {keterangan && (
                      <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs">
                        <p className="font-medium text-muted-foreground">
                          Keterangan:
                        </p>
                        <p className="mt-0.5 whitespace-pre-wrap text-foreground">
                          {keterangan}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Alur Persetujuan */}
                <div className="border-t border-border/60 pt-3">
                  <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Alur Verifikasi &amp; Rekap
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      1. Pengaju
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                      <UserCheck className="h-3.5 w-3.5" />
                      2. PIC ({pic?.namaLengkap ?? "—"})
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-1 font-medium text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                      3. Rekap HRD
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          {step === "form" ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Batal
              </Button>
              <Button
                type="button"
                disabled={!canGoPreview}
                onClick={() => setStep("preview")}
              >
                <Eye className="mr-2 h-4 w-4" />
                {isMultiMode
                  ? `Preview (${selectedItems.length} Penugasan)`
                  : "Preview Penugasan"}
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep("form")}
                disabled={submitting}
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                Ubah Data
              </Button>
              <Button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                className="bg-emerald-600 text-white hover:bg-emerald-700"
              >
                {submitting ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Send className="mr-2 h-4 w-4" />
                )}
                {isResubmit
                  ? "Kirim Koreksi ke PIC"
                  : isMultiMode
                    ? `Ajukan ${selectedItems.length} Penugasan ke PIC`
                    : "Ajukan ke PIC"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
