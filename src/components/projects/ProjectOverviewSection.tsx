"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { formatDistanceToNow } from "date-fns";
import { id } from "date-fns/locale";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  Copy,
  ExternalLink,
  ListChecks,
  Loader2,
  Mic,
  Plus,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { formatTanggal } from "@/lib/utils";
import { formatSKP } from "@/lib/skp-calculator";
import { PROJECT_TYPE_LABELS, type ProjectTaskStatus } from "@/lib/project-constants";
import {
  applyTaskTemplateToProject,
  createProjectTask,
  listProjectTemplates,
  updateProjectTask,
  type BrevetSummary,
  type HonorariumSummary,
  type InvoiceKuitansiSummary,
  type ProjectActivityRow,
  type ProjectCertificateInfo,
  type ProjectDetailRow,
  type ProjectFileRow,
  type ProjectFinancialSummary,
  type ProjectMemberRow,
  type ProjectSpeakerRow,
  type ProjectTaskRow,
  type ProjectTemplateRow,
} from "@/server/actions/projects";
import { Avatar } from "./ProjectAvatar";
import { BrevetInfoCard } from "./BrevetInfoCard";
import { HonorariumCard } from "./HonorariumCard";
import { CertificateSection } from "./CertificateSection";
import { InvoiceKuitansiSection } from "./InvoiceKuitansiSection";
import { SemnasIntegrationCard } from "./SemnasIntegrationCard";

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium text-foreground">{value}</dd>
    </div>
  );
}

function taskStatusMeta(status: ProjectTaskStatus) {
  if (status === "done") {
    return {
      label: "Selesai",
      badgeClass:
        "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-300",
    };
  }
  if (status === "in_progress") {
    return {
      label: "Berjalan",
      badgeClass:
        "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/30 dark:text-blue-300",
    };
  }
  return {
    label: "Belum",
    badgeClass: "border-border bg-muted/40 text-muted-foreground",
  };
}

function memberRoleLabel(role: string | null | undefined) {
  const map: Record<string, string> = {
    owner: "Pemilik",
    manager: "Manajer",
    member: "Anggota",
    viewer: "Pengamat",
  };
  return map[role ?? "member"] ?? role ?? "Anggota";
}

function isTaskOverdue(dueDate: string | null, status: ProjectTaskStatus) {
  if (!dueDate || status === "done") return false;
  const today = new Date().toISOString().split("T")[0] ?? "";
  return dueDate < today;
}

type GroupedActivity = {
  id: string;
  userName: string;
  text: string;
  createdAt: Date;
  count: number;
};

function groupRecentActivities(rows: ProjectActivityRow[], limit = 5): GroupedActivity[] {
  const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
  const groups: GroupedActivity[] = [];

  for (const row of rows) {
    const userName = row.userName ?? "User";
    const rawText = (row.description ?? row.action).trim();
    const rowDate = new Date(row.createdAt);
    const prev = groups[groups.length - 1];

    if (
      prev &&
      prev.userName === userName &&
      prev.text === rawText &&
      Math.abs(prev.createdAt.getTime() - rowDate.getTime()) <= TWO_HOURS_MS
    ) {
      prev.count += 1;
    } else {
      if (groups.length >= limit) break;
      groups.push({
        id: row.id,
        userName,
        text: rawText,
        createdAt: rowDate,
        count: 1,
      });
    }
  }

  return groups.map((group) => {
    if (group.count <= 1) return group;
    if (/^1 anggota ditambahkan\.?$/i.test(group.text)) {
      return { ...group, text: `${group.count} anggota ditambahkan.` };
    }
    return { ...group, text: `${group.text} (${group.count}×)` };
  });
}

function CollapsibleDescription({ html }: { html: string }) {
  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const check = () => {
      if (!expanded) {
        setIsOverflowing(el.scrollHeight > el.clientHeight + 2);
      }
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [html, expanded]);

  return (
    <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm">
      <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Tentang Project
      </h3>
      <div className="relative">
        <div
          ref={contentRef}
          className={`prose prose-sm max-w-none text-foreground dark:prose-invert ${
            expanded ? "" : "line-clamp-4"
          }`}
          dangerouslySetInnerHTML={{ __html: html }}
        />
        {!expanded && isOverflowing ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-card to-transparent" />
        ) : null}
      </div>
      {isOverflowing || expanded ? (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          {expanded ? (
            <>
              Ringkas <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              Baca selengkapnya <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      ) : null}
    </div>
  );
}

function isHttpUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^https?:\/\//i.test(value.trim());
}

