"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Layers,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import { SerialConfigDialog } from "@/components/sertifikat/SerialConfigDialog";
import { ShareBatchNumbersDialog } from "@/components/sertifikat/ShareBatchNumbersDialog";
import {
  generateBatch,
  generateBulkBatches,
  type BatchDetailRow,
  type CertificateBatchClassOption,
  type StaffWhatsappTarget,
} from "@/server/actions/sertifikat/nomor/batches";
import type { ClassType, Program } from "@/server/db/schema";
import { cn, getTodayIsoInJakarta } from "@/lib/utils";

const formSchema = z
  .object({
    sourceMode: z.enum(["existing", "manual"]),
    useCustomAngkatanFormat: z.boolean().default(false),
    kelasId: z.string().optional(),
    overrideAngkatan: z.number().int().min(1).max(999).optional(),
    overrideCertificateClassCode: z.enum(["01", "02", "03"]).optional(),
    manualNamaKelas: z.string().trim().optional(),
    manualProgramId: z.string().optional(),
    manualClassTypeId: z.string().optional(),
    manualMode: z.enum(["offline", "online"]),
    manualStartDate: z.string().optional(),
    manualAngkatan: z.number().int().min(1).max(999).optional(),
    manualCertificateClassCode: z.enum(["01", "02", "03"]).optional(),
    quantity: z.coerce
      .number()
      .int("Jumlah harus bilangan bulat.")
      .min(1, "Minimal 1 sertifikat.")
      .max(1000, "Maksimal 1000 per batch."),
    notes: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.sourceMode === "existing") {
      if (!value.kelasId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["kelasId"],
          message: "Kelas wajib dipilih.",
        });
      }
      return;
    }

    const requiredManualFields: Array<[keyof FormValues, string]> = [
      ["manualNamaKelas", "Nama kelas wajib diisi."],
      ["manualProgramId", "Program wajib dipilih."],
      ["manualClassTypeId", "Tipe kelas wajib dipilih."],
      ["manualStartDate", "Tanggal mulai wajib diisi."],
      ["manualAngkatan", "Angkatan wajib diisi."],
      ["manualCertificateClassCode", "Kode kelas sertifikat wajib dipilih."],
    ];

    for (const [field, message] of requiredManualFields) {
      if (!value[field]) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
      }
    }
  });

type FormValues = z.input<typeof formSchema>;
type PageMode = "existing" | "manual" | "bulk";

type BulkRow = {
  id: string;
  kelasId: string;
  quantity: string;
  useCustomAngkatanFormat: boolean;
  overrideAngkatan: string;
  overrideCertificateClassCode: "" | "01" | "02" | "03";
};

interface GenerateBatchFormProps {
  classes: CertificateBatchClassOption[];
  programs: Program[];
  classTypes: ClassType[];
  lastSerial: number;
  maxUsedSerial?: number;
  staffTargets?: StaffWhatsappTarget[];
}

function FormError({ message }: { message?: string }) {
  return message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null;
}

function setOptionalNumber(value: string) {
  return value ? Number(value) : undefined;
}

function previewNumbers(
  angkatan: number | null | undefined,
  classTypeCode: string | null | undefined,
  quantity: unknown,
  lastSerial: number,
  useCustomAngkatanFormat: boolean,
) {
  const qty = Number(quantity);
  const baseSerial = Number(lastSerial);
  if (
    !angkatan ||
    !classTypeCode ||
    !Number.isFinite(qty) ||
    !Number.isInteger(qty) ||
    qty < 1
  ) {
    return null;
  }
  const angkatanPrefix = useCustomAngkatanFormat
    ? String(angkatan)
    : String(angkatan).padStart(3, "0");
  const start = baseSerial + 1;
  const end = baseSerial + qty;
  return {
    first: `${angkatanPrefix}${classTypeCode}.${start}`,
    last: `${angkatanPrefix}${classTypeCode}.${end}`,
    start,
    end,
    qty,
  };
}

