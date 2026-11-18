"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import {
  AlertCircle,
  Calendar,
  CalendarCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  kelasOtomatisCreateSchema,
  type KelasOtomatisCreateInput,
} from "@/lib/validators/jadwalOtomatis.schema";
import { createKelasOtomatis } from "@/server/actions/jadwal-otomatis/kelasOtomatis";
import type { GlobalHolidayRow } from "@/server/actions/jadwal-otomatis/holidays";
import type { Program, ClassType } from "@/server/db/schema";
import {
  expandIsoDateRange,
  getDayNameId,
  isDateOnActiveDay,
  simulateSchedule,
} from "@/lib/jadwal-otomatis/scheduleSimulator";

const defaultValues: KelasOtomatisCreateInput = {
  namaKelas: "",
  programId: "",
  classTypeId: "",
  mode: "offline",
  angkatan: undefined,
  certificateClassCode: "",
  startDate: "",
  lokasi: "",
  financeContactNameOverride: "",
  financeWhatsappNumberOverride: "",
  excludedDates: [],
};

export interface CurriculumTemplatePreviewItem {
  programId: string;
  sessionNumber: number;
  materiName: string;
}

export interface CurriculumExamPointPreviewItem {
  programId: string;
  afterSessionNumber: number;
  isMixedDay: boolean;
  examSlotCount: number;
  examSubjects: string[];
  hasExam: boolean;
}

interface FormBuatKelasOtomatisProps {
  programs: Program[];
  classTypes: ClassType[];
  globalHolidays?: GlobalHolidayRow[];
  curriculumTemplates?: CurriculumTemplatePreviewItem[];
  curriculumExamPoints?: CurriculumExamPointPreviewItem[];
  defaultFinanceContact?: {
    name: string | null;
    whatsappNumber: string | null;
  };
}

type TimelineRow =
  | {
      kind: "meeting";
      date: string;
      dayName: string;
      meetingNumber: number;
      meetingKind: "materi" | "exam" | "mixed";
      label: string;
      detail: string;
    }
  | {
      kind: "skipped";
      date: string;
      dayName: string;
      reason: string;
    };