function buildIcsContent(project: ProjectDetailRow): string | null {
  if (!project.startDate) return null;
  const startClean = project.startDate.replace(/-/g, "");
  const endClean = (project.endDate ?? project.startDate).replace(/-/g, "");

  const parseTime = (t: string | null) => {
    if (!t) return null;
    const match = /^(\d{2}):(\d{2})/.exec(t.trim());
    if (!match) return null;
    return `${match[1]}${match[2]}00`;
  };

  const startTime = parseTime(project.waktuMulai);
  const endTime = parseTime(project.waktuSelesai);

  const dtStart = startTime
    ? `DTSTART;TZID=Asia/Jakarta:${startClean}T${startTime}`
    : `DTSTART;VALUE=DATE:${startClean}`;
  const dtEnd = endTime
    ? `DTEND;TZID=Asia/Jakarta:${endClean}T${endTime}`
    : `DTEND;VALUE=DATE:${endClean}`;

  const escapeIcs = (text: string) =>
    text.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");

  const summary = escapeIcs(project.title);
  const location = project.lokasi ? escapeIcs(project.lokasi) : "";
  const descriptionParts = [
    `Tipe: ${PROJECT_TYPE_LABELS[project.type] ?? project.type}`,
    project.skp ? `SKP: ${formatSKP(project.skp)}` : null,
    project.tipePelaksanaan ? `Pelaksanaan: ${project.tipePelaksanaan}` : null,
  ].filter(Boolean);

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ARKA IAI Jakarta//Project Calendar//ID",
    "BEGIN:VEVENT",
    `UID:${project.id}@arka.iaijakarta.or.id`,
    dtStart,
    dtEnd,
    `SUMMARY:${summary}`,
    location ? `LOCATION:${location}` : null,
    descriptionParts.length ? `DESCRIPTION:${escapeIcs(descriptionParts.join(" | "))}` : null,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");
}

function buildShareableEventText(project: ProjectDetailRow): string {
  const lines: string[] = [
    `*${project.title}*`,
    `Tipe: ${PROJECT_TYPE_LABELS[project.type] ?? project.type}`,
  ];
  if (project.startDate) {
    lines.push(
      `Tanggal: ${formatTanggal(project.startDate)}${
        project.endDate && project.endDate !== project.startDate
          ? ` – ${formatTanggal(project.endDate)}`
          : ""
      }`,
    );
  }
  if (project.waktuMulai && project.waktuSelesai) {
    lines.push(`Waktu: ${project.waktuMulai} – ${project.waktuSelesai} WIB`);
  }
  if (project.skp) {
    lines.push(`SKP: ${formatSKP(project.skp)}`);
  }
  if (project.lokasi) {
    lines.push(`Lokasi: ${project.lokasi}`);
  }
  if (project.priceMember) {
    lines.push(`Harga Anggota: Rp ${Number(project.priceMember).toLocaleString("id-ID")}`);
  }
  if (project.priceNonMember) {
    lines.push(`Non-Anggota: Rp ${Number(project.priceNonMember).toLocaleString("id-ID")}`);
  }
  return lines.join("\n");
}

function formatRupiahCompact(amount: number): string {
  if (amount === 0) return "Rp 0";
  return `Rp ${amount.toLocaleString("id-ID")}`;
}

