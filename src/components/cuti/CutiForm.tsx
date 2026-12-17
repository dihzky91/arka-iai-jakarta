"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  Info,
  Loader2,
  Lock,
  Paperclip,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  createPengajuanCuti,
  getCutiFormOptions,
  previewEffectiveCutiDates,
  uploadLampiranCuti,
  type CutiFormOptions,
  type CutiUserOption,
} from "@/server/actions/cuti";
import { enumerateDates, JENIS_CUTI_OPTIONS } from "@/lib/cuti-utils";
import { tryDirectHostedUpload } from "@/lib/storage/client-upload";

function formatUserOptionLabel(u: CutiUserOption): string {
  const detail = [u.jabatan, u.divisiNama].filter(Boolean).join(" · ");
  return detail ? `${u.namaLengkap} (${detail})` : u.namaLengkap;
}

export function CutiForm({
  currentUserId,
  onSuccess,
}: {
  currentUserId: string;
  onSuccess?: () => void;
}) {
  const router = useRouter();
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [options, setOptions] = useState<CutiFormOptions | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [form, setForm] = useState({
    jenisCuti: "",
    tanggalMulai: "",
    tanggalSelesai: "",
    alasan: "",
    approverStep1Id: "",
    approverStep2Id: "",
    delegasiUserId: "",
    delegasiCatatan: "",
    ccUserIds: [] as string[],
    lampiranUrl: "",
    lampiranNama: "",
  });

  const requestedYear=Number(form.tanggalMulai.slice(0,4)) || new Date().getFullYear();
  useEffect(() => {
    let active = true;
    const tahun = requestedYear;
    setLoadingOptions(true);
    getCutiFormOptions(tahun)
      .then((res) => {
        if (active) setOptions(res);
      })
      .catch(() => {
        if (active) toast.error("Gagal memuat konfigurasi pengajuan cuti.");
      })
      .finally(() => {
        if (active) setLoadingOptions(false);
      });
    return () => {
      active = false;
    };
  }, [currentUserId, requestedYear]);

  const [dateCalc,setDateCalc] = useState<{invalidOrder:true}|{invalidOrder:false;workingDays:number;totalCalendarDays:number;weekendDays:number;holidayDays:number}|null>(null);
  const [checkingDates,setCheckingDates]=useState(false);
  const [dateError,setDateError]=useState("");
  useEffect(()=>{
    let active=true;
    setDateCalc(null); setDateError("");
    const {tanggalMulai:start,tanggalSelesai:end}=form;
    if(!start||!end) {setCheckingDates(false);return;}
    if(start>end){setDateCalc({invalidOrder:true});setCheckingDates(false);return;}
    setCheckingDates(true);
    const timer=setTimeout(()=>{
      previewEffectiveCutiDates(start,end).then(dates=>{
        if(active)setDateCalc({invalidOrder:false,workingDays:dates.length,totalCalendarDays:enumerateDates(start,end).length,weekendDays:0,holidayDays:0});
      }).catch(e=>{if(active)setDateError(e instanceof Error?e.message:"Jadwal belum dapat diverifikasi.");})
      .finally(()=>{if(active)setCheckingDates(false);});
    },250);
    return ()=>{active=false;clearTimeout(timer);};
  },[form.tanggalMulai,form.tanggalSelesai]);

  const workingDays =
    dateCalc && !dateCalc.invalidOrder ? dateCalc.workingDays : 0;

  const isTwoSteps = (options?.konfigurasi.jumlahTahapApproval ?? 2) === 2;
  const lockedApproverStep2 = options?.konfigurasi.lockedApproverStep2 ?? null;
  const isSelfLockedApprover2 =
    options?.konfigurasi.isSelfLockedApprover2 ?? false;
  const effectiveApproverStep2Id = lockedApproverStep2
    ? lockedApproverStep2.id
    : form.approverStep2Id;

  const selectedJenisMeta = JENIS_CUTI_OPTIONS.find(
    (j) => j.value === form.jenisCuti,
  );

  // Cek validasi saldo (termasuk pending)
  const saldoWarning = useMemo(() => {
    if (!form.jenisCuti || workingDays <= 0 || !options?.saldo) return null;

    if (form.jenisCuti === "tahunan") {
      if (!options.saldo.tahunan) {
        return "Saldo cuti tahunan Anda belum di-generate untuk tahun ini. Hubungi HRD/Admin.";
      }
      const tersedia =
        options.saldo.tahunan.sisaCuti - options.saldo.tahunan.pendingHari;
      if (workingDays > tersedia) {
        return options.saldo.tahunan.pendingHari > 0
          ? `Saldo cuti tahunan tidak mencukupi. Sisa: ${options.saldo.tahunan.sisaCuti} hari, sedang pending: ${options.saldo.tahunan.pendingHari} hari (tersedia ${tersedia} hari), diajukan ${workingDays} hari kerja.`
          : `Sisa cuti tahunan Anda ${options.saldo.tahunan.sisaCuti} hari, tidak mencukupi untuk ${workingDays} hari kerja.`;
      }
    }

    if (form.jenisCuti === "kompensasi") {
      if (!options.saldo.kompensasi) {
        return "Saldo cuti kompensasi Anda belum di-generate untuk tahun ini. Hubungi HRD/Admin.";
      }
      const tersedia =
        options.saldo.kompensasi.sisa - options.saldo.kompensasi.pendingHari;
      if (workingDays > tersedia) {
        return options.saldo.kompensasi.pendingHari > 0
          ? `Saldo cuti kompensasi tidak mencukupi. Sisa: ${options.saldo.kompensasi.sisa} hari, sedang pending: ${options.saldo.kompensasi.pendingHari} hari (tersedia ${tersedia} hari), diajukan ${workingDays} hari kerja.`
          : `Sisa cuti kompensasi Anda ${options.saldo.kompensasi.sisa} hari, tidak mencukupi untuk ${workingDays} hari kerja.`;
      }
    }

    return null;
  }, [form.jenisCuti, workingDays, options?.saldo]);

  const approver1Name =
    options?.approvers.find((a) => a.id === form.approverStep1Id)?.namaLengkap ??
    null;
  const approver2Name =
    lockedApproverStep2?.namaLengkap ??
    options?.approvers.find((a) => a.id === form.approverStep2Id)?.namaLengkap ??
    null;

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error("Ukuran file lampiran maksimal 5 MB.");
      e.target.value = "";
      return;
    }

    setUploading(true);
    try {
      const direct = await tryDirectHostedUpload({
        file,
        folder: `cuti-lampiran/${currentUserId}`,
      });

      if (direct) {
        setForm((f) => ({
          ...f,
          lampiranUrl: direct.url,
          lampiranNama: direct.fileName,
        }));
        toast.success("Lampiran berhasil diunggah.");
        return;
      }

      // Fallback ke Server Action
      const fd = new FormData();
      fd.set("file", file);
      const res = await uploadLampiranCuti(fd);
      if (res.ok) {
        setForm((f) => ({
          ...f,
          lampiranUrl: res.data.url,
          lampiranNama: res.data.fileName,
        }));
        toast.success("Lampiran berhasil diunggah.");
      } else {
        toast.error(res.error);
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal mengunggah lampiran.",
      );
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!form.jenisCuti) {
      toast.error("Pilih jenis cuti terlebih dahulu.");
      return;
    }
    if (!form.tanggalMulai || !form.tanggalSelesai) {
      toast.error("Isi tanggal mulai dan tanggal selesai cuti.");
      return;
    }
    if (dateCalc?.invalidOrder) {
      toast.error("Tanggal selesai tidak boleh lebih awal dari tanggal mulai.");
      return;
    }
    if (workingDays < 1) {
      toast.error(
        "Rentang tanggal hanya mencakup akhir pekan atau cuti bersama (0 hari kerja).",
      );
      return;
    }
    if (!form.approverStep1Id) {
      toast.error(
        `Pilih approver ${options?.konfigurasi.labelTahap1 ?? "Tahap 1"}.`,
      );
      return;
    }
    if (isTwoSteps && !effectiveApproverStep2Id) {
      toast.error(
        `Pilih approver ${options?.konfigurasi.labelTahap2 ?? "Tahap 2"}.`,
      );
      return;
    }
    if (form.alasan.trim().length < 5) {
      toast.error("Alasan cuti minimal 5 karakter.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await createPengajuanCuti({
        jenisCuti: form.jenisCuti,
        tanggalMulai: form.tanggalMulai,
        tanggalSelesai: form.tanggalSelesai,
        alasan: form.alasan,
        approverStep1Id: form.approverStep1Id,
        approverStep2Id: isTwoSteps ? effectiveApproverStep2Id : null,
        delegasiUserId:
          form.delegasiUserId && form.delegasiUserId !== "none"
            ? form.delegasiUserId
            : null,
        delegasiCatatan: form.delegasiCatatan || null,
        ccUserIds: form.ccUserIds,
        lampiranUrl: form.lampiranUrl || null,
        lampiranNama: form.lampiranNama || null,
      });

      if (res.ok) {
        toast.success(
          `Pengajuan cuti (${res.data.jumlahHari} hari kerja) berhasil dikirim ke approver.`,
        );
        setForm({
          jenisCuti: "",
          tanggalMulai: "",
          tanggalSelesai: "",
          alasan: "",
          approverStep1Id: "",
          approverStep2Id: "",
          delegasiUserId: "",
          delegasiCatatan: "",
          ccUserIds: [],
          lampiranUrl: "",
          lampiranNama: "",
        });
        router.refresh();
        onSuccess?.();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error("Gagal mengirim pengajuan cuti.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingOptions) {
    return (
      <Card className="max-w-3xl">
        <CardHeader>
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-24 w-full" />
        </CardContent>
      </Card>
    );
  }

  const saldo = options?.saldo;
  const approversStep1 = (options?.approvers ?? []).filter((a) =>
    isTwoSteps && lockedApproverStep2 ? a.id !== lockedApproverStep2.id : true,
  );
  const approversStep2 = (options?.approvers ?? []).filter(
    (a) => a.id !== form.approverStep1Id,
  );

  return (
    <Card className="max-w-3xl">
      <CardHeader className="border-b border-border/60">
        <CardTitle>Form Pengajuan Cuti</CardTitle>
        <CardDescription>
          Hari kerja dihitung otomatis Senin–Jumat (Sabtu, Minggu, dan Cuti Bersama tidak
          memotong saldo). Pengajuan akan melalui{" "}
          <strong>
            {isTwoSteps ? "2 tahap persetujuan" : "1 tahap persetujuan"}
          </strong>
          .
        </CardDescription>
      </CardHeader>

      <CardContent className="pt-6">
        {/* Saldo Info */}
        {saldo && (saldo.tahunan || saldo.kompensasi) ? (
          <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {saldo.tahunan && (
              <div className="rounded-xl border border-border/60 bg-muted/30 p-3.5">
                <p className="text-xs text-muted-foreground">Sisa Cuti Tahunan</p>
                <p className="mt-0.5 text-xl font-semibold">
                  {saldo.tahunan.sisaCuti}{" "}
                  <span className="text-sm font-normal text-muted-foreground">
                    / {saldo.tahunan.kuotaAwal} hari
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Terpakai: {saldo.tahunan.cutiTerpakai} · Cuti bersama:{" "}
                  {saldo.tahunan.cutiBersamaTerpakai}
                  {saldo.tahunan.pendingHari > 0 && (
                    <span className="font-medium text-blue-600 dark:text-blue-400">
                      {" "}
                      · Pending: {saldo.tahunan.pendingHari} hari
                    </span>
                  )}
                </p>
              </div>
            )}
            {saldo.kompensasi && (
              <div className="rounded-xl border border-border/60 bg-muted/30 p-3.5">
                <p className="text-xs text-muted-foreground">
                  Sisa Cuti Kompensasi
                </p>
                <p className="mt-0.5 text-xl font-semibold">
                  {saldo.kompensasi.sisa}{" "}
                  <span className="text-sm font-normal text-muted-foreground">
                    / {saldo.kompensasi.kuota} hari
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Terpakai: {saldo.kompensasi.terpakai}
                  {saldo.kompensasi.pendingHari > 0 && (
                    <span className="font-medium text-blue-600 dark:text-blue-400">
                      {" "}
                      · Pending: {saldo.kompensasi.pendingHari} hari
                    </span>
                  )}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="mb-6 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Saldo cuti tahun berjalan Anda belum tersedia. Hubungi HRD/Admin untuk
              melakukan Sync Saldo Karyawan agar dapat mengajukan Cuti Tahunan/Kompensasi.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Jenis & Tanggal */}
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="jenisCuti">Jenis Cuti *</Label>
              <Select
                value={form.jenisCuti}
                onValueChange={(v) => setForm((f) => ({ ...f, jenisCuti: v }))}
              >
                <SelectTrigger id="jenisCuti">
                  <SelectValue placeholder="Pilih jenis cuti" />
                </SelectTrigger>
                <SelectContent>
                  {JENIS_CUTI_OPTIONS.filter((j) => j.value !== "lainnya" && j.value !== "sakit").map((j) => (
                    <SelectItem key={j.value} value={j.value}>
                      {j.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedJenisMeta?.hint && (
                <p className="text-xs text-muted-foreground">
                  {selectedJenisMeta.hint}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="tanggalMulai">Tanggal Mulai *</Label>
                <Input
                  id="tanggalMulai"
                  type="date"
                  value={form.tanggalMulai}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      tanggalMulai: e.target.value,
                      tanggalSelesai:
                        !f.tanggalSelesai || f.tanggalSelesai < e.target.value
                          ? e.target.value
                          : f.tanggalSelesai,
                    }))
                  }
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="tanggalSelesai">Tanggal Selesai *</Label>
                <Input
                  id="tanggalSelesai"
                  type="date"
                  min={form.tanggalMulai || undefined}
                  value={form.tanggalSelesai}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, tanggalSelesai: e.target.value }))
                  }
                  required
                />
              </div>
            </div>

            {/* Rincian Perhitungan Hari Kerja */}
            {checkingDates && <p className="text-sm text-muted-foreground">Memeriksa jadwal kerja efektif…</p>}
            {dateError && <p className="text-sm text-destructive">{dateError}</p>}
            {dateCalc && (
              <div
                className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-sm ${
                  dateCalc.invalidOrder || workingDays === 0
                    ? "border-destructive/50 bg-destructive/5 text-destructive"
                    : "border-primary/25 bg-primary/5 text-foreground"
                }`}
              >
                <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" />
                {dateCalc.invalidOrder ? (
                  <p>Tanggal selesai tidak boleh lebih awal dari tanggal mulai.</p>
                ) : workingDays === 0 ? (
                  <p>
                    Rentang yang dipilih tidak memiliki hari kerja efektif.
                  </p>
                ) : (
                  <div>
                    <p>
                      Durasi terhitung: <strong>{workingDays} hari kerja</strong>
                      {dateCalc.totalCalendarDays > workingDays && (
                        <span className="text-muted-foreground">
                          {" "}
                          (dari {dateCalc.totalCalendarDays} hari kalender)
                        </span>
                      )}
                    </p>
                    {(dateCalc.weekendDays > 0 || dateCalc.holidayDays > 0) && (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Otomatis tidak dihitung:{" "}
                        {[
                          dateCalc.weekendDays > 0
                            ? `${dateCalc.weekendDays} hari akhir pekan (Sabtu/Minggu)`
                            : null,
                          dateCalc.holidayDays > 0
                            ? `${dateCalc.holidayDays} hari Cuti Bersama`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" & ")}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {saldoWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-destructive/50 bg-destructive/5 p-3.5 text-sm text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>{saldoWarning}</p>
              </div>
            )}
          </div>

          {/* Alur Persetujuan (Approver) */}
          <div className="space-y-4 rounded-xl border border-border/60 bg-muted/20 p-4">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold text-foreground">
                Tujuan Persetujuan (Approver)
              </h3>
            </div>

            {isSelfLockedApprover2 && (
              <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Karena Anda ditetapkan sebagai Approver Tahap 2, pengajuan cuti Anda
                  otomatis menggunakan <strong>1 tahap persetujuan</strong> ke approver
                  lain.
                </p>
              </div>
            )}

            {options && approversStep1.length === 0 ? (
              <p className="text-sm text-destructive">
                Belum ada akun aktif lain yang memiliki izin persetujuan cuti (`cuti:approve`).
                Hubungi Administrator.
              </p>
            ) : (
              <div
                className={`grid grid-cols-1 gap-4 ${
                  isTwoSteps ? "sm:grid-cols-2" : ""
                }`}
              >
                <div className="space-y-2">
                  <Label htmlFor="approverStep1">
                    {isTwoSteps ? "Tahap 1: " : ""}
                    {options?.konfigurasi.labelTahap1 ?? "Atasan Langsung"} *
                  </Label>
                  <Select
                    value={form.approverStep1Id}
                    onValueChange={(v) =>
                      setForm((f) => ({
                        ...f,
                        approverStep1Id: v,
                        approverStep2Id:
                          f.approverStep2Id === v ? "" : f.approverStep2Id,
                      }))
                    }
                  >
                    <SelectTrigger id="approverStep1">
                      <SelectValue
                        placeholder={
                          isTwoSteps ? "Pilih approver tahap 1" : "Pilih approver"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {approversStep1.map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {formatUserOptionLabel(u)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {isTwoSteps && (
                  <div className="space-y-2">
                    <Label htmlFor="approverStep2">
                      Tahap 2: {options?.konfigurasi.labelTahap2 ?? "HRD / Direktur Eksekutif"} *
                    </Label>
                    {lockedApproverStep2 ? (
                      <div className="space-y-1">
                        <div
                          id="approverStep2"
                          className="flex min-h-10 items-center justify-between gap-2 rounded-md border border-input bg-muted/50 px-3 py-2 text-sm text-foreground"
                        >
                          <span className="truncate font-medium">
                            {formatUserOptionLabel(lockedApproverStep2)}
                          </span>
                          <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Approver tahap 2 dikunci otomatis sesuai konfigurasi cuti.
                        </p>
                      </div>
                    ) : (
                      <Select
                        value={form.approverStep2Id}
                        onValueChange={(v) =>
                          setForm((f) => ({ ...f, approverStep2Id: v }))
                        }
                      >
                        <SelectTrigger id="approverStep2">
                          <SelectValue placeholder="Pilih approver tahap 2" />
                        </SelectTrigger>
                        <SelectContent>
                          {approversStep2.map((u) => (
                            <SelectItem key={u.id} value={u.id}>
                              {formatUserOptionLabel(u)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Preview Alur Singkat */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-background/80 px-3 py-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Alur:</span>
              <span className="rounded bg-muted px-2 py-0.5 font-medium text-foreground">
                Anda (Pemohon)
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
              <span className="rounded bg-blue-50 px-2 py-0.5 font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                1. {approver1Name ?? options?.konfigurasi.labelTahap1}
              </span>
              {isTwoSteps && (
                <>
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    2. {approver2Name ?? options?.konfigurasi.labelTahap2}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Alasan */}
          <div className="space-y-2">
            <Label htmlFor="alasan">Alasan / Keperluan Cuti *</Label>
            <Textarea
              id="alasan"
              placeholder="Jelaskan keperluan cuti secara singkat dan jelas..."
              value={form.alasan}
              onChange={(e) =>
                setForm((f) => ({ ...f, alasan: e.target.value }))
              }
              rows={3}
              maxLength={1000}
              required
            />
          </div>

          {/* PIC Pengganti / Delegasi Tugas */}
          <div className="space-y-3 rounded-xl border border-border/60 p-4">
            <div>
              <Label htmlFor="delegasiUser">
                PIC Pengganti / Delegasi Tugas (Opsional)
              </Label>
              <p className="text-xs text-muted-foreground">
                Pilih rekan kerja yang meng-cover pekerjaan Anda selama cuti.
              </p>
            </div>
            <Select
              value={form.delegasiUserId || "none"}
              onValueChange={(v) =>
                setForm((f) => ({
                  ...f,
                  delegasiUserId: v === "none" ? "" : v,
                  delegasiCatatan: v === "none" ? "" : f.delegasiCatatan,
                }))
              }
            >
              <SelectTrigger id="delegasiUser">
                <SelectValue placeholder="Tidak ada PIC pengganti" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Tidak ada PIC pengganti</SelectItem>
                {(options?.colleagues ?? []).map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {formatUserOptionLabel(u)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {form.delegasiUserId && (
              <div className="space-y-1.5">
                <Label htmlFor="delegasiCatatan">
                  Catatan Serah Terima Tugas (Opsional)
                </Label>
                <Textarea
                  id="delegasiCatatan"
                  rows={2}
                  maxLength={500}
                  placeholder="Contoh: Follow up peserta brevet angkatan 12 & cek inbox divisi..."
                  value={form.delegasiCatatan}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, delegasiCatatan: e.target.value }))
                  }
                />
              </div>
            )}
          </div>

          {/* CC / Tembusan ke Tim Divisi atau Rekan Kerja */}
          <div className="space-y-3 rounded-xl border border-border/60 p-4">
            <div>
              <Label className="flex items-center gap-1.5">
                <Users className="h-4 w-4 text-primary" />
                CC / Tembusan (Opsional)
              </Label>
              <p className="text-xs text-muted-foreground">
                Kirim tembusan notifikasi ke tim divisi atau rekan kerja tertentu yang perlu mengetahui jadwal cuti Anda.
              </p>
            </div>

            {(() => {
              const colleagues = options?.colleagues ?? [];
              const divisions = Array.from(
                new Set(colleagues.map((c) => c.divisiNama).filter((d): d is string => Boolean(d))),
              ).sort();
              const selectedSet = new Set(form.ccUserIds);
              const availableToAdd = colleagues.filter((c) => !selectedSet.has(c.id));

              return (
                <>
                  {divisions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-muted-foreground mr-1">Tambah per divisi:</span>
                      {divisions.map((divName) => (
                        <Button
                          key={divName}
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => {
                            const divIds = colleagues
                              .filter((c) => c.divisiNama === divName)
                              .map((c) => c.id);
                            setForm((f) => ({
                              ...f,
                              ccUserIds: Array.from(new Set([...f.ccUserIds, ...divIds])),
                            }));
                          }}
                        >
                          + {divName}
                        </Button>
                      ))}
                    </div>
                  )}

                  <Select
                    value=""
                    onValueChange={(uid) => {
                      if (!uid) return;
                      setForm((f) => ({
                        ...f,
                        ccUserIds: f.ccUserIds.includes(uid)
                          ? f.ccUserIds
                          : [...f.ccUserIds, uid],
                      }));
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pilih rekan kerja untuk ditambahkan ke CC..." />
                    </SelectTrigger>
                    <SelectContent>
                      {availableToAdd.length === 0 ? (
                        <SelectItem value="__empty" disabled>
                          Semua rekan sudah dipilih
                        </SelectItem>
                      ) : (
                        availableToAdd.map((u) => (
                          <SelectItem key={u.id} value={u.id}>
                            {formatUserOptionLabel(u)}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>

                  {form.ccUserIds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {form.ccUserIds.map((uid) => {
                        const person = colleagues.find((c) => c.id === uid);
                        return (
                          <Badge
                            key={uid}
                            variant="secondary"
                            className="flex items-center gap-1 pr-1"
                          >
                            <span>{person?.namaLengkap ?? uid}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setForm((f) => ({
                                  ...f,
                                  ccUserIds: f.ccUserIds.filter((id) => id !== uid),
                                }))
                              }
                              className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                              aria-label={`Hapus ${person?.namaLengkap ?? "penerima"} dari CC`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </Badge>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          {/* Upload Lampiran */}
          <div className="space-y-2">
            <Label htmlFor="lampiranFile">
              Lampiran Pendukung (Opsional
              {form.jenisCuti === "sakit" ? " · Disarankan Surat Dokter" : ""})
            </Label>
            {form.lampiranUrl ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/20 px-3.5 py-2.5 text-sm">
                <div className="flex min-w-0 items-center gap-2">
                  <Paperclip className="h-4 w-4 shrink-0 text-primary" />
                  <a
                    href={form.lampiranUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate font-medium text-primary hover:underline"
                  >
                    {form.lampiranNama || "File Lampiran"}
                  </a>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setForm((f) => ({ ...f, lampiranUrl: "", lampiranNama: "" }))
                  }
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ) : (
              <label
                htmlFor="lampiranFile"
                className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-4 text-sm text-muted-foreground transition-colors hover:bg-muted/40"
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Mengunggah lampiran...</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" />
                    <span>
                      Klik untuk unggah PDF / JPG / PNG / WebP (maks. 5 MB)
                    </span>
                  </>
                )}
                <input
                  id="lampiranFile"
                  type="file"
                  accept=".pdf,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleUploadFile}
                  disabled={uploading}
                />
              </label>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="submit"
              disabled={
                submitting ||
                uploading || checkingDates || !!dateError || !dateCalc ||
                Boolean(saldoWarning) ||
                Boolean(dateCalc?.invalidOrder) ||
                (Boolean(dateCalc) && workingDays === 0)
              }
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Mengirim Pengajuan...
                </>
              ) : (
                "Ajukan Cuti"
              )}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