export function FormBuatKelasOtomatis({
  programs,
  classTypes,
  globalHolidays = [],
  curriculumTemplates = [],
  curriculumExamPoints = [],
  defaultFinanceContact,
}: FormBuatKelasOtomatisProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const initialExcluded = globalHolidays.map((h) => ({ date: h.date, reason: h.name }));
  const [excludedDates, setExcludedDates] = useState<{ date: string; reason: string }[]>(initialExcluded);
  const [manualDates, setManualDates] = useState<{ date: string; reason: string }[]>([]);
  const [dismissedGlobalDates, setDismissedGlobalDates] = useState<Set<string>>(new Set());
  const [excludeStartInput, setExcludeStartInput] = useState("");
  const [excludeEndInput, setExcludeEndInput] = useState("");
  const [excludeReason, setExcludeReason] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);

  const form = useForm<KelasOtomatisCreateInput>({
    resolver: zodResolver(kelasOtomatisCreateSchema),
    defaultValues: {
      ...defaultValues,
      excludedDates: initialExcluded,
    },
  });

  const selectedProgramId = form.watch("programId");
  const selectedClassTypeId = form.watch("classTypeId");
  const watchedStartDate = form.watch("startDate");

  const selectedProgram = programs.find((p) => p.id === selectedProgramId);
  const selectedClassType = classTypes.find((t) => t.id === selectedClassTypeId);

  const globalDateSet = useMemo(
    () => new Set(globalHolidays.map((h) => h.date)),
    [globalHolidays],
  );

  const financeContactName = defaultFinanceContact?.name?.trim() || "Tim Keuangan";
  const financeWhatsappNumber = defaultFinanceContact?.whatsappNumber?.trim();
  const financeDefaultText = financeWhatsappNumber
    ? `${financeWhatsappNumber} (${financeContactName})`
    : `${financeContactName} - nomor belum diatur`;

  useEffect(() => {
    const relevantGlobals = globalHolidays
      .filter((h) => (!watchedStartDate || h.date >= watchedStartDate) && !dismissedGlobalDates.has(h.date))
      .map((h) => ({ date: h.date, reason: h.name }));

    const mergedMap = new Map<string, string>();
    for (const g of relevantGlobals) mergedMap.set(g.date, g.reason);
    for (const m of manualDates) mergedMap.set(m.date, m.reason);

    const merged = Array.from(mergedMap.entries())
      .map(([date, reason]) => ({ date, reason }))
      .sort((a, b) => a.date.localeCompare(b.date));

    setExcludedDates(merged);
    form.setValue("excludedDates", merged);
  }, [watchedStartDate, globalHolidays, dismissedGlobalDates, manualDates, form]);

  const startDateOnActiveDay = useMemo(() => {
    if (!watchedStartDate || !selectedClassType) return true;
    return isDateOnActiveDay(watchedStartDate, selectedClassType.activeDays);
  }, [watchedStartDate, selectedClassType]);

  const simulation = useMemo(() => {
    if (!selectedProgramId || !selectedClassType || !watchedStartDate) {
      return null;
    }
    const programSessions = curriculumTemplates.filter((t) => t.programId === selectedProgramId);
    const programExamPoints = curriculumExamPoints.filter((e) => e.programId === selectedProgramId);
    if (programSessions.length === 0) return null;

    try {
      return simulateSchedule({
        activeDays: selectedClassType.activeDays,
        slot1Start: selectedClassType.slot1Start,
        slot1End: selectedClassType.slot1End,
        slot2Start: selectedClassType.slot2Start,
        slot2End: selectedClassType.slot2End,
        startDate: watchedStartDate,
        excludedDates,
        curriculumSessions: programSessions,
        examPoints: programExamPoints,
      });
    } catch {
      return null;
    }
  }, [
    selectedProgramId,
    selectedClassType,
    watchedStartDate,
    excludedDates,
    curriculumTemplates,
    curriculumExamPoints,
  ]);

  const timelineRows = useMemo<TimelineRow[]>(() => {
    if (!simulation) return [];
    const rows: TimelineRow[] = [
      ...simulation.meetings.map((m) => ({
        kind: "meeting" as const,
        date: m.date,
        dayName: m.dayName,
        meetingNumber: m.meetingNumber,
        meetingKind: m.kind,
        label: m.label,
        detail: m.detail,
      })),
      ...simulation.skippedActiveDates.map((s) => ({
        kind: "skipped" as const,
        date: s.date,
        dayName: s.dayName,
        reason: s.reason,
      })),
    ];
    return rows.sort((a, b) => a.date.localeCompare(b.date));
  }, [simulation]);

  function addExcludedDate() {
    if (!excludeStartInput) return;
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(excludeStartInput)) {
      toast.error("Format tanggal mulai eksklusi tidak valid.");
      return;
    }

    const datesToAdd = excludeEndInput
      ? expandIsoDateRange(excludeStartInput, excludeEndInput)
      : [excludeStartInput];

    if (datesToAdd.length === 0) {
      toast.error("Tanggal selesai eksklusi harus sama atau setelah tanggal mulai.");
      return;
    }

    const reasonText = excludeReason.trim();
    const existingSet = new Set(excludedDates.map((d) => d.date));
    const newEntries: { date: string; reason: string }[] = [];

    for (const dateStr of datesToAdd) {
      if (!existingSet.has(dateStr)) {
        newEntries.push({ date: dateStr, reason: reasonText });
      }
    }

    if (newEntries.length === 0) {
      toast.info("Tanggal yang dipilih sudah ada di daftar eksklusi.");
      return;
    }

    setManualDates((prev) => [...prev, ...newEntries]);
    setDismissedGlobalDates((prev) => {
      const next = new Set(prev);
      for (const entry of newEntries) next.delete(entry.date);
      return next;
    });

    setExcludeStartInput("");
    setExcludeEndInput("");
    setExcludeReason("");
    if (newEntries.length > 1) {
      toast.success(`${newEntries.length} tanggal eksklusi ditambahkan.`);
    }
  }

  function removeExcludedDate(date: string) {
    setManualDates((prev) => prev.filter((d) => d.date !== date));
    if (globalDateSet.has(date)) {
      setDismissedGlobalDates((prev) => new Set(prev).add(date));
    }
  }

  function resetToGlobalHolidays() {
    setDismissedGlobalDates(new Set());
    toast.success("Daftar tanggal libur global dimuat ulang.");
  }

  function onSubmit(values: KelasOtomatisCreateInput) {
    startTransition(async () => {
      const res = await createKelasOtomatis(values);
      if (!res.ok) {
        toast.error("Gagal membuat kelas.");
        return;
      }
      toast.success("Kelas berhasil dibuat dengan jadwal otomatis.");
      router.push("/jadwal-otomatis");
    });
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
      {/* Kolom Kiri: Form */}
      <div className="lg:col-span-7">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            {/* Section 1: Identitas Kelas */}
            <Card className="rounded-[24px]">
              <CardHeader className="border-b border-border/60">
                <CardTitle>Identitas Kelas</CardTitle>
                <CardDescription>
                  Informasi dasar kelas, program kurikulum, dan tipe hari aktif.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-6 space-y-5">
                <FormField
                  control={form.control}
                  name="namaKelas"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nama Kelas</FormLabel>
                      <FormControl>
                        <Input placeholder="mis. BFA 24 Reguler Siang Virtual" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="programId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Program</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Pilih program" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {programs.map((p) => (
                              <SelectItem key={p.id} value={p.id}>
                                {p.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {selectedProgram && (
                          <FormDescription>
                            {selectedProgram.totalSessions} sesi · {selectedProgram.totalMeetings} pertemuan
                          </FormDescription>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="classTypeId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Tipe Kelas</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Pilih tipe" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {classTypes.map((t) => (
                              <SelectItem key={t.id} value={t.id}>
                                {t.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {selectedClassType && (
                          <FormDescription>
                            Slot {selectedClassType.slot1Start}–{selectedClassType.slot1End} &{" "}
                            {selectedClassType.slot2Start}–{selectedClassType.slot2End}
                          </FormDescription>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <FormField
                    control={form.control}
                    name="mode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Metode</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="offline">Offline (Tatap Muka)</SelectItem>
                            <SelectItem value="online">Online (Virtual)</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="angkatan"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Angkatan Sertifikat</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min={1}
                            max={999}
                            placeholder="mis. 223"
                            value={field.value ?? ""}
                            onChange={(event) =>
                              field.onChange(
                                event.target.value ? Number(event.target.value) : undefined,
                              )
                            }
                            onBlur={field.onBlur}
                            name={field.name}
                            ref={field.ref}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="certificateClassCode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Kode Kelas Sertifikat</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value || ""}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Pilih kode" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="01">01 - Kelas pagi</SelectItem>
                            <SelectItem value="02">02 - Kelas siang</SelectItem>
                            <SelectItem value="03">03 - Kelas sore / ekstra</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="lokasi"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Lokasi <span className="text-muted-foreground font-normal">(opsional)</span>
                      </FormLabel>
                      <FormControl>
                        <Input
                          placeholder="mis. Ruang 301, Gedung A atau Zoom Meeting"
                          {...field}
                          value={field.value ?? ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {/* Section 2: Jadwal & Eksklusi */}
            <Card className="rounded-[24px]">
              <CardHeader className="border-b border-border/60">
                <CardTitle>Jadwal & Tanggal Eksklusi</CardTitle>
                <CardDescription>
                  Tentukan tanggal mulai dan tanggal libur/eksklusi. Perubahan langsung terlihat pada simulasi jadwal di samping.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-6 space-y-5">
                <FormField
                  control={form.control}
                  name="startDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Tanggal Mulai</FormLabel>
                      <FormControl>
                        <Input type="date" className="sm:w-56" {...field} />
                      </FormControl>
                      <FormDescription>
                        Tanggal awal pencarian hari aktif pertama kelas.
                      </FormDescription>
                      {watchedStartDate && selectedClassType && !startDateOnActiveDay && (
                        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                          <Info className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>
                            Tanggal mulai ({watchedStartDate}, {getDayNameId(watchedStartDate)}) bukan hari aktif untuk{" "}
                            <strong>{selectedClassType.name}</strong>. Pertemuan 1 otomatis dimulai pada{" "}
                            <strong>
                              {simulation?.effectiveStartDate} ({simulation?.effectiveStartDate ? getDayNameId(simulation.effectiveStartDate) : ""})
                            </strong>
                            .
                          </span>
                        </div>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <FormLabel>
                        Tanggal Eksklusi{" "}
                        <span className="text-muted-foreground font-normal">(opsional)</span>
                      </FormLabel>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Otomatis terisi dari Libur Global. Anda dapat menambah tanggal tunggal maupun rentang tanggal.
                      </p>
                    </div>
                    {dismissedGlobalDates.size > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={resetToGlobalHolidays}
                        className="h-7 text-xs shrink-0"
                      >
                        <RotateCcw className="mr-1 h-3 w-3" />
                        Muat Ulang Global
                      </Button>
                    )}
                  </div>

                  <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-2.5">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                          Tanggal Mulai Libur
                        </label>
                        <Input
                          type="date"
                          value={excludeStartInput}
                          onChange={(e) => setExcludeStartInput(e.target.value)}
                          className="bg-background"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                          Sampai Tanggal <span className="font-normal">(opsional, untuk rentang)</span>
                        </label>
                        <Input
                          type="date"
                          value={excludeEndInput}
                          min={excludeStartInput || undefined}
                          onChange={(e) => setExcludeEndInput(e.target.value)}
                          className="bg-background"
                        />
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Input
                        type="text"
                        value={excludeReason}
                        onChange={(e) => setExcludeReason(e.target.value)}
                        placeholder="Keterangan (opsional, mis. Libur Idul Fitri)"
                        className="bg-background"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addExcludedDate();
                          }
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={addExcludedDate}
                        disabled={!excludeStartInput}
                      >
                        Tambah
                      </Button>
                    </div>
                  </div>

                  {excludedDates.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {excludedDates.map(({ date, reason }) => {
                        const dayName = getDayNameId(date);
                        const isBeforeStart = Boolean(watchedStartDate && date < watchedStartDate);
                        const isAfterEnd = Boolean(
                          simulation?.estimatedEndDate && date > simulation.estimatedEndDate,
                        );
                        const notActiveDay = Boolean(
                          selectedClassType && !isDateOnActiveDay(date, selectedClassType.activeDays),
                        );
                        const inactiveForSchedule = isBeforeStart || isAfterEnd || notActiveDay;
                        const isGlobal = globalDateSet.has(date);

                        return (
                          <Badge
                            key={date}
                            variant={inactiveForSchedule ? "outline" : "secondary"}
                            className={`gap-1.5 py-1 ${inactiveForSchedule ? "opacity-60" : ""}`}
                            title={
                              isBeforeStart
                                ? "Sebelum tanggal mulai kelas"
                                : isAfterEnd
                                  ? "Setelah tanggal selesai kelas"
                                  : notActiveDay
                                    ? "Bukan hari aktif tipe kelas ini"
                                    : isGlobal
                                      ? "Dari Libur Global (aktif memotong jadwal)"
                                      : "Eksklusi khusus kelas (aktif memotong jadwal)"
                            }
                          >
                            <Calendar className="h-3 w-3 shrink-0" />
                            <span className="font-mono text-[11px]">{date}</span>
                            {dayName && (
                              <span className="text-[11px] text-muted-foreground">({dayName})</span>
                            )}
                            {reason && <span className="text-muted-foreground">· {reason}</span>}
                            <button
                              type="button"
                              onClick={() => removeExcludedDate(date)}
                              className="ml-0.5 hover:text-destructive"
                              aria-label={`Hapus eksklusi ${date}`}
                            >
                              &times;
                            </button>
                          </Badge>
                        );
                      })}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Section 3: Pengaturan Lanjutan (Collapsible) */}
            <Card className="rounded-[24px]">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="flex w-full items-center justify-between px-6 py-4 text-left"
              >
                <div>
                  <p className="text-sm font-semibold">Pengaturan Lanjutan (Kontak Keuangan)</p>
                  <p className="text-xs text-muted-foreground">
                    Opsional — gunakan jika kontak WhatsApp keuangan kelas ini berbeda dari default global ({financeDefaultText}).
                  </p>
                </div>
                {showAdvanced ? (
                  <ChevronUp className="h-4 w-4 text-muted-foreground shrink-0" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                )}
              </button>
              {showAdvanced && (
                <CardContent className="pt-2 pb-6 border-t border-border/60">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 pt-3">
                    <FormField
                      control={form.control}
                      name="financeContactNameOverride"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Override Nama Kontak Keuangan</FormLabel>
                          <FormControl>
                            <Input
                              placeholder="Mis. Tim Keuangan Kelas Ini"
                              {...field}
                              value={field.value ?? ""}
                            />
                          </FormControl>
                          <FormDescription>Default: {financeContactName}.</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="financeWhatsappNumberOverride"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Override Nomor WA Keuangan</FormLabel>
                          <FormControl>
                            <Input
                              placeholder="Mis. 6281234567890"
                              {...field}
                              value={field.value ?? ""}
                            />
                          </FormControl>
                          <FormDescription>Default: {financeDefaultText}.</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </CardContent>
              )}
            </Card>

            <div className="flex gap-3">
              <Button type="submit" disabled={isPending}>
                {isPending ? "Membuat & Generate Jadwal..." : "Buat & Generate Jadwal"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push("/jadwal-otomatis")}
                disabled={isPending}
              >
                Batal
              </Button>
            </div>
          </form>
        </Form>
      </div>

      {/* Kolom Kanan: Sticky Live Preview Jadwal */}
      <div className="lg:col-span-5 lg:sticky lg:top-6">
        <Card className="rounded-[24px]">
          <CardHeader className="border-b border-border/60">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4 text-primary" />
                  Simulasi Jadwal Otomatis
                </CardTitle>
                <CardDescription className="mt-1">
                  Pratinjau tanggal selesai dan urutan pertemuan secara langsung.
                </CardDescription>
              </div>
              {simulation && (
                <Badge variant="secondary" className="shrink-0">
                  {simulation.totalMeetings} Pertemuan
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="pt-5">
            {!simulation ? (
              <EmptyState
                icon={CalendarCheck}
                title="Menunggu pilihan jadwal"
                description="Pilih Program, Tipe Kelas, dan Tanggal Mulai untuk melihat estimasi tanggal selesai serta daftar pertemuannya."
                className="min-h-64"
              />
            ) : (
              <div className="space-y-4">
                {/* Ringkasan Tanggal */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
                    <p className="text-[11px] font-medium text-muted-foreground">Mulai Efektif</p>
                    <p className="text-sm font-semibold mt-0.5 font-mono">
                      {simulation.effectiveStartDate}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {simulation.effectiveStartDate ? getDayNameId(simulation.effectiveStartDate) : "-"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-primary/30 bg-primary/5 p-3">
                    <p className="text-[11px] font-medium text-primary">Estimasi Selesai</p>
                    <p className="text-sm font-semibold mt-0.5 font-mono text-primary">
                      {simulation.estimatedEndDate}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {simulation.estimatedEndDate ? getDayNameId(simulation.estimatedEndDate) : "-"}
                    </p>
                  </div>
                </div>

                {/* Statistik Ringkas */}
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1">
                    <Clock className="h-3 w-3" />
                    {simulation.materiMeetings} hari materi · {simulation.examMeetings} hari ujian ({simulation.totalSessions} baris sesi)
                  </span>
                  {simulation.skippedActiveDates.length > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 px-2 py-1">
                      <AlertCircle className="h-3 w-3" />
                      {simulation.skippedActiveDates.length} hari libur memotong jadwal
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1">
                      0 hari libur memotong jadwal
                    </span>
                  )}
                </div>

                {/* Timeline Pertemuan & Libur */}
                <div className="max-h-[460px] overflow-y-auto pr-1 space-y-1.5 border-t border-border/60 pt-3">
                  {timelineRows.map((row, idx) => {
                    if (row.kind === "skipped") {
                      return (
                        <div
                          key={`skip-${row.date}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400 shrink-0">
                              {row.date}
                            </span>
                            <span className="text-muted-foreground shrink-0">{row.dayName}</span>
                            <span className="truncate font-medium text-amber-700 dark:text-amber-400">
                              Dilewati · {row.reason}
                            </span>
                          </div>
                          <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-700 dark:text-amber-400 shrink-0">
                            Libur
                          </Badge>
                        </div>
                      );
                    }

                    const isExam = row.meetingKind === "exam" || row.meetingKind === "mixed";
                    return (
                      <div
                        key={`meet-${row.date}-${row.meetingNumber}`}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                          isExam
                            ? "border-primary/25 bg-primary/5"
                            : "border-border/50 bg-muted/15"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 text-[11px] font-medium text-muted-foreground shrink-0">
                            #{row.meetingNumber}
                          </span>
                          <span className="font-mono text-[11px] shrink-0">{row.date}</span>
                          <span className="text-muted-foreground shrink-0">{row.dayName}</span>
                          <span className="truncate text-muted-foreground">{row.detail}</span>
                        </div>
                        <Badge
                          variant={isExam ? "default" : "secondary"}
                          className="text-[10px] shrink-0"
                        >
                          {row.label}
                        </Badge>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