function createEmptyBulkRow(): BulkRow {
  return {
    id: crypto.randomUUID(),
    kelasId: "",
    quantity: "",
    useCustomAngkatanFormat: false,
    overrideAngkatan: "",
    overrideCertificateClassCode: "",
  };
}

export function GenerateBatchForm({
  classes,
  programs,
  classTypes,
  lastSerial,
  maxUsedSerial = 0,
  staffTargets = [],
}: GenerateBatchFormProps) {
  const router = useRouter();
  const [pageMode, setPageMode] = useState<PageMode>("existing");
  const [bulkRows, setBulkRows] = useState<BulkRow[]>([
    createEmptyBulkRow(),
    createEmptyBulkRow(),
  ]);
  const [bulkNotes, setBulkNotes] = useState("");
  const [bulkResult, setBulkResult] = useState<BatchDetailRow[] | null>(null);
  const [isPending, startTransition] = useTransition();

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      sourceMode: "existing",
      useCustomAngkatanFormat: false,
      kelasId: "",
      overrideAngkatan: undefined,
      overrideCertificateClassCode: undefined,
      manualNamaKelas: "",
      manualProgramId: "",
      manualClassTypeId: "",
      manualMode: "offline",
      manualStartDate: getTodayIsoInJakarta(),
      manualAngkatan: undefined,
      manualCertificateClassCode: undefined,
      quantity: undefined,
      notes: "",
    },
  });

  const sourceMode = form.watch("sourceMode");
  const selectedClassId = form.watch("kelasId");
  const selectedClass = useMemo(
    () => classes.find((item) => item.id === selectedClassId) ?? null,
    [classes, selectedClassId],
  );
  const watchQuantity = form.watch("quantity");
  const useCustomAngkatanFormat = form.watch("useCustomAngkatanFormat") ?? false;

  const singlePreview =
    pageMode === "existing"
      ? previewNumbers(
          selectedClass?.angkatan ?? form.watch("overrideAngkatan"),
          selectedClass?.certificateClassCode ??
            form.watch("overrideCertificateClassCode"),
          watchQuantity,
          lastSerial,
          useCustomAngkatanFormat,
        )
      : pageMode === "manual"
        ? previewNumbers(
            form.watch("manualAngkatan"),
            form.watch("manualCertificateClassCode"),
            watchQuantity,
            lastSerial,
            useCustomAngkatanFormat,
          )
        : null;

  const bulkPreviews = useMemo(() => {
    let runningSerial = Number(lastSerial);
    return bulkRows.map((row) => {
      const cls = classes.find((c) => c.id === row.kelasId) ?? null;
      const angkatan =
        cls?.angkatan ?? (row.overrideAngkatan ? Number(row.overrideAngkatan) : null);
      const code =
        cls?.certificateClassCode ??
        (row.overrideCertificateClassCode || null);
      const p = previewNumbers(
        angkatan,
        code,
        row.quantity,
        runningSerial,
        row.useCustomAngkatanFormat,
      );
      if (p) {
        runningSerial = p.end;
      }
      return { row, cls, preview: p };
    });
  }, [bulkRows, classes, lastSerial]);

  const bulkSummary = useMemo(() => {
    const valid = bulkPreviews.filter((item) => item.preview !== null);
    const totalCerts = valid.reduce((sum, item) => sum + (item.preview?.qty ?? 0), 0);
    const firstStart = valid[0]?.preview?.start ?? null;
    const lastEnd = valid[valid.length - 1]?.preview?.end ?? null;
    return { validCount: valid.length, totalCerts, firstStart, lastEnd };
  }, [bulkPreviews]);

  const needsExistingOverride = Boolean(
    selectedClass && (!selectedClass.angkatan || !selectedClass.certificateClassCode),
  );

  function switchPageMode(mode: PageMode) {
    setPageMode(mode);
    setBulkResult(null);
    if (mode === "existing" || mode === "manual") {
      form.setValue("sourceMode", mode, { shouldValidate: true });
    }
  }

  function handleSubmitSingle(values: FormValues) {
    startTransition(async () => {
      const result = await generateBatch(values);

      if (result.ok) {
        toast.success(
          `Batch berhasil digenerate! Nomor ${result.data.firstNumber} s/d ${result.data.lastNumber}.`,
        );
        router.push(`/sertifikat/nomor/${result.data.batch.id}`);
      } else {
        toast.error(result.error);
      }
    });
  }

  function updateBulkRow(id: string, patch: Partial<BulkRow>) {
    setBulkRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }

  function removeBulkRow(id: string) {
    setBulkRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  }

  function handleSubmitBulk(e: React.FormEvent) {
    e.preventDefault();

    const payloadItems: Array<{
      kelasId: string;
      quantity: number;
      useCustomAngkatanFormat: boolean;
      overrideAngkatan?: number;
      overrideCertificateClassCode?: "01" | "02" | "03";
    }> = [];
    for (let i = 0; i < bulkRows.length; i++) {
      const row = bulkRows[i]!;
      const qty = Number(row.quantity);
      if (!row.kelasId) {
        toast.error(`Baris #${i + 1}: Kelas wajib dipilih.`);
        return;
      }
      if (!Number.isInteger(qty) || qty < 1 || qty > 1000) {
        toast.error(`Baris #${i + 1}: Jumlah sertifikat harus 1–1000.`);
        return;
      }
      payloadItems.push({
        kelasId: row.kelasId,
        quantity: qty,
        useCustomAngkatanFormat: row.useCustomAngkatanFormat,
        overrideAngkatan: row.overrideAngkatan
          ? Number(row.overrideAngkatan)
          : undefined,
        overrideCertificateClassCode: row.overrideCertificateClassCode || undefined,
      });
    }

    startTransition(async () => {
      const result = await generateBulkBatches({
        items: payloadItems,
        notes: bulkNotes.trim() || undefined,
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setBulkResult(result.data.batches);
      toast.success(
        `${result.data.batches.length} batch berhasil digenerate (Serial #${result.data.startSerial} s/d #${result.data.endSerial}).`,
      );
      router.refresh();
    });
  }

  async function handleCopyBulkNumbers() {
    if (!bulkResult) return;
    const allNumbers = bulkResult.flatMap((b) =>
      b.items.filter((i) => i.status === "active").map((i) => i.fullNumber),
    );
    try {
      await navigator.clipboard.writeText(allNumbers.join("\n"));
      toast.success(`${allNumbers.length} nomor berhasil disalin.`);
    } catch {
      toast.error("Gagal menyalin ke clipboard.");
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.25fr_0.85fr] items-start">
      {/* Kolom Kiri: Form */}
      <Card className="rounded-[24px] border border-border/60 shadow-sm">
        <CardContent className="pt-6 space-y-5">
          {/* Mode Switcher */}
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-muted/60 p-1">
            <button
              type="button"
              onClick={() => switchPageMode("existing")}
              className={cn(
                "rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-colors",
                pageMode === "existing"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
              )}
            >
              Kelas Existing
            </button>
            <button
              type="button"
              onClick={() => switchPageMode("manual")}
              className={cn(
                "rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-colors",
                pageMode === "manual"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
              )}
            >
              Override Manual
            </button>
            <button
              type="button"
              onClick={() => switchPageMode("bulk")}
              className={cn(
                "rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-colors flex items-center justify-center gap-1.5",
                pageMode === "bulk"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
              )}
            >
              <Layers className="h-3.5 w-3.5" />
              Multi-Kelas (Bulk)
            </button>
          </div>

          {pageMode === "bulk" ? (
            bulkResult ? (
              <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/20 p-5">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                      {bulkResult.length} Batch Berhasil Digenerate!
                    </p>
                    <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80 mt-0.5">
                      Anda bisa langsung menyalin atau mengirim seluruh nomor ke WhatsApp staf.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {bulkResult.map((b, idx) => (
                    <div
                      key={b.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-card px-3.5 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium">
                          {idx + 1}. {b.kelasName ?? `${b.programName} Angkatan ${b.angkatan}`}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {b.classTypeName} · {b.quantityRequested} nomor
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold">
                        {b.firstCertificateNumber} s/d {b.lastCertificateNumber}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button type="button" variant="outline" onClick={handleCopyBulkNumbers}>
                    <Copy className="mr-2 h-4 w-4" />
                    Copy Semua Nomor
                  </Button>
                  <ShareBatchNumbersDialog
                    batches={bulkResult}
                    staffTargets={staffTargets}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => router.push("/sertifikat/nomor")}
                  >
                    Ke Daftar Batch
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitBulk} className="space-y-4">
                <div className="space-y-3">
                  {bulkRows.map((row, index) => {
                    const cls = classes.find((c) => c.id === row.kelasId) ?? null;
                    const needsOverride = Boolean(
                      cls && (!cls.angkatan || !cls.certificateClassCode),
                    );
                    return (
                      <div
                        key={row.id}
                        className="rounded-2xl border border-border/60 bg-muted/20 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Kelas #{index + 1}
                          </span>
                          {bulkRows.length > 1 ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-destructive hover:bg-destructive/10"
                              onClick={() => removeBulkRow(row.id)}
                              title="Hapus baris"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>

                        <div className="grid gap-3 sm:grid-cols-[1fr_130px]">
                          <div className="space-y-1">
                            <Label className="text-xs">Kelas Pelatihan</Label>
                            <Select
                              value={row.kelasId}
                              onValueChange={(value) =>
                                updateBulkRow(row.id, { kelasId: value })
                              }
                            >
                              <SelectTrigger className="w-full bg-background">
                                <SelectValue placeholder="Pilih kelas..." />
                              </SelectTrigger>
                              <SelectContent>
                                {classes.map((k) => (
                                  <SelectItem key={k.id} value={k.id}>
                                    {k.namaKelas} - {k.programName}
                                    {k.hasActiveBatch ? " [Sudah ada batch]" : ""}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>

                          <div className="space-y-1">
                            <Label className="text-xs">Jumlah</Label>
                            <Input
                              type="number"
                              min={1}
                              max={1000}
                              placeholder="Mis. 15"
                              className="bg-background"
                              value={row.quantity}
                              onChange={(e) =>
                                updateBulkRow(row.id, { quantity: e.target.value })
                              }
                            />
                          </div>
                        </div>

                        {cls?.hasActiveBatch ? (
                          <p className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            Kelas ini sudah memiliki batch aktif. Pastikan tidak duplikat.
                          </p>
                        ) : null}

                        {needsOverride ? (
                          <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-amber-200 bg-amber-50/50 dark:border-amber-900/60 dark:bg-amber-950/20 p-3">
                            {!cls?.angkatan ? (
                              <div className="space-y-1">
                                <Label className="text-xs">Angkatan</Label>
                                <Input
                                  type="number"
                                  min={1}
                                  max={999}
                                  placeholder="Contoh: 239"
                                  value={row.overrideAngkatan}
                                  onChange={(e) =>
                                    updateBulkRow(row.id, {
                                      overrideAngkatan: e.target.value,
                                    })
                                  }
                                />
                              </div>
                            ) : null}
                            {!cls?.certificateClassCode ? (
                              <div className="space-y-1">
                                <Label className="text-xs">Kode Sertifikat</Label>
                                <Select
                                  value={row.overrideCertificateClassCode}
                                  onValueChange={(value) =>
                                    updateBulkRow(row.id, {
                                      overrideCertificateClassCode: value as
                                        | "01"
                                        | "02"
                                        | "03",
                                    })
                                  }
                                >
                                  <SelectTrigger className="w-full">
                                    <SelectValue placeholder="Pilih kode" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="01">01 - Kelas pagi</SelectItem>
                                    <SelectItem value="02">02 - Kelas siang</SelectItem>
                                    <SelectItem value="03">
                                      03 - Kelas sore / ekstra
                                    </SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                            ) : null}
                          </div>
                        ) : null}

                        <div className="flex items-center gap-2 pt-0.5">
                          <Checkbox
                            id={`bulk-custom-${row.id}`}
                            checked={row.useCustomAngkatanFormat}
                            onCheckedChange={(checked) =>
                              updateBulkRow(row.id, {
                                useCustomAngkatanFormat: checked === true,
                              })
                            }
                          />
                          <Label
                            htmlFor={`bulk-custom-${row.id}`}
                            className="text-xs font-normal text-muted-foreground"
                          >
                            Format angkatan tanpa 0 di depan (mis. BFA 18 → 1801)
                          </Label>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setBulkRows((prev) =>
                      prev.length < 20 ? [...prev, createEmptyBulkRow()] : prev,
                    )
                  }
                  disabled={bulkRows.length >= 20}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Tambah Kelas
                </Button>

                <div className="space-y-1.5">
                  <Label>
                    Catatan{" "}
                    <span className="font-normal text-muted-foreground">(opsional)</span>
                  </Label>
                  <Textarea
                    placeholder="Keterangan tambahan untuk seluruh batch ini..."
                    value={bulkNotes}
                    onChange={(e) => setBulkNotes(e.target.value)}
                  />
                </div>

                <div className="flex justify-end gap-3 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => router.push("/sertifikat/nomor")}
                  >
                    Batal
                  </Button>
                  <Button
                    type="submit"
                    disabled={isPending || bulkSummary.validCount === 0}
                  >
                    {isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : null}
                    Generate {bulkRows.length} Batch
                  </Button>
                </div>
              </form>
            )
          ) : (
            <form onSubmit={form.handleSubmit(handleSubmitSingle)} className="space-y-5">
              {sourceMode === "existing" ? (
                <>
                  <div className="space-y-1.5">
                    <Label>Kelas Pelatihan</Label>
                    <Select
                      value={form.watch("kelasId")}
                      onValueChange={(value) =>
                        form.setValue("kelasId", value, { shouldValidate: true })
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Pilih kelas..." />
                      </SelectTrigger>
                      <SelectContent>
                        {classes.map((kelas) => (
                          <SelectItem key={kelas.id} value={kelas.id}>
                            {kelas.namaKelas} - {kelas.programName}
                            {kelas.hasActiveBatch ? " [Sudah ada batch]" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormError message={form.formState.errors.kelasId?.message} />
                  </div>

                  {selectedClass?.hasActiveBatch ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/20 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>
                        Kelas ini sudah pernah dibuatkan batch aktif sebelumnya. Pastikan Anda memang ingin menambah batch baru.
                      </span>
                    </div>
                  ) : null}

                  {selectedClass ? (
                    <div className="grid gap-3 rounded-2xl border border-border/60 bg-muted/25 p-4 text-sm sm:grid-cols-3">
                      <div>
                        <p className="text-xs text-muted-foreground">Program</p>
                        <p className="font-medium">{selectedClass.programName}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Tipe Kelas</p>
                        <p className="font-medium">{selectedClass.classTypeName}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Angkatan / Kode</p>
                        <p className="font-mono font-medium">
                          {selectedClass.angkatan ?? "-"} /{" "}
                          {selectedClass.certificateClassCode ?? "-"}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  {needsExistingOverride ? (
                    <div className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/20 p-4">
                      <p className="text-xs font-medium text-amber-900 dark:text-amber-200">
                        Kelas ini belum memiliki angkatan atau kode kelas sertifikat. Lengkapi sekali untuk disimpan ke kelas.
                      </p>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {!selectedClass?.angkatan ? (
                          <div className="space-y-1.5">
                            <Label>Angkatan Sertifikat</Label>
                            <Input
                              type="number"
                              min={1}
                              max={999}
                              placeholder="Contoh: 239"
                              value={form.watch("overrideAngkatan") ?? ""}
                              onChange={(e) =>
                                form.setValue(
                                  "overrideAngkatan",
                                  setOptionalNumber(e.target.value),
                                )
                              }
                            />
                          </div>
                        ) : null}

                        {!selectedClass?.certificateClassCode ? (
                          <div className="space-y-1.5">
                            <Label>Kode Kelas Sertifikat</Label>
                            <Select
                              value={form.watch("overrideCertificateClassCode") ?? ""}
                              onValueChange={(value) =>
                                form.setValue(
                                  "overrideCertificateClassCode",
                                  value as "01" | "02" | "03",
                                )
                              }
                            >
                              <SelectTrigger className="w-full">
                                <SelectValue placeholder="Pilih kode" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="01">01 - Kelas pagi</SelectItem>
                                <SelectItem value="02">02 - Kelas siang</SelectItem>
                                <SelectItem value="03">
                                  03 - Kelas sore / ekstra
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>Nama Kelas Real</Label>
                    <Input
                      placeholder="mis. Brevet AB Angkatan 239 Siang"
                      {...form.register("manualNamaKelas")}
                    />
                    <FormError message={form.formState.errors.manualNamaKelas?.message} />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>Program</Label>
                      <Select
                        value={form.watch("manualProgramId") ?? ""}
                        onValueChange={(value) =>
                          form.setValue("manualProgramId", value, {
                            shouldValidate: true,
                          })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Pilih program..." />
                        </SelectTrigger>
                        <SelectContent>
                          {programs.map((program) => (
                            <SelectItem key={program.id} value={program.id}>
                              {program.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormError message={form.formState.errors.manualProgramId?.message} />
                    </div>

                    <div className="space-y-1.5">
                      <Label>Tipe Kelas</Label>
                      <Select
                        value={form.watch("manualClassTypeId") ?? ""}
                        onValueChange={(value) =>
                          form.setValue("manualClassTypeId", value, {
                            shouldValidate: true,
                          })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Pilih tipe kelas..." />
                        </SelectTrigger>
                        <SelectContent>
                          {classTypes.map((classType) => (
                            <SelectItem key={classType.id} value={classType.id}>
                              {classType.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormError
                        message={form.formState.errors.manualClassTypeId?.message}
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>Metode</Label>
                      <Select
                        value={form.watch("manualMode")}
                        onValueChange={(value) =>
                          form.setValue("manualMode", value as "offline" | "online")
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="offline">Offline</SelectItem>
                          <SelectItem value="online">Online</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Tanggal Mulai</Label>
                      <Input type="date" {...form.register("manualStartDate")} />
                      <FormError message={form.formState.errors.manualStartDate?.message} />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>Angkatan Sertifikat</Label>
                      <Input
                        type="number"
                        min={1}
                        max={999}
                        placeholder="Contoh: 239"
                        value={form.watch("manualAngkatan") ?? ""}
                        onChange={(e) =>
                          form.setValue(
                            "manualAngkatan",
                            setOptionalNumber(e.target.value),
                            { shouldValidate: true },
                          )
                        }
                      />
                      <FormError message={form.formState.errors.manualAngkatan?.message} />
                    </div>

                    <div className="space-y-1.5">
                      <Label>Kode Kelas Sertifikat</Label>
                      <Select
                        value={form.watch("manualCertificateClassCode") ?? ""}
                        onValueChange={(value) =>
                          form.setValue(
                            "manualCertificateClassCode",
                            value as "01" | "02" | "03",
                            { shouldValidate: true },
                          )
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Pilih kode" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="01">01 - Kelas pagi</SelectItem>
                          <SelectItem value="02">02 - Kelas siang</SelectItem>
                          <SelectItem value="03">03 - Kelas sore / ekstra</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormError
                        message={
                          form.formState.errors.manualCertificateClassCode?.message
                        }
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label>Jumlah Sertifikat</Label>
                <Input
                  type="number"
                  placeholder="Contoh: 30"
                  min={1}
                  max={1000}
                  {...form.register("quantity")}
                />
                <FormError message={form.formState.errors.quantity?.message} />
              </div>

              {/* Opsi format angkatan dipindah ke area kontekstual */}
              <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-muted/20 px-3.5 py-3">
                <Checkbox
                  id="useCustomAngkatanFormat"
                  checked={useCustomAngkatanFormat}
                  onCheckedChange={(checked) =>
                    form.setValue("useCustomAngkatanFormat", checked === true)
                  }
                />
                <div className="space-y-0.5">
                  <Label htmlFor="useCustomAngkatanFormat" className="text-sm font-medium">
                    Gunakan format angkatan khusus (tanpa 0 di depan)
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Default sistem 3 digit (mis. 50 → 050). Aktifkan hanya untuk kasus khusus seperti BFA 18 → 1801.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>
                  Catatan{" "}
                  <span className="font-normal text-muted-foreground">(opsional)</span>
                </Label>
                <Textarea
                  placeholder="Keterangan tambahan untuk batch ini..."
                  {...form.register("notes")}
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => router.push("/sertifikat/nomor")}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={isPending}>
                  {isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Generate Batch
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Kolom Kanan: Sticky Live Preview */}
      <div className="lg:sticky lg:top-6 space-y-4">
        <Card className="rounded-[24px] border border-border/60 shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">Preview Penomoran</CardTitle>
              <SerialConfigDialog
                lastSerialNumber={lastSerial}
                maxUsedSerial={maxUsedSerial}
                triggerLabel="Ubah Serial"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Serial global saat ini:{" "}
              <span className="font-mono font-semibold text-foreground">
                #{lastSerial}
              </span>{" "}
              (berikutnya #{lastSerial + 1})
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {pageMode === "bulk" ? (
              bulkSummary.validCount > 0 ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-primary/20 bg-primary/5 p-3.5 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Total Kelas Siap</span>
                      <Badge variant="outline">{bulkSummary.validCount} kelas</Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Total Sertifikat</span>
                      <span className="font-semibold text-foreground">
                        {bulkSummary.totalCerts} nomor
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Rentang Serial</span>
                      <span className="font-mono font-semibold text-foreground">
                        #{bulkSummary.firstStart} s/d #{bulkSummary.lastEnd}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {bulkPreviews.map(({ row, cls, preview }, idx) => (
                      <div
                        key={row.id}
                        className="rounded-lg border border-border/60 bg-muted/25 px-3 py-2 text-xs"
                      >
                        <p className="font-medium truncate">
                          {idx + 1}. {cls ? cls.namaKelas : "Belum pilih kelas"}
                        </p>
                        {preview ? (
                          <p className="mt-0.5 font-mono text-primary font-semibold">
                            {preview.first} s/d {preview.last} ({preview.qty})
                          </p>
                        ) : (
                          <p className="mt-0.5 text-muted-foreground">
                            Lengkapi kelas & jumlah
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-border/60 bg-muted/20 p-5 text-center text-xs text-muted-foreground">
                  Pilih kelas dan jumlah pada daftar di sebelah kiri untuk melihat urutan nomor otomatis antar-kelas.
                </div>
              )
            ) : singlePreview ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-primary/20 bg-primary/5 p-3.5">
                    <p className="text-xs text-muted-foreground">Nomor Pertama</p>
                    <p className="mt-1 font-mono text-base font-bold text-primary">
                      {singlePreview.first}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Serial #{singlePreview.start}
                    </p>
                  </div>
                  <div className="rounded-xl border border-primary/20 bg-primary/5 p-3.5">
                    <p className="text-xs text-muted-foreground">Nomor Terakhir</p>
                    <p className="mt-1 font-mono text-base font-bold text-primary">
                      {singlePreview.last}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Serial #{singlePreview.end}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Batch baru akan menggunakan{" "}
                  <span className="font-semibold text-foreground">
                    {singlePreview.qty} nomor
                  </span>{" "}
                  (serial <span className="font-mono">#{singlePreview.start}</span> s/d{" "}
                  <span className="font-mono">#{singlePreview.end}</span>).
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-border/60 bg-muted/20 p-5 text-center text-xs text-muted-foreground">
                Lengkapi kelas, angkatan/kode sertifikat, dan jumlah untuk melihat preview nomor sertifikat secara langsung.
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
