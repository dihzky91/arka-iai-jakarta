"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import {
  Sparkles,
  Calendar,
  Clock,
  Users,
  Layers,
  ArrowRight,
  ArrowLeft,
  Check,
  RotateCcw,
  AlertTriangle,
  Trash2,
  Plus,
  BookOpen,
  Info,
  CalendarDays,
  CheckCircle2,
} from "lucide-react";
import { format, parseISO, addDays, getDay } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  deleteJadwalAdminJagaByKelas,
  importJadwalAdminJaga,
} from "@/server/actions/jadwal-ujian/jadwalAdminJaga";
import type {
  JadwalAdminJagaRow,
  BebanJadwalAdminJagaRow,
} from "@/server/actions/jadwal-ujian/jadwalAdminJaga";

// Presets kurikulum materi standar sesuai kurikulum resmi IAI Jakarta
const BREVET_AB_31_MATERI = [
  "KUP A",
  "KUP A",
  "PPh OP",
  "PPh OP",
  "PPh OP",
  "PPh OP",
  "PPh PotPut",
  "PPh PotPut",
  "PPh PotPut",
  "PPh PotPut",
  "PBB & BM",
  "PBB & BM",
  "PPN A",
  "PPN A",
  "PPN A",
  "PPN A",
  "KUP B",
  "KUP B",
  "PPh Badan",
  "PPh Badan",
  "PPh Badan",
  "PPh Badan",
  "Pemeriksaan Pajak",
  "PPN B",
  "PPN B",
  "Akuntansi Perpajakan",
  "Akuntansi Perpajakan",
  "Akuntansi Perpajakan",
  "Akuntansi Perpajakan",
  "Simulasi e-SPT sesuai coretax & manajemen perpajakan",
  "Simulasi e-SPT sesuai coretax & manajemen perpajakan",
];

// Sesi ke berapa saja yang setelahnya ada Hari Ujian (sesuai kurikulum resmi Brevet AB IAI)
const BREVET_AB_EXAM_AFTER_SESSIONS = [6, 16, 22, 29];

const PRESET_MATERI: Record<string, { label: string; program: string; list: string[] }> = {
  "brevet-ab-31": {
    label: "Brevet AB (Standar IAI - 31 Pertemuan)",
    program: "Brevet AB",
    list: BREVET_AB_31_MATERI,
  },
  "brevet-c-14": {
    label: "Brevet C (14 Pertemuan)",
    program: "Brevet C",
    list: [
      "Perpajakan Internasional (Pertemuan 1)",
      "Perpajakan Internasional (Pertemuan 2)",
      "Perpajakan Internasional (Pertemuan 3)",
      "PPh Pemotongan & Pemungutan C (Pertemuan 1)",
      "PPh Pemotongan & Pemungutan C (Pertemuan 2)",
      "PPh Badan C (Pertemuan 1)",
      "PPh Badan C (Pertemuan 2)",
      "Transfer Pricing (Pertemuan 1)",
      "Transfer Pricing (Pertemuan 2)",
      "Akuntansi Pajak C (Pertemuan 1)",
      "Akuntansi Pajak C (Pertemuan 2)",
      "Tax Planning (Pertemuan 1)",
      "Tax Planning (Pertemuan 2)",
      "Tax Planning & Studi Kasus Terintegrasi",
    ],
  },
  "bfa-10": {
    label: "BFA (10 Pertemuan)",
    program: "BFA",
    list: [
      "Dasar-Dasar Akuntansi Keuangan (Sesi 1)",
      "Dasar-Dasar Akuntansi Keuangan (Sesi 2)",
      "Penyusunan Laporan Keuangan (Sesi 1)",
      "Penyusunan Laporan Keuangan (Sesi 2)",
      "Analisis Laporan Keuangan (Sesi 1)",
      "Analisis Laporan Keuangan (Sesi 2)",
      "Audit & Pengendalian Internal (Sesi 1)",
      "Audit & Pengendalian Internal (Sesi 2)",
      "Etika Profesi & Standar Akuntansi",
      "Simulasi & Studi Kasus Terintegrasi",
    ],
  },
  custom: {
    label: "Kustom / Input Manual",
    program: "Lainnya",
    list: [],
  },
};

const HARI_OPTIONS = [
  { dayIndex: 1, label: "Senin", short: "Sen" },
  { dayIndex: 2, label: "Selasa", short: "Sel" },
  { dayIndex: 3, label: "Rabu", short: "Rab" },
  { dayIndex: 4, label: "Kamis", short: "Kam" },
  { dayIndex: 5, label: "Jumat", short: "Jum" },
  { dayIndex: 6, label: "Sabtu", short: "Sab" },
  { dayIndex: 0, label: "Minggu", short: "Min" },
];

function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export type GeneratedSession = {
  id: string; // temp id
  sessionNumber: number;
  tanggal: string; // YYYY-MM-DD
  jamMulai: string;
  jamSelesai: string;
  materi: string;
  pengawasId: string;
  namaPengawas: string;
  isConflict: boolean;
  conflictReason?: string;
};

interface AutoGenerateJadwalAdminModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kelasOptions: Array<{ id: string; namaKelas: string; program: string }>;
  pengawasOptions: Array<{ id: string; nama: string }>;
  existingRows: JadwalAdminJagaRow[];
  currentBeban: BebanJadwalAdminJagaRow[];
  preselectedKelasId?: string;
  onSuccess?: () => void;
}

export function AutoGenerateJadwalAdminModal({
  open,
  onOpenChange,
  kelasOptions,
  pengawasOptions,
  existingRows,
  currentBeban,
  preselectedKelasId,
  onSuccess,
}: AutoGenerateJadwalAdminModalProps) {
  const [isPending, startTransition] = useTransition();
  const [step, setStep] = useState<"config" | "preview">("config");

  // Set of kelas IDs that already have admin jaga schedules
  const classesWithSchedule = useMemo(() => {
    const set = new Set<string>();
    existingRows.forEach((r) => {
      if (r.kelasId) set.add(r.kelasId);
    });
    return set;
  }, [existingRows]);

  const [onlyUnscheduled, setOnlyUnscheduled] = useState<boolean>(true);

  // Form State
  const [selectedKelasId, setSelectedKelasId] = useState<string>(() => {
    if (preselectedKelasId) return preselectedKelasId;
    const firstUnscheduled = kelasOptions.find(
      (k) => !existingRows.some((r) => r.kelasId === k.id),
    );
    return firstUnscheduled?.id ?? (kelasOptions[0]?.id ?? "");
  });

  const displayedKelasOptions = useMemo(() => {
    if (!onlyUnscheduled) return kelasOptions;
    return kelasOptions.filter((k) => {
      if (k.id === selectedKelasId) return true;
      return !classesWithSchedule.has(k.id);
    });
  }, [kelasOptions, onlyUnscheduled, selectedKelasId, classesWithSchedule]);

  useEffect(() => {
    if (!open) return;
    setOnlyUnscheduled(true);
    if (preselectedKelasId) {
      setSelectedKelasId(preselectedKelasId);
    } else {
      const firstUnscheduled = kelasOptions.find(
        (k) => !existingRows.some((r) => r.kelasId === k.id),
      );
      if (firstUnscheduled) {
        setSelectedKelasId(firstUnscheduled.id);
      }
    }
    setStep("config");
  }, [open, preselectedKelasId, kelasOptions, existingRows]);

  const [replaceExisting, setReplaceExisting] = useState<boolean>(true);
  const [selectedPreset, setSelectedPreset] = useState<string>("brevet-ab-31");
  const [materiList, setMateriList] = useState<string[]>(() => PRESET_MATERI["brevet-ab-31"]?.list ?? []);
  const [customMateriText, setCustomMateriText] = useState<string>("");
  const [showMateriEditor, setShowMateriEditor] = useState<boolean>(false);

  // Jadwal & Waktu
  const [tanggalMulai, setTanggalMulai] = useState<string>(() => {
    return format(new Date(), "yyyy-MM-dd");
  });
  const [activeDays, setActiveDays] = useState<number[]>([1, 3, 5]); // Mon, Wed, Fri
  const [jamMulai, setJamMulai] = useState<string>("17:15");
  const [jamSelesai, setJamSelesai] = useState<string>("22:00");
  const [includeExamIntervals, setIncludeExamIntervals] = useState<boolean>(true);
  const [customExcludedDates, setCustomExcludedDates] = useState<string>("");
  const [showHolidayInput, setShowHolidayInput] = useState<boolean>(false);
  const [skippedExamDates, setSkippedExamDates] = useState<Array<{ date: string; reason: string }>>([]);

  // Admin Pool & Strategy
  const [selectedAdminIds, setSelectedAdminIds] = useState<string[]>(() => {
    return pengawasOptions.map((p) => p.id);
  });
  const [strategy, setStrategy] = useState<"fair_balance" | "round_robin">("fair_balance");
  const [avoidConsecutive, setAvoidConsecutive] = useState<boolean>(true);

  // Generated Sessions for Preview & Override
  const [previewSessions, setPreviewSessions] = useState<GeneratedSession[]>([]);

  // Update preset when changed
  function handlePresetChange(presetKey: string) {
    setSelectedPreset(presetKey);
    if (presetKey === "custom") {
      setMateriList(
        customMateriText
          .split("\n")
          .map((m) => m.trim())
          .filter(Boolean),
      );
    } else {
      const preset = PRESET_MATERI[presetKey];
      if (preset) {
        setMateriList([...preset.list]);
        setCustomMateriText(preset.list.join("\n"));
      }
    }
  }

  // Update active days shortcut
  function applyDayPreset(preset: "mon-wed-fri" | "tue-thu" | "weekend" | "sat-only") {
    if (preset === "mon-wed-fri") setActiveDays([1, 3, 5]);
    else if (preset === "tue-thu") setActiveDays([2, 4]);
    else if (preset === "weekend") setActiveDays([6, 0]);
    else if (preset === "sat-only") setActiveDays([6]);
  }

  function toggleDay(dayIdx: number) {
    setActiveDays((prev) => {
      if (prev.includes(dayIdx)) {
        if (prev.length === 1) return prev; // Keep at least 1 day
        return prev.filter((d) => d !== dayIdx);
      }
      return [...prev, dayIdx].sort((a, b) => a - b);
    });
  }

  // Admin Selection Helpers
  function toggleAdmin(id: string) {
    setSelectedAdminIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) {
          toast.warning("Minimal harus ada 1 admin terpilih.");
          return prev;
        }
        return prev.filter((adminId) => adminId !== id);
      }
      return [...prev, id];
    });
  }

  function selectAllAdmins() {
    setSelectedAdminIds(pengawasOptions.map((p) => p.id));
  }

  // Map pengawas ID to Name
  const pengawasMap = useMemo(() => {
    return new Map(pengawasOptions.map((p) => [p.id, p.nama]));
  }, [pengawasOptions]);

  // Current workload lookup
  const initialWorkloadMap = useMemo(() => {
    const map = new Map<string, number>();
    pengawasOptions.forEach((p) => map.set(p.id, 0));
    currentBeban.forEach((b) => map.set(b.pengawasId, b.jumlah));
    return map;
  }, [pengawasOptions, currentBeban]);

  // Existing schedule lookup for conflict detection
  const existingSchedules = useMemo(() => {
    // Exclude current class if replace is toggled
    const filtered = replaceExisting
      ? existingRows.filter((r) => r.kelasId !== selectedKelasId)
      : existingRows;

    return filtered.map((r) => ({
      pengawasId: r.pengawasId,
      namaPengawas: r.namaPengawas,
      tanggal: r.tanggal,
      jamMulai: r.jamMulai || "17:15",
      jamSelesai: r.jamSelesai || "21:30",
      namaKelas: r.namaKelas,
    }));
  }, [existingRows, selectedKelasId, replaceExisting]);

  // Selected Class details
  const selectedKelasInfo = useMemo(() => {
    return kelasOptions.find((k) => k.id === selectedKelasId);
  }, [kelasOptions, selectedKelasId]);

  const existingClassCount = useMemo(() => {
    return existingRows.filter((r) => r.kelasId === selectedKelasId).length;
  }, [existingRows, selectedKelasId]);

  // ── GENERATE SIMULATION ──────────────────────────────────────────────────
  function handleGeneratePreview() {
    if (!selectedKelasId) {
      toast.error("Pilih kelas terlebih dahulu.");
      return;
    }
    if (activeDays.length === 0) {
      toast.error("Pilih minimal 1 hari aktif pertemuan.");
      return;
    }
    if (selectedAdminIds.length === 0) {
      toast.error("Pilih minimal 1 admin jaga.");
      return;
    }

    const currentMateris =
      selectedPreset === "custom"
        ? customMateriText
            .split("\n")
            .map((m) => m.trim())
            .filter(Boolean)
        : materiList;

    if (currentMateris.length === 0) {
      toast.error("Daftar materi kosong. Silakan isi materi.");
      return;
    }

    // Step 1: Generate Dates with Exam Interval & Holiday Exclusions
    const excludedDateSet = new Set(
      customExcludedDates
        .split("\n")
        .map((d) => d.trim())
        .filter(Boolean),
    );

    const generatedDates: string[] = [];
    const recordedExamDates: Array<{ date: string; reason: string }> = [];
    let currentDate = parseISO(tanggalMulai);
    let guard = 0;

    let sessionIdx = 0;
    while (sessionIdx < currentMateris.length && guard < 400) {
      guard++;
      const dateStr = format(currentDate, "yyyy-MM-dd");
      const dayOfWeek = getDay(currentDate);

      if (activeDays.includes(dayOfWeek)) {
        if (excludedDateSet.has(dateStr)) {
          currentDate = addDays(currentDate, 1);
          continue;
        }

        generatedDates.push(dateStr);
        sessionIdx++;

        // If this session has an exam day following it (for Brevet AB)
        if (
          includeExamIntervals &&
          selectedPreset === "brevet-ab-31" &&
          BREVET_AB_EXAM_AFTER_SESSIONS.includes(sessionIdx)
        ) {
          let examFound = false;
          let examDate = addDays(currentDate, 1);
          let examGuard = 0;
          while (!examFound && examGuard < 30) {
            examGuard++;
            const examDayOfWeek = getDay(examDate);
            const examDateStr = format(examDate, "yyyy-MM-dd");
            if (activeDays.includes(examDayOfWeek) && !excludedDateSet.has(examDateStr)) {
              let reason = "Hari Ujian";
              if (sessionIdx === 6) reason = "Ujian KUP A & PPh OP";
              else if (sessionIdx === 16) reason = "Ujian PBB & PPN A";
              else if (sessionIdx === 22) reason = "Ujian KUP B & PPh Badan";
              else if (sessionIdx === 29) reason = "Ujian PPN B & Akuntansi Perpajakan";

              recordedExamDates.push({ date: examDateStr, reason });
              currentDate = examDate;
              examFound = true;
            } else {
              examDate = addDays(examDate, 1);
            }
          }
        }
      }

      currentDate = addDays(currentDate, 1);
    }

    setSkippedExamDates(recordedExamDates);

    // Step 2: Auto-Assign Admins with Load Balancing & Anti-Conflict
    const runningWorkload = new Map<string, number>(initialWorkloadMap);
    const assignedByDateMap = new Map<string, Set<string>>(); // date -> Set<adminId>

    let lastAssignedAdminId: string | null = null;
    let roundRobinIndex = 0;

    const result: GeneratedSession[] = [];

    for (let i = 0; i < currentMateris.length; i++) {
      const tgl = generatedDates[i] || tanggalMulai;
      const materiName = currentMateris[i] || `Sesi ${i + 1}`;

      // Check conflict for each candidate admin
      const candidateAdmins = selectedAdminIds.map((adminId) => {
        // Conflict check with existing DB schedules
        const hasExternalConflict = existingSchedules.some(
          (ex) =>
            ex.pengawasId === adminId &&
            ex.tanggal === tgl &&
            timesOverlap(jamMulai, jamSelesai, ex.jamMulai, ex.jamSelesai),
        );

        // Conflict check with batch-assigned schedules on same date
        const hasBatchConflict = assignedByDateMap.get(tgl)?.has(adminId) ?? false;
        const isConflict = hasExternalConflict || hasBatchConflict;

        return {
          adminId,
          nama: pengawasMap.get(adminId) || "Admin",
          workload: runningWorkload.get(adminId) ?? 0,
          isConflict,
        };
      });

      // Filter non-conflicting candidates
      const availableCandidates = candidateAdmins.filter((c) => !c.isConflict);
      const candidatesToPick = availableCandidates.length > 0 ? availableCandidates : candidateAdmins;

      let pickedAdminId = candidatesToPick[0]?.adminId || selectedAdminIds[0]!;

      if (strategy === "fair_balance") {
        // Sort by lowest workload first
        candidatesToPick.sort((a, b) => {
          if (a.workload !== b.workload) return a.workload - b.workload;
          // If equal, avoid same admin consecutively
          if (avoidConsecutive && lastAssignedAdminId) {
            if (a.adminId === lastAssignedAdminId && b.adminId !== lastAssignedAdminId) return 1;
            if (b.adminId === lastAssignedAdminId && a.adminId !== lastAssignedAdminId) return -1;
          }
          return a.nama.localeCompare(b.nama);
        });
        pickedAdminId = candidatesToPick[0]?.adminId || selectedAdminIds[0]!;
      } else {
        // Round Robin
        const candidateInPool = candidatesToPick.find(
          (c) => c.adminId === selectedAdminIds[roundRobinIndex % selectedAdminIds.length],
        );
        if (candidateInPool) {
          pickedAdminId = candidateInPool.adminId;
        } else {
          pickedAdminId = candidatesToPick[0]?.adminId || selectedAdminIds[0]!;
        }
        roundRobinIndex++;
      }

      // Update state
      runningWorkload.set(pickedAdminId, (runningWorkload.get(pickedAdminId) ?? 0) + 1);
      lastAssignedAdminId = pickedAdminId;

      if (!assignedByDateMap.has(tgl)) {
        assignedByDateMap.set(tgl, new Set());
      }
      assignedByDateMap.get(tgl)!.add(pickedAdminId);

      const conflictInfo = candidateAdmins.find((c) => c.adminId === pickedAdminId);

      result.push({
        id: `gen-${i}-${Date.now()}`,
        sessionNumber: i + 1,
        tanggal: tgl,
        jamMulai,
        jamSelesai,
        materi: materiName,
        pengawasId: pickedAdminId,
        namaPengawas: pengawasMap.get(pickedAdminId) || "Admin",
        isConflict: conflictInfo?.isConflict ?? false,
        conflictReason: conflictInfo?.isConflict ? "Bentrok jadwal lain di jam sama" : undefined,
      });
    }

    setPreviewSessions(result);
    setStep("preview");
    toast.success(`${result.length} sesi berhasil disimulasikan! Silakan review & override jika diperlukan.`);
  }

  // ── OVERRIDE HANDLER IN PREVIEW ──────────────────────────────────────────
  function handleOverrideAdmin(sessionIndex: number, newAdminId: string) {
    setPreviewSessions((prev) => {
      const updated = [...prev];
      const target = updated[sessionIndex];
      if (!target) return prev;

      // Check conflict for new admin
      const hasConflict = existingSchedules.some(
        (ex) =>
          ex.pengawasId === newAdminId &&
          ex.tanggal === target.tanggal &&
          timesOverlap(target.jamMulai, target.jamSelesai, ex.jamMulai, ex.jamSelesai),
      );

      updated[sessionIndex] = {
        ...target,
        pengawasId: newAdminId,
        namaPengawas: pengawasMap.get(newAdminId) || "Admin",
        isConflict: hasConflict,
        conflictReason: hasConflict ? "Bentrok dengan jadwal lain di jam ini" : undefined,
      };
      return updated;
    });
  }

  function handleOverrideMateri(sessionIndex: number, newMateri: string) {
    setPreviewSessions((prev) => {
      const updated = [...prev];
      if (updated[sessionIndex]) {
        updated[sessionIndex] = { ...updated[sessionIndex]!, materi: newMateri };
      }
      return updated;
    });
  }

  function handleDeleteSession(sessionIndex: number) {
    setPreviewSessions((prev) => prev.filter((_, idx) => idx !== sessionIndex));
  }

  // ── SIMULATED WORKLOAD SUMMARY ───────────────────────────────────────────
  const simulatedWorkloadSummary = useMemo(() => {
    const summary = new Map<string, { current: number; added: number; total: number }>();
    pengawasOptions.forEach((p) => {
      const cur = initialWorkloadMap.get(p.id) || 0;
      summary.set(p.id, { current: cur, added: 0, total: cur });
    });

    previewSessions.forEach((s) => {
      const data = summary.get(s.pengawasId);
      if (data) {
        data.added += 1;
        data.total = data.current + data.added;
      }
    });

    return Array.from(summary.entries())
      .filter(([, v]) => v.added > 0 || selectedAdminIds.includes(Array.from(summary.keys())[0] || ""))
      .map(([id, stats]) => ({
        id,
        nama: pengawasMap.get(id) || "Admin",
        ...stats,
      }))
      .sort((a, b) => b.added - a.added || a.nama.localeCompare(b.nama));
  }, [previewSessions, initialWorkloadMap, pengawasOptions, pengawasMap, selectedAdminIds]);

  // ── SAVE & APPLY ─────────────────────────────────────────────────────────
  function handleSaveAndApply() {
    if (previewSessions.length === 0) {
      toast.error("Tidak ada sesi untuk disimpan.");
      return;
    }

    startTransition(async () => {
      try {
        // Step 1: If replace existing is toggled, delete old schedules of this class first
        if (replaceExisting && existingClassCount > 0) {
          await deleteJadwalAdminJagaByKelas(selectedKelasId);
        }

        // Step 2: Format rows for import
        const rowsToInsert = previewSessions.map((s) => ({
          kelasId: selectedKelasId,
          tanggal: s.tanggal,
          jamMulai: s.jamMulai,
          jamSelesai: s.jamSelesai,
          materi: s.materi.trim(),
          pengawasId: s.pengawasId,
          catatan: "Otomatis generated",
        }));

        const res = await importJadwalAdminJaga(rowsToInsert);
        if (!res.ok) {
          toast.error(res.error || "Gagal menyimpan jadwal admin jaga.");
          return;
        }

        toast.success(
          `Berhasil membuat ${previewSessions.length} jadwal admin jaga untuk ${selectedKelasInfo?.namaKelas}!`,
        );
        onOpenChange(false);
        setStep("config");
        onSuccess?.();
      } catch (err) {
        console.error("Error saving generated admin jaga:", err);
        toast.error("Terjadi kesalahan saat menyimpan jadwal.");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl h-[88vh] max-h-[88vh] !flex flex-col p-0 overflow-hidden gap-0">
        {/* Header */}
        <DialogHeader className="shrink-0 px-6 pt-5 pb-4 border-b border-border bg-slate-50/50 dark:bg-slate-900/30">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-lg">
                  {step === "config" ? "Generate Otomatis Jadwal Admin Jaga" : "Preview & Override Jadwal"}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {step === "config"
                    ? "Susun pola sesi kelas dan bagi tugas admin secara merata dan anti bentrok."
                    : "Periksa hasil pembagian jadwal. Anda bisa langsung mengganti admin jaga di baris mana saja."}
                </DialogDescription>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mr-6">
              <span
                className={`px-2 py-0.5 rounded-full font-medium ${
                  step === "config" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                }`}
              >
                1. Parameter
              </span>
              <ArrowRight className="h-3 w-3" />
              <span
                className={`px-2 py-0.5 rounded-full font-medium ${
                  step === "preview" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                }`}
              >
                2. Preview & Override
              </span>
            </div>
          </div>
        </DialogHeader>

        {/* Modal Body */}
        {step === "config" ? (
          <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
            <div className="space-y-6">
              {/* SECTION 1: Pilih Kelas */}
              <div className="rounded-xl border border-border p-4 bg-card space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-blue-600" />
                    <h4 className="text-sm font-semibold">1. Kelas Target</h4>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none hover:text-foreground transition-colors">
                      <Checkbox
                        checked={onlyUnscheduled}
                        onCheckedChange={(c) => setOnlyUnscheduled(Boolean(c))}
                        className="h-3.5 w-3.5"
                      />
                      <span>Hanya kelas belum tersetup</span>
                    </label>
                    {selectedKelasInfo && (
                      <Badge variant="secondary" className="text-xs">
                        {selectedKelasInfo.program}
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">Pilih kelas yang akan dijadwalkan piket admin:</p>
                  <Select
                    value={selectedKelasId}
                    onValueChange={(val) => {
                      setSelectedKelasId(val);
                      const k = kelasOptions.find((item) => item.id === val);
                      if (k?.program?.includes("Brevet AB") || k?.namaKelas?.includes("Brevet AB")) {
                        handlePresetChange("brevet-ab-31");
                      } else if (k?.program?.includes("Brevet C") || k?.namaKelas?.includes("Brevet C")) {
                        handlePresetChange("brevet-c-14");
                      } else if (k?.program?.includes("BFA") || k?.namaKelas?.includes("BFA")) {
                        handlePresetChange("bfa-10");
                      }
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Pilih kelas..." />
                    </SelectTrigger>
                    <SelectContent>
                      {displayedKelasOptions.map((k) => {
                        const count = existingRows.filter((r) => r.kelasId === k.id).length;
                        return (
                          <SelectItem key={k.id} value={k.id}>
                            <div className="flex items-center gap-2">
                              <span>{k.namaKelas}</span>
                              <span className="text-xs text-muted-foreground">({k.program})</span>
                              {count > 0 && (
                                <span className="text-[11px] text-amber-600 dark:text-amber-400 font-normal">
                                  • {count} sesi
                                </span>
                              )}
                            </div>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>

                  {onlyUnscheduled && displayedKelasOptions.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      Semua kelas sudah memiliki jadwal piket admin. Hilangkan centang filter di atas untuk memilih kelas yang sudah ada jadwal.
                    </p>
                  )}
                </div>

                {existingClassCount > 0 && (
                  <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1.5 flex-1">
                      <p className="font-medium">Kelas ini sudah memiliki {existingClassCount} jadwal tersimpan.</p>
                      <label className="flex items-center gap-2 cursor-pointer font-normal">
                        <Checkbox
                          checked={replaceExisting}
                          onCheckedChange={(c) => setReplaceExisting(Boolean(c))}
                        />
                        <span>Hapus dan timpa jadwal lama kelas ini saat men-generate</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 2: Pola Tanggal & Waktu Pertemuan */}
              <div className="rounded-xl border border-border p-4 bg-card space-y-4">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-blue-600" />
                  <h4 className="text-sm font-semibold">2. Pola Hari & Waktu Pertemuan</h4>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Tanggal Mulai Sesi 1</label>
                    <Input
                      type="date"
                      value={tanggalMulai}
                      onChange={(e) => setTanggalMulai(e.target.value)}
                      className="text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Jam Mulai</label>
                    <Input
                      type="time"
                      value={jamMulai}
                      onChange={(e) => setJamMulai(e.target.value)}
                      className="text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Jam Selesai</label>
                    <Input
                      type="time"
                      value={jamSelesai}
                      onChange={(e) => setJamSelesai(e.target.value)}
                      className="text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium">Pola Hari Aktif:</label>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-1.5 text-[11px]"
                        onClick={() => applyDayPreset("mon-wed-fri")}
                      >
                        Sen-Rab-Jum
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-1.5 text-[11px]"
                        onClick={() => applyDayPreset("tue-thu")}
                      >
                        Sel-Kam
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-1.5 text-[11px]"
                        onClick={() => applyDayPreset("weekend")}
                      >
                        Sab-Min
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-1.5">
                    {HARI_OPTIONS.map((h) => {
                      const isSelected = activeDays.includes(h.dayIndex);
                      return (
                        <button
                          key={h.dayIndex}
                          type="button"
                          onClick={() => toggleDay(h.dayIndex)}
                          className={`flex flex-col items-center justify-center p-2 rounded-lg border text-xs transition-all ${
                            isSelected
                              ? "bg-primary text-primary-foreground border-primary font-semibold shadow-sm"
                              : "bg-muted/30 border-border hover:bg-muted text-muted-foreground"
                          }`}
                        >
                          <span className="text-[10px]">{h.short}</span>
                          <span className="text-xs">{h.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selingan Hari Ujian */}
                <div className="rounded-lg border border-blue-200/80 bg-blue-50/50 dark:bg-blue-950/20 dark:border-blue-900/50 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 font-medium text-foreground cursor-pointer">
                      <Checkbox
                        checked={includeExamIntervals}
                        onCheckedChange={(c) => setIncludeExamIntervals(Boolean(c))}
                      />
                      <span>Selingi Jadwal dengan Hari Ujian (Otomatis skip hari ujian IAI)</span>
                    </label>
                    <Badge variant="outline" className="bg-background text-blue-700 dark:text-blue-300 border-blue-200 text-[10px]">
                      4 Hari Ujian
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground pl-6 leading-relaxed">
                    Sesuai kalender pelatihan IAI, terdapat 4 hari ujian yang dipegang oleh Tim Ujian (setelah PPh OP, PPN A, PPh Badan, dan Akuntansi Perpajakan). Sesi admin jaga kelas akan otomatis melangkahi hari ujian tersebut sehingga tanggal akhir kelas tepat pada <strong>16 Desember 2026</strong>.
                  </p>
                </div>

                {/* Tanggal Libur Tambahan */}
                <div className="space-y-1.5 pt-1">
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-xs text-blue-600 gap-1"
                    onClick={() => setShowHolidayInput(!showHolidayInput)}
                  >
                    <CalendarDays className="h-3.5 w-3.5" />
                    {showHolidayInput ? "Sembunyikan Tanggal Libur Tambahan" : "+ Tambah Tanggal Libur/Merah Khusus (Opsional)"}
                  </Button>
                  {showHolidayInput && (
                    <div className="space-y-1">
                      <p className="text-[11px] text-muted-foreground">
                        Tuliskan tanggal merah atau libur yang ingin dilewati (1 baris per tanggal, format YYYY-MM-DD):
                      </p>
                      <Textarea
                        rows={2}
                        placeholder="2026-10-28&#10;2026-11-25"
                        value={customExcludedDates}
                        onChange={(e) => setCustomExcludedDates(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* SECTION 3: Silabus Materi Sesi */}
              <div className="rounded-xl border border-border p-4 bg-card space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-blue-600" />
                    <h4 className="text-sm font-semibold">3. Silabus Materi Pertemuan</h4>
                  </div>
                  <Badge variant="outline" className="text-xs font-mono">
                    {selectedPreset === "custom"
                      ? `${
                          customMateriText
                            .split("\n")
                            .map((m) => m.trim())
                            .filter(Boolean).length
                        } Materi`
                      : `${materiList.length} Pertemuan`}
                  </Badge>
                </div>

                <div className="space-y-2">
                  <Select value={selectedPreset} onValueChange={handlePresetChange}>
                    <SelectTrigger className="w-full text-xs">
                      <SelectValue placeholder="Pilih preset silabus..." />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(PRESET_MATERI).map(([key, item]) => (
                        <SelectItem key={key} value={key} className="text-xs">
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {selectedPreset === "custom" ? (
                  <div className="space-y-1.5">
                    <p className="text-xs text-muted-foreground">Tuliskan 1 materi per baris:</p>
                    <Textarea
                      rows={6}
                      value={customMateriText}
                      onChange={(e) => setCustomMateriText(e.target.value)}
                      placeholder="KUP A (Pertemuan 1)&#10;KUP A (Pertemuan 2)&#10;PPh Orang Pribadi..."
                      className="font-mono text-xs"
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Preview topik silabus yang akan dibuat otomatis:</span>
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        className="h-auto p-0 text-xs text-blue-600"
                        onClick={() => setShowMateriEditor(!showMateriEditor)}
                      >
                        {showMateriEditor ? "Sembunyikan Daftar" : "Lihat / Sesuaikan Silabus"}
                      </Button>
                    </div>

                    {showMateriEditor && (
                      <div className="rounded-lg border border-border p-2 bg-muted/20 max-h-48 overflow-y-auto space-y-1 text-xs">
                        {materiList.map((m, idx) => (
                          <div key={idx} className="flex items-center gap-2 py-0.5 px-1.5 rounded hover:bg-muted/50">
                            <span className="w-6 text-[10px] text-muted-foreground font-mono">#{idx + 1}</span>
                            <span className="flex-1 truncate">{m}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* SECTION 4: Pool Admin Jaga & Strategi Pembagian */}
              <div className="rounded-xl border border-border p-4 bg-card space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-blue-600" />
                    <h4 className="text-sm font-semibold">4. Pool Admin Jaga & Aturan Otomatis</h4>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      onClick={selectAllAdmins}
                    >
                      Pilih Semua
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs text-muted-foreground"
                      onClick={() => setSelectedAdminIds([])}
                    >
                      Batal Semua
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {pengawasOptions.map((p) => {
                    const isSelected = selectedAdminIds.includes(p.id);
                    const currentLoad = initialWorkloadMap.get(p.id) || 0;
                    return (
                      <div
                        key={p.id}
                        onClick={() => toggleAdmin(p.id)}
                        className={`flex items-center justify-between p-2 rounded-lg border cursor-pointer select-none transition-all ${
                          isSelected
                            ? "bg-blue-50/70 border-blue-200 dark:bg-blue-950/30 dark:border-blue-900"
                            : "bg-muted/10 border-border opacity-60"
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <Checkbox checked={isSelected} onCheckedChange={() => toggleAdmin(p.id)} />
                          <span className="text-xs font-medium truncate">{p.nama}</span>
                        </div>
                        <Badge variant="secondary" className="text-[10px] px-1.5 h-4 ml-1 shrink-0">
                          {currentLoad} tugas
                        </Badge>
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/60">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Strategi Pembagian Beban:</label>
                    <Select
                      value={strategy}
                      onValueChange={(val: "fair_balance" | "round_robin") => setStrategy(val)}
                    >
                      <SelectTrigger className="text-xs h-8">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="fair_balance" className="text-xs">
                          ⚖️ Seimbangkan Beban (Prioritaskan Admin Beban Rendah)
                        </SelectItem>
                        <SelectItem value="round_robin" className="text-xs">
                          🔄 Rotasi Bergilir Murni (Round Robin)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-col justify-center space-y-1">
                    <label className="flex items-center gap-2 cursor-pointer text-xs">
                      <Checkbox
                        checked={avoidConsecutive}
                        onCheckedChange={(c) => setAvoidConsecutive(Boolean(c))}
                      />
                      <span>Hindari admin yang sama 2 sesi berurutan</span>
                    </label>
                    <p className="text-[11px] text-muted-foreground pl-6">
                      Sistem juga otomatis mengecek & mencegah bentrok jam di kelas lain.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* STEP 2: PREVIEW & OVERRIDE SCREEN */
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Simulation Stats Banner */}
            <div className="shrink-0 p-4 border-b border-border bg-blue-50/50 dark:bg-blue-950/20 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <Badge variant="default" className="bg-blue-600 text-white font-normal">
                    {previewSessions.length} Sesi Terjadwal
                  </Badge>
                  <span className="text-muted-foreground font-medium">
                    {previewSessions[0]?.tanggal && format(parseISO(previewSessions[0].tanggal), "dd MMM yyyy", { locale: localeId })}
                    {" s/d "}
                    {previewSessions[previewSessions.length - 1]?.tanggal &&
                      format(parseISO(previewSessions[previewSessions.length - 1]!.tanggal), "dd MMM yyyy", { locale: localeId })}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs gap-1.5"
                    onClick={handleGeneratePreview}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Kocok Ulang Distribusi
                  </Button>
                </div>
              </div>

              {/* Workload Impact Simulation Chips */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground">Proyeksi Beban Baru:</span>
                {simulatedWorkloadSummary.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-0.5 text-xs"
                  >
                    <span className="font-medium">{item.nama}:</span>
                    <span className="text-muted-foreground line-through text-[11px]">{item.current}</span>
                    <span className="font-bold text-blue-600">→ {item.total}</span>
                    <span className="text-[10px] text-emerald-600 font-semibold">(+{item.added})</span>
                  </div>
                ))}
              </div>

              {/* Skipped Exam Dates Info */}
              {skippedExamDates.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                  <span className="font-semibold text-muted-foreground">Hari Ujian Dilewati:</span>
                  {skippedExamDates.map((item, idx) => (
                    <Badge
                      key={idx}
                      variant="outline"
                      className="text-[10px] px-1.5 py-0 bg-background text-blue-700 dark:text-blue-300 border-blue-200"
                    >
                      {format(parseISO(item.date), "dd MMM (EEE)", { locale: localeId })}: {item.reason}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {/* Editable Preview Table */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2">
              <Table>
                <TableHeader className="bg-muted/40 sticky top-0 z-10 backdrop-blur">
                  <TableRow>
                    <TableHead className="w-12 text-center text-xs">#</TableHead>
                    <TableHead className="w-36 text-xs">Hari & Tanggal</TableHead>
                    <TableHead className="w-28 text-xs">Waktu</TableHead>
                    <TableHead className="text-xs">Materi Sesi</TableHead>
                    <TableHead className="w-56 text-xs">
                      Admin Jaga <span className="text-blue-600 font-normal">(bisa diubah)</span>
                    </TableHead>
                    <TableHead className="w-20 text-xs text-center">Status</TableHead>
                    <TableHead className="w-10"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {previewSessions.map((session, idx) => (
                    <TableRow key={session.id} className="hover:bg-muted/30">
                      <TableCell className="text-center font-mono text-xs text-muted-foreground">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="text-xs font-medium whitespace-nowrap">
                        <div>{format(parseISO(session.tanggal), "EEEE", { locale: localeId })}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {format(parseISO(session.tanggal), "dd MMM yyyy", { locale: localeId })}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs whitespace-nowrap font-mono text-muted-foreground">
                        {session.jamMulai} - {session.jamSelesai}
                      </TableCell>
                      <TableCell>
                        <Input
                          value={session.materi}
                          onChange={(e) => handleOverrideMateri(idx, e.target.value)}
                          className="h-8 text-xs font-medium"
                        />
                      </TableCell>
                      <TableCell>
                        <Select
                          value={session.pengawasId}
                          onValueChange={(val) => handleOverrideAdmin(idx, val)}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {pengawasOptions.map((p) => {
                              const load = initialWorkloadMap.get(p.id) || 0;
                              return (
                                <SelectItem key={p.id} value={p.id} className="text-xs">
                                  <div className="flex items-center justify-between w-full gap-2">
                                    <span>{p.nama}</span>
                                    <span className="text-[10px] text-muted-foreground">({load} tugas)</span>
                                  </div>
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-center">
                        {session.isConflict ? (
                          <Badge
                            variant="destructive"
                            className="text-[10px] px-1.5 py-0"
                            title={session.conflictReason}
                          >
                            Bentrok
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="text-[10px] px-1.5 py-0 text-emerald-600 border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30"
                          >
                            Siap
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="p-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDeleteSession(idx)}
                          title="Hapus sesi ini dari jadwal"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        {/* Modal Footer */}
        <DialogFooter className="shrink-0 px-6 py-3 border-t border-border bg-slate-50/50 dark:bg-slate-900/30 flex items-center justify-between sm:justify-between">
          {step === "config" ? (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isPending}>
                Batal
              </Button>
              <Button
                onClick={handleGeneratePreview}
                disabled={isPending || !selectedKelasId}
                className="bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
              >
                <Sparkles className="h-4 w-4" />
                Simulasikan Jadwal
                <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={() => setStep("config")}
                disabled={isPending}
                className="gap-1.5"
              >
                <ArrowLeft className="h-4 w-4" />
                Kembali ke Pengaturan
              </Button>
              <Button
                onClick={handleSaveAndApply}
                disabled={isPending || previewSessions.length === 0}
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              >
                <Check className="h-4 w-4" />
                {isPending
                  ? "Menyimpan ke Sistem..."
                  : `Simpan & Terapkan ${previewSessions.length} Jadwal`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