export function Overview({
  project,
  tasks,
  activity,
  members,
  speakers = [],
  financialSummary,
  brevetSummary,
  honorariumSummary,
  invoiceKuitansiSummary,
  certificateInfo,
  pplSummary,
  canManage,
  canContribute,
  currentUserId,
  projectId,
  onRefresh,
  onRefreshTasks,
  onOptimisticToggleTask,
  onNavigateTab,
}: {
  project: ProjectDetailRow;
  tasks: ProjectTaskRow[];
  activity: ProjectActivityRow[];
  members: ProjectMemberRow[];
  files: ProjectFileRow[];
  speakers?: ProjectSpeakerRow[];
  financialSummary?: ProjectFinancialSummary;
  brevetSummary?: BrevetSummary | null;
  honorariumSummary?: HonorariumSummary | null;
  invoiceKuitansiSummary?: InvoiceKuitansiSummary;
  certificateInfo?: ProjectCertificateInfo | null;
  pplSummary?: {
    kegiatanId: number;
    namaKegiatan: string;
    kategoriPpl: string;
    tanggalMulai: string;
    tanggalSelesai: string;
    skp: number;
    pendaftar: number;
    realisasiHadir: number;
    conversionRate: number | null;
    responseCount: number;
    narasumberCount: number;
  } | null;
  canManage?: boolean;
  canContribute?: boolean;
  currentUserId?: string;
  projectId?: string;
  onRefresh?: () => void;
  onRefreshTasks?: () => void;
  onOptimisticToggleTask?: (taskId: string, nextStatus: ProjectTaskStatus) => void;
  onNavigateTab?: (tab: string) => void;
}) {
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);
  const [quickTaskTitle, setQuickTaskTitle] = useState("");
  const [quickTaskDueDate, setQuickTaskDueDate] = useState("");
  const [isAddingQuickTask, setIsAddingQuickTask] = useState(false);
  const [isApplyingTemplate, setIsApplyingTemplate] = useState(false);
  const [savedTemplates, setSavedTemplates] = useState<ProjectTemplateRow[] | null>(null);
  const [copiedInfo, setCopiedInfo] = useState(false);
  const [, startTransition] = useTransition();

  const doneCount = tasks.filter((t) => t.status === "done").length;

  const prioritizedTasks = useMemo(() => {
    const order: Record<ProjectTaskStatus, number> = {
      in_progress: 0,
      todo: 1,
      done: 2,
    };
    return [...tasks].sort((a, b) => order[a.status] - order[b.status]);
  }, [tasks]);

  const groupedActivity = useMemo(
    () => groupRecentActivities(activity, 5),
    [activity],
  );

  function toggleTask(task: ProjectTaskRow) {
    const nextStatus: ProjectTaskStatus = task.status === "done" ? "todo" : "done";
    setTogglingTaskId(task.id);
    onOptimisticToggleTask?.(task.id, nextStatus);
    startTransition(async () => {
      const result = await updateProjectTask(task.id, {
        id: task.id,
        title: task.title,
        description: task.description,
        assigneeId: task.assigneeId,
        status: nextStatus,
        dueDate: task.dueDate,
        milestoneId: task.milestoneId,
      });
      setTogglingTaskId(null);
      if (result.ok) {
        toast.success(
          nextStatus === "done" ? "Tugas diselesaikan." : "Tugas dibuka kembali.",
        );
        (onRefreshTasks ?? onRefresh)?.();
      } else {
        onOptimisticToggleTask?.(task.id, task.status);
        toast.error(result.error);
      }
    });
  }

  function handleQuickAddTask(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = quickTaskTitle.trim();
    if (!trimmed) {
      toast.info("Ketik judul tugas terlebih dahulu.");
      document.getElementById("quick-task-title-input")?.focus();
      return;
    }
    if (!projectId || isAddingQuickTask) return;
    setIsAddingQuickTask(true);
    startTransition(async () => {
      const result = await createProjectTask(projectId, {
        title: trimmed,
        description: null,
        assigneeId: null,
        status: "todo",
        dueDate: quickTaskDueDate || null,
        milestoneId: null,
      });
      setIsAddingQuickTask(false);
      if (result.ok) {
        setQuickTaskTitle("");
        setQuickTaskDueDate("");
        toast.success("Tugas berhasil ditambahkan.");
        (onRefreshTasks ?? onRefresh)?.();
      } else {
        toast.error(result.error);
      }
    });
  }

  async function handleTemplateDropdownOpen(open: boolean) {
    if (open && savedTemplates === null) {
      try {
        const rows = await listProjectTemplates();
        setSavedTemplates(rows.filter((r) => r.id !== projectId));
      } catch {
        setSavedTemplates([]);
      }
    }
  }

  function handleApplyTemplate(
    source:
      | { kind: "preset"; key: "workshop" | "seminar" | "brevet" }
      | { kind: "template"; templateProjectId: string },
  ) {
    if (!projectId || isApplyingTemplate) return;
    setIsApplyingTemplate(true);
    startTransition(async () => {
      const result = await applyTaskTemplateToProject(projectId, source);
      setIsApplyingTemplate(false);
      if (result.ok) {
        toast.success(`${result.count} tugas berhasil ditambahkan dari template.`);
        (onRefreshTasks ?? onRefresh)?.();
      } else {
        toast.error(result.error);
      }
    });
  }

  async function handleCopyEventInfo() {
    try {
      await navigator.clipboard.writeText(buildShareableEventText(project));
      setCopiedInfo(true);
      toast.success("Info event disalin ke clipboard.");
      setTimeout(() => setCopiedInfo(false), 2000);
    } catch {
      toast.error("Gagal menyalin info event.");
    }
  }

  function handleDownloadIcs() {
    const ics = buildIcsContent(project);
    if (!ics) {
      toast.error("Tanggal project belum diisi.");
      return;
    }
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "event"}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success("File kalender (.ics) diunduh.");
  }

  const readinessGaps = useMemo(() => {
    if (project.status === "completed" || project.status === "cancelled") return [];
    const gaps: { key: string; label: string; tab: string }[] = [];
    if (tasks.length === 0) {
      gaps.push({ key: "tasks", label: "Belum ada daftar tugas", tab: "tasks" });
    }
    if (speakers.length === 0) {
      gaps.push({ key: "speakers", label: "Narasumber belum ditambahkan", tab: "admin" });
    }
    if (financialSummary && financialSummary.totalBudget === 0 && financialSummary.totalExpenses === 0) {
      gaps.push({ key: "finance", label: "RAB / anggaran belum dibuat", tab: "admin" });
    }
    if (!project.lokasi) {
      gaps.push({ key: "lokasi", label: "Lokasi / link meeting belum diisi", tab: "overview" });
    }
    if (certificateInfo !== undefined && !certificateInfo?.eventId) {
      gaps.push({ key: "cert", label: "Sertifikat belum terhubung", tab: "overview" });
    }
    return gaps;
  }, [project.status, project.lokasi, tasks.length, speakers.length, financialSummary, certificateInfo]);

  const hasPricingOrCapacity = Boolean(
    project.priceMember || project.priceNonMember || project.maxPeserta || project.isWaitlistEnabled,
  );
  const formattedTipePelaksanaan = project.tipePelaksanaan
    ? project.tipePelaksanaan.charAt(0).toUpperCase() + project.tipePelaksanaan.slice(1)
    : null;

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
      {/* Main Column */}
      <section className="space-y-4">
        {/* Deskripsi Project (collapsible, no nested scroll) */}
        {project.description ? (
          <CollapsibleDescription html={project.description} />
        ) : null}

        {/* Ringkasan Operasional & Kesiapan */}
        {(speakers.length > 0 ||
          (financialSummary && (financialSummary.totalBudget > 0 || financialSummary.totalExpenses > 0)) ||
          readinessGaps.length > 0) ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onNavigateTab?.("admin")}
              className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card px-4 py-3.5 text-left shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/20"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Mic className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Narasumber
                  </p>
                  <p className="truncate text-sm font-semibold text-foreground">
                    {speakers.length > 0 ? `${speakers.length} Narasumber` : "Belum diisi"}
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab?.("admin")}
              className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card px-4 py-3.5 text-left shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/20"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <Wallet className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Keuangan
                  </p>
                  <p className="truncate text-sm font-semibold text-foreground">
                    {financialSummary && (financialSummary.totalBudget > 0 || financialSummary.totalExpenses > 0)
                      ? `${formatRupiahCompact(financialSummary.totalExpenses)} / ${formatRupiahCompact(financialSummary.totalBudget)}`
                      : "Belum ada RAB"}
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>

            {readinessGaps.length > 0 ? (
              <div className="rounded-xl border border-amber-200/70 bg-amber-50/40 px-4 py-3 sm:col-span-2 dark:border-amber-900/50 dark:bg-amber-950/20">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    Perlu dilengkapi ({readinessGaps.length}):
                  </span>
                  {readinessGaps.map((gap) => (
                    <button
                      key={gap.key}
                      type="button"
                      onClick={() => onNavigateTab?.(gap.tab)}
                      className="rounded-full border border-amber-300/80 bg-background/80 px-2.5 py-0.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100/70 dark:border-amber-800/70 dark:text-amber-200 dark:hover:bg-amber-900/40"
                    >
                      {gap.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Daftar Tugas Interaktif */}
        <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Daftar Tugas
              </h3>
              {tasks.length > 0 ? (
                <span className="text-xs font-medium tabular-nums text-muted-foreground">
                  {doneCount}/{tasks.length} selesai
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {canManage ? (
                <DropdownMenu onOpenChange={handleTemplateDropdownOpen}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isApplyingTemplate}
                      className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                    >
                      {isApplyingTemplate ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ListChecks className="h-3.5 w-3.5" />
                      )}
                      Muat Template
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuLabel className="text-xs">Checklist Standar IAI</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => handleApplyTemplate({ kind: "preset", key: "workshop" })}>
                      Workshop / Pelatihan (7 tugas)
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => handleApplyTemplate({ kind: "preset", key: "seminar" })}>
                      Seminar / Webinar (6 tugas)
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => handleApplyTemplate({ kind: "preset", key: "brevet" })}>
                      Kelas Brevet / Ujian (5 tugas)
                    </DropdownMenuItem>
                    {savedTemplates && savedTemplates.length > 0 ? (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="text-xs">Dari Template Project</DropdownMenuLabel>
                        {savedTemplates.slice(0, 6).map((tpl) => (
                          <DropdownMenuItem
                            key={tpl.id}
                            onSelect={() =>
                              handleApplyTemplate({ kind: "template", templateProjectId: tpl.id })
                            }
                          >
                            <span className="truncate">{tpl.title}</span>
                          </DropdownMenuItem>
                        ))}
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
              {onNavigateTab ? (
                <button
                  type="button"
                  onClick={() => onNavigateTab("tasks")}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  {tasks.length > 0 ? "Lihat semua" : "Buka tab tugas"}
                  <ArrowRight className="h-3 w-3" />
                </button>
              ) : null}
            </div>
          </div>

          {canManage ? (
            <form onSubmit={handleQuickAddTask} className="mb-3 flex flex-wrap sm:flex-nowrap items-center gap-2">
              <Input
                id="quick-task-title-input"
                value={quickTaskTitle}
                onChange={(e) => setQuickTaskTitle(e.target.value)}
                placeholder="Tambah tugas cepat... (tekan Enter)"
                className="h-8 text-sm flex-1 min-w-[180px]"
                disabled={isAddingQuickTask}
              />
              <Input
                type="date"
                value={quickTaskDueDate}
                onChange={(e) => setQuickTaskDueDate(e.target.value)}
                className="h-8 text-xs w-[140px] shrink-0"
                disabled={isAddingQuickTask}
                title="Tanggal deadline (opsional)"
                aria-label="Tanggal deadline tugas"
              />
              <Button
                type="submit"
                size="sm"
                variant="default"
                className="h-8 shrink-0 px-3 text-xs"
                disabled={isAddingQuickTask}
              >
                {isAddingQuickTask ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                Tambah
              </Button>
            </form>
          ) : null}

          {prioritizedTasks.length > 0 ? (
            <div className="divide-y divide-border/40">
              {prioritizedTasks.slice(0, 6).map((task) => {
                const statusMeta = taskStatusMeta(task.status);
                const overdue = isTaskOverdue(task.dueDate, task.status);
                const canToggle = Boolean(
                  canManage ||
                    (canContribute && (!task.assigneeId || task.assigneeId === currentUserId)),
                );
                const isToggling = togglingTaskId === task.id;

                return (
                  <div
                    key={task.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <button
                        type="button"
                        disabled={!canToggle || isToggling}
                        onClick={() => toggleTask(task)}
                        title={
                          canToggle
                            ? task.status === "done"
                              ? "Tandai belum selesai"
                              : "Tandai selesai"
                            : undefined
                        }
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded transition-colors ${
                          canToggle ? "cursor-pointer hover:opacity-80" : "cursor-default"
                        }`}
                      >
                        {isToggling ? (
                          <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        ) : task.status === "done" ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : task.status === "in_progress" ? (
                          <Clock className="h-4 w-4 text-blue-600" />
                        ) : (
                          <Circle className="h-4 w-4 text-muted-foreground/70" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate text-sm ${
                            task.status === "done"
                              ? "text-muted-foreground line-through"
                              : "font-medium text-foreground"
                          }`}
                        >
                          {task.title}
                        </p>
                        {task.dueDate ? (
                          <p
                            className={`mt-0.5 inline-flex items-center gap-1 text-xs ${
                              overdue ? "font-medium text-rose-600 dark:text-rose-400" : "text-muted-foreground"
                            }`}
                          >
                            <CalendarDays className="h-3 w-3" />
                            {formatTanggal(task.dueDate)}
                            {overdue ? " · Terlambat" : ""}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {task.assigneeName ? (
                        <Avatar
                          name={task.assigneeName}
                          avatarUrl={task.assigneeAvatarUrl}
                          size="sm"
                        />
                      ) : null}
                      <Badge variant="outline" className={`text-[11px] ${statusMeta.badgeClass}`}>
                        {statusMeta.label}
                      </Badge>
                    </div>
                  </div>
                );
              })}

              {tasks.length > 6 && onNavigateTab ? (
                <div className="pt-2.5">
                  <button
                    type="button"
                    onClick={() => onNavigateTab("tasks")}
                    className="text-xs font-medium text-muted-foreground hover:text-primary"
                  >
                    +{tasks.length - 6} tugas lainnya →
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border/70 bg-muted/20 px-4 py-3">
              <p className="text-sm text-muted-foreground">
                Belum ada tugas untuk project ini.
              </p>
              {canManage && onNavigateTab ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 text-xs"
                  onClick={() => onNavigateTab("tasks")}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Buat Tugas
                </Button>
              ) : null}
            </div>
          )}
        </div>

        {/* Aktivitas Terbaru (newest-first + grouped) */}
        <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Aktivitas Terbaru
            </h3>
            {activity.length > 0 && onNavigateTab ? (
              <button
                type="button"
                onClick={() => onNavigateTab("activity")}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                Lihat semua
                <ArrowRight className="h-3 w-3" />
              </button>
            ) : null}
          </div>

          {groupedActivity.length > 0 ? (
            <div className="space-y-3">
              {groupedActivity.map((item) => (
                <div key={item.id} className="flex items-start gap-2.5 text-sm">
                  <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary/50" />
                  <div className="min-w-0 flex-1">
                    <p className="leading-snug">
                      <span className="font-medium text-foreground">{item.userName}</span>{" "}
                      <span className="text-muted-foreground">{item.text}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatDistanceToNow(item.createdAt, { addSuffix: true, locale: id })}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Aktivitas project akan tercatat saat ada perubahan tugas, berkas, atau diskusi.
            </p>
          )}
        </div>

        {/* Anggota Tim */}
        <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Anggota Tim
              </h3>
              <Badge variant="secondary" className="h-5 rounded-full px-1.5 text-[11px] tabular-nums">
                {members.length}
              </Badge>
            </div>
            {onNavigateTab ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                onClick={() => onNavigateTab("members")}
              >
                Kelola Anggota
                <ArrowRight className="h-3 w-3" />
              </button>
            ) : null}
          </div>

          {members.length > 0 ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {members.slice(0, 6).map((member) => (
                <div
                  key={member.userId}
                  className="flex items-center justify-between gap-2.5 rounded-lg border border-border/50 bg-background/60 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={member.namaLengkap} avatarUrl={member.avatarUrl} size="md" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {member.namaLengkap}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {member.divisiNama ?? memberRoleLabel(member.role)}
                      </p>
                    </div>
                  </div>
                  <Badge variant="outline" className="shrink-0 text-[11px] font-normal">
                    {memberRoleLabel(member.role)}
                  </Badge>
                </div>
              ))}
              {members.length > 6 && onNavigateTab ? (
                <button
                  type="button"
                  onClick={() => onNavigateTab("members")}
                  className="flex items-center justify-center rounded-lg border border-dashed border-border/70 px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                >
                  +{members.length - 6} anggota lainnya
                </button>
              ) : null}
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">Belum ada anggota terdaftar.</p>
          )}
        </div>
      </section>

      {/* Right Sidebar — Prioritized: Detail first, then active integrations, then compact modules */}
      <aside className="space-y-4">
        {/* Detail Project (Primary Info at Top) */}
        <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Detail Project
            </h3>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopyEventInfo}
                title="Salin info event (WhatsApp/share)"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border/60 px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {copiedInfo ? (
                  <Check className="h-3 w-3 text-emerald-600" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {copiedInfo ? "Disalin" : "Salin"}
              </button>
              {project.startDate ? (
                <button
                  type="button"
                  onClick={handleDownloadIcs}
                  title="Tambahkan ke kalender (.ics)"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border/60 px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <CalendarPlus className="h-3 w-3" />
                  .ics
                </button>
              ) : null}
            </div>
          </div>

          <dl className="mt-3.5 space-y-2.5">
            <InfoRow label="Tipe" value={PROJECT_TYPE_LABELS[project.type] ?? project.type} />
            <InfoRow
              label="Tanggal"
              value={`${formatTanggal(project.startDate)} – ${formatTanggal(project.endDate)}`}
            />
            {project.waktuMulai && project.waktuSelesai ? (
              <InfoRow label="Waktu" value={`${project.waktuMulai} – ${project.waktuSelesai}`} />
            ) : null}
            <InfoRow label="SKP" value={formatSKP(project.skp)} />
            {formattedTipePelaksanaan ? (
              <InfoRow label="Pelaksanaan" value={formattedTipePelaksanaan} />
            ) : null}
            {project.lokasi ? (
              isHttpUrl(project.lokasi) ? (
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <dt className="shrink-0 text-muted-foreground">Lokasi</dt>
                  <dd className="min-w-0 text-right font-medium">
                    <a
                      href={project.lokasi}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1 text-primary hover:underline"
                    >
                      <span className="truncate">Buka Link Meeting</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </dd>
                </div>
              ) : (
                <InfoRow label="Lokasi" value={project.lokasi} />
              )
            ) : null}
          </dl>

          {hasPricingOrCapacity ? (
            <dl className="mt-3.5 space-y-2.5 border-t border-border/50 pt-3.5">
              {project.priceMember ? (
                <InfoRow
                  label="Harga Anggota"
                  value={`Rp ${Number(project.priceMember).toLocaleString("id-ID")}`}
                />
              ) : null}
              {project.priceNonMember ? (
                <InfoRow
                  label="Non-Anggota"
                  value={`Rp ${Number(project.priceNonMember).toLocaleString("id-ID")}`}
                />
              ) : null}
              {project.maxPeserta ? (
                <InfoRow label="Kapasitas" value={`${project.maxPeserta} peserta`} />
              ) : null}
              {project.isWaitlistEnabled ? (
                <InfoRow label="Waiting List" value="Aktif" />
              ) : null}
            </dl>
          ) : null}

          <dl className="mt-3.5 space-y-2.5 border-t border-border/50 pt-3.5">
            {project.eventName ? <InfoRow label="Event" value={project.eventName} /> : null}
            <InfoRow label="Dibuat oleh" value={project.createdByName ?? "-"} />
          </dl>
        </div>

        {/* Active Integrations */}
        {project.semnasEventId ? (
          <SemnasIntegrationCard project={project} onRefresh={onRefresh} />
        ) : null}

        {brevetSummary && projectId && onRefresh ? (
          <BrevetInfoCard
            projectId={projectId}
            summary={brevetSummary}
            canManage={canManage ?? false}
            onRefresh={onRefresh}
          />
        ) : null}

        {pplSummary ? (
          <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-primary/10 text-xs font-bold text-primary">
                P
              </span>
              PPL Evaluasi
            </h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Kategori</dt>
                <dd className="font-medium">{pplSummary.kategoriPpl}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">SKP</dt>
                <dd className="font-medium">{pplSummary.skp}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Pendaftar</dt>
                <dd className="font-medium">{pplSummary.pendaftar}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Hadir</dt>
                <dd className="font-medium">{pplSummary.realisasiHadir}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Conversion</dt>
                <dd className="font-medium">
                  {pplSummary.conversionRate != null ? `${pplSummary.conversionRate.toFixed(1)}%` : "N/A"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Respons</dt>
                <dd className="font-medium">{pplSummary.responseCount}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Narasumber</dt>
                <dd className="font-medium">{pplSummary.narasumberCount}</dd>
              </div>
            </dl>
            <a
              href={`/ppl-evaluasi/${pplSummary.kegiatanId}`}
              className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              Lihat detail kegiatan →
            </a>
          </div>
        ) : null}

        {projectId ? (
          <HonorariumCard
            projectId={projectId}
            initialSummary={honorariumSummary}
          />
        ) : null}

        {/* Compact/Expandable Secondary Modules */}
        {projectId && certificateInfo !== undefined ? (
          <CertificateSection
            projectId={projectId}
            initialInfo={certificateInfo}
          />
        ) : null}

        {projectId ? (
          <InvoiceKuitansiSection
            projectId={projectId}
            initialSummary={invoiceKuitansiSummary}
          />
        ) : null}
      </aside>
    </div>
  );
}
