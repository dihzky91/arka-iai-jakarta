"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowUpDown,
  Award,
  CalendarDays,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FolderKanban,
  FolderOpen,
  LayoutGrid,
  List,
  Loader2,
  MoreVertical,
  Pencil,
  PlayCircle,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HtmlEditor } from "@/components/ui/html-editor";
import { LabelManager } from "@/components/projects/LabelManager";
import { EmptyText } from "@/components/projects/shared-ui";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { formatSKP } from "@/lib/skp-calculator";
import { cn, formatTanggal } from "@/lib/utils";
import {
  PROJECT_STATUSES,
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
  TIPE_PELAKSANAAN,
  type ProjectStatus,
  type ProjectType,
} from "@/lib/project-constants";
import {
  createProject,
  createProjectFromTemplate,
  deleteProject,
  duplicateProject,
  listLabels,
  listProjectTemplates,
  listProjects,
  updateProject,
  type ProjectLabelRow,
  type ProjectListResult,
  type ProjectListRow,
  type ProjectSortBy,
  type ProjectTemplateRow,
} from "@/server/actions/projects";

type EventOption = { id: number; title: string; date: string };

const formSchema = z
  .object({
    title: z.string().trim().min(1, "Judul wajib diisi."),
    type: z.enum(PROJECT_TYPES),
    description: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    priceMember: z.coerce.number().optional().nullable(),
    priceNonMember: z.coerce.number().optional().nullable(),
    tipePelaksanaan: z.string().optional().nullable(),
    waktuMulai: z.string().optional().nullable(),
    waktuSelesai: z.string().optional().nullable(),
    lokasi: z.string().optional().nullable(),
    maxPeserta: z.coerce.number().int().positive().optional().nullable(),
    isWaitlistEnabled: z.boolean().optional(),
    status: z.enum(PROJECT_STATUSES),
    skpMode: z.enum(["auto", "manual"]),
    skp: z.coerce.number().optional().nullable(),
    halfDaySkp: z.enum(["none", "2", "4"]),
    eventId: z.string().optional(),
    labelIds: z.array(z.string()).optional(),
  })
  .refine(
    (data) => !data.startDate || !data.endDate || data.endDate >= data.startDate,
    {
      message: "Tanggal selesai tidak boleh sebelum tanggal mulai.",
      path: ["endDate"],
    },
  );

type FormValues = z.infer<typeof formSchema>;

type Filters = {
  search: string;
  type: ProjectType | "all";
  status: ProjectStatus | "all";
  labelId: string | "all";
  sortBy: ProjectSortBy;
};

const defaultFilters: Filters = {
  search: "",
  type: "all",
  status: "all",
  labelId: "all",
  sortBy: "updated_desc",
};

const SORT_OPTIONS: Array<{ value: ProjectSortBy; label: string }> = [
  { value: "updated_desc", label: "Terbaru diubah" },
  { value: "date_asc", label: "Tanggal terdekat" },
  { value: "date_desc", label: "Tanggal terjauh" },
  { value: "progress_desc", label: "Progress tertinggi" },
  { value: "title_asc", label: "Judul (A–Z)" },
];

function formatShortDate(iso: string) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date(iso));
}

function formatProjectDateRange(startDate?: string | null, endDate?: string | null) {
  if (!startDate && !endDate) return "Belum dijadwalkan";
  if (startDate && (!endDate || startDate === endDate)) {
    return formatShortDate(startDate);
  }
  if (!startDate && endDate) {
    return formatShortDate(endDate);
  }
  const s = new Date(startDate!);
  const e = new Date(endDate!);
  if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
    const startDay = new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(s);
    return `${startDay}–${formatShortDate(endDate!)}`;
  }
  if (s.getFullYear() === e.getFullYear()) {
    const startMonthDay = new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      timeZone: "Asia/Jakarta",
    }).format(s);
    return `${startMonthDay} – ${formatShortDate(endDate!)}`;
  }
  return `${formatShortDate(startDate!)} – ${formatShortDate(endDate!)}`;
}

function statusLabel(status: ProjectStatus) {
  const labels: Record<ProjectStatus, string> = {
    not_started: "Belum mulai",
    in_progress: "Berjalan",
    on_hold: "Tertunda",
    completed: "Selesai",
    cancelled: "Dibatalkan",
  };
  return labels[status];
}

function statusClass(status: ProjectStatus) {
  const classes: Record<ProjectStatus, string> = {
    not_started: "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-300",
    in_progress: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/30 dark:text-blue-300",
    on_hold: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-300",
    completed: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-300",
    cancelled: "border-red-200 bg-red-50 text-red-700 dark:border-red-800/70 dark:bg-red-950/30 dark:text-red-300",
  };
  return classes[status];
}

function toFormValues(project?: ProjectListRow): FormValues {
  return {
    title: project?.title ?? "",
    type: project?.type ?? "Workshop",
    description: project?.description ?? "",
    startDate: project?.startDate ?? "",
    endDate: project?.endDate ?? "",
    priceMember: project?.priceMember ? Number(project.priceMember) : null,
    priceNonMember: project?.priceNonMember ? Number(project.priceNonMember) : null,
    tipePelaksanaan: project?.tipePelaksanaan ?? null,
    waktuMulai: project?.waktuMulai ?? null,
    waktuSelesai: project?.waktuSelesai ?? null,
    lokasi: project?.lokasi ?? null,
    maxPeserta: project?.maxPeserta ?? null,
    isWaitlistEnabled: project?.isWaitlistEnabled ?? false,
    status: project?.status ?? "not_started",
    skpMode: (project?.skpMode as "auto" | "manual" | undefined) ?? "auto",
    skp: project?.skp ? Number(project.skp) : null,
    halfDaySkp: (project?.halfDaySkp as "2" | "4" | null) ?? "none",
    eventId: "",
    labelIds: project?.labels.map((label) => label.id) ?? [],
  };
}

export function ProjectManager({
  initialProjectList,
  labels,
  eventOptions,
}: {
  initialProjectList: ProjectListResult;
  labels: ProjectLabelRow[];
  eventOptions: EventOption[];
}) {
  const router = useRouter();
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [data, setData] = useState(initialProjectList);
  const [labelList, setLabelList] = useState<ProjectLabelRow[]>(labels);
  const [editingProject, setEditingProject] = useState<ProjectListRow | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [labelManagerOpen, setLabelManagerOpen] = useState(false);
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [templates, setTemplates] = useState<ProjectTemplateRow[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [templateTitle, setTemplateTitle] = useState("");
  const [templateStartDate, setTemplateStartDate] = useState("");
  const [templateEndDate, setTemplateEndDate] = useState("");
  const [isPending, startTransition] = useTransition();
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: toFormValues(),
  });
  const labelIds = form.watch("labelIds");

  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, []);

  function fetchProjects(overrides: Partial<Filters & { page?: number }> = {}) {
    startTransition(async () => {
      const next = { ...filters, ...overrides };
      const result = await listProjects({
        search: next.search || undefined,
        type: next.type !== "all" ? next.type : undefined,
        status: next.status !== "all" ? next.status : undefined,
        labelId: next.labelId !== "all" ? next.labelId : undefined,
        sortBy: next.sortBy,
        page: overrides.page ?? 1,
      });
      setData(result);
      setFilters(next);
    });
  }

  function handleSearchChange(value: string) {
    setFilters((prev) => ({ ...prev, search: value }));
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      fetchProjects({ search: value, page: 1 });
    }, 300);
  }

  function resetFilters() {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    fetchProjects({ ...defaultFilters, page: 1 });
  }

  const hasActiveFilters =
    filters.search.trim() !== "" ||
    filters.type !== "all" ||
    filters.status !== "all" ||
    filters.labelId !== "all" ||
    filters.sortBy !== "updated_desc";

  function refreshLabels() {
    startTransition(async () => {
      const updated = await listLabels();
      setLabelList(updated);
      fetchProjects();
      router.refresh();
    });
  }

  function openCreate() {
    setEditingProject(null);
    form.reset(toFormValues());
    setDialogOpen(true);
  }

  function openFromTemplate() {
    setTemplateTitle("");
    setTemplateStartDate("");
    setTemplateEndDate("");
    setSelectedTemplateId("");
    startTransition(async () => {
      const tpls = await listProjectTemplates();
      setTemplates(tpls);
      setTemplateDialogOpen(true);
    });
  }

  function submitFromTemplate() {
    if (!selectedTemplateId || !templateTitle.trim()) {
      toast.error("Pilih template dan isi judul.");
      return;
    }
    startTransition(async () => {
      const result = await createProjectFromTemplate(selectedTemplateId, {
        title: templateTitle.trim(),
        startDate: templateStartDate || undefined,
        endDate: templateEndDate || undefined,
      });
      if (result.ok) {
        toast.success("Project berhasil dibuat dari template.");
        setTemplateDialogOpen(false);
        fetchProjects();
      } else {
        toast.error(result.error);
      }
    });
  }

  function openEdit(project: ProjectListRow) {
    setEditingProject(project);
    form.reset(toFormValues(project));
    setDialogOpen(true);
  }

  function toggleLabel(labelId: string) {
    const current = form.getValues("labelIds") ?? [];
    form.setValue(
      "labelIds",
      current.includes(labelId)
        ? current.filter((item) => item !== labelId)
        : [...current, labelId],
    );
  }

  function submit(values: FormValues) {
    startTransition(async () => {
      const payload = {
        ...values,
        labelIds: values.labelIds ?? [],
        description: values.description || null,
        startDate: values.startDate || null,
        endDate: values.endDate || null,
        priceMember: values.priceMember ?? null,
        priceNonMember: values.priceNonMember ?? null,
        tipePelaksanaan: values.tipePelaksanaan || null,
        waktuMulai: values.waktuMulai || null,
        waktuSelesai: values.waktuSelesai || null,
        lokasi: values.lokasi || null,
        maxPeserta: values.maxPeserta ?? null,
        isWaitlistEnabled: values.isWaitlistEnabled ?? false,
        skp: values.skp ?? null,
        halfDaySkp: values.halfDaySkp === "none" ? null : values.halfDaySkp,
        eventId: values.eventId ? Number(values.eventId) : null,
      };

      const result = editingProject
        ? await updateProject(editingProject.id, payload)
        : await createProject(payload);

      if (result.ok) {
        toast.success(editingProject ? "Project berhasil diperbarui." : "Project berhasil dibuat.");
        setDialogOpen(false);
        fetchProjects();
      } else {
        toast.error(result.error);
      }
    });
  }

  function remove(project: ProjectListRow) {
    if (!window.confirm(`Hapus project "${project.title}"?`)) return;
    startTransition(async () => {
      const result = await deleteProject(project.id);
      if (result.ok) {
        toast.success("Project berhasil dihapus.");
        fetchProjects();
      } else {
        toast.error(result.error);
      }
    });
  }

  function dup(project: ProjectListRow) {
    if (!window.confirm(`Duplikat project "${project.title}"?`)) return;
    startTransition(async () => {
      const result = await duplicateProject(project.id);
      if (result.ok) {
        toast.success("Project berhasil diduplikat.");
        fetchProjects();
      } else {
        toast.error(result.error);
      }
    });
  }

  const hasProjects = data.rows.length > 0;
  const selectedLabels = useMemo(
    () => new Set(labelIds ?? []),
    [labelIds],
  );

  const counts = data.statusCounts;
  const kpiCards: Array<{
    key: ProjectStatus | "all";
    label: string;
    value: number;
    icon: typeof FolderKanban;
    tone: string;
  }> = [
    {
      key: "all",
      label: "Total Project",
      value: counts.all,
      icon: FolderKanban,
      tone: "text-primary bg-primary/10",
    },
    {
      key: "in_progress",
      label: "Sedang Berjalan",
      value: counts.in_progress,
      icon: PlayCircle,
      tone: "text-blue-600 bg-blue-500/10 dark:text-blue-400",
    },
    {
      key: "not_started",
      label: "Belum Mulai",
      value: counts.not_started,
      icon: Clock,
      tone: "text-slate-600 bg-slate-500/10 dark:text-slate-300",
    },
    {
      key: "completed",
      label: "Selesai",
      value: counts.completed,
      icon: CheckCircle2,
      tone: "text-emerald-600 bg-emerald-500/10 dark:text-emerald-400",
    },
  ];

  const statusTabs: Array<{ value: ProjectStatus | "all"; label: string; count: number }> = [
    { value: "all", label: "Semua", count: counts.all },
    ...PROJECT_STATUSES.map((status) => ({
      value: status,
      label: statusLabel(status),
      count: counts[status],
    })),
  ];

  function renderActionMenu(project: ProjectListRow) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Aksi untuk ${project.title}`}
          >
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem asChild>
            <Link href={`/projects/${project.id}`} className="flex items-center gap-2">
              <Eye className="h-4 w-4" />
              Buka Detail
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openEdit(project)} className="gap-2">
            <Pencil className="h-4 w-4" />
            Edit Project
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => dup(project)} className="gap-2">
            <Copy className="h-4 w-4" />
            Duplikat
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => remove(project)}
            className="gap-2"
          >
            <Trash2 className="h-4 w-4" />
            Hapus
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const isActive = filters.status === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => fetchProjects({ status: card.key, page: 1 })}
              className={cn(
                "flex items-center justify-between rounded-xl border bg-card p-3.5 text-left shadow-sm transition-all hover:border-primary/40 hover:bg-accent/30",
                isActive ? "border-primary ring-1 ring-primary/30" : "border-border/60",
              )}
            >
              <div>
                <p className="text-xs font-medium text-muted-foreground">{card.label}</p>
                <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  {card.value}
                </p>
              </div>
              <div className={cn("flex h-10 w-10 items-center justify-center rounded-lg", card.tone)}>
                <Icon className="h-5 w-5" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Status Tabs + Primary Actions */}
      <div className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {statusTabs.map((tab) => {
              const active = filters.status === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => fetchProjects({ status: tab.value, page: 1 })}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] leading-none",
                      active
                        ? "bg-primary-foreground/20 text-primary-foreground"
                        : "bg-background text-muted-foreground",
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-border/60 bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                title="Tampilan Tabel"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  viewMode === "table"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <List className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Tabel</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                title="Tampilan Kartu"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  viewMode === "grid"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Kartu</span>
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLabelManagerOpen(true)}
            >
              <Tag className="h-4 w-4" />
              Kelola Label
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={openFromTemplate}>
              <Copy className="h-4 w-4" />
              From Template
            </Button>
            <Button type="button" size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              New Project
            </Button>
          </div>
        </div>

        {/* Search, Filter & Sort Row */}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[1fr_180px_180px_190px_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9 pr-8"
              placeholder="Cari judul project..."
              value={filters.search}
              onChange={(event) => handleSearchChange(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && fetchProjects({ page: 1 })}
            />
            {filters.search ? (
              <button
                type="button"
                onClick={() => handleSearchChange("")}
                aria-label="Hapus pencarian"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <Select
            value={filters.type}
            onValueChange={(value) => fetchProjects({ type: value as Filters["type"], page: 1 })}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Semua tipe" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua tipe</SelectItem>
              {PROJECT_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {PROJECT_TYPE_LABELS[type]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={filters.labelId}
            onValueChange={(value) => fetchProjects({ labelId: value, page: 1 })}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Semua label" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua label</SelectItem>
              {labelList.map((label) => (
                <SelectItem key={label.id} value={label.id}>
                  {label.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={filters.sortBy}
            onValueChange={(value) => fetchProjects({ sortBy: value as ProjectSortBy, page: 1 })}
          >
            <SelectTrigger className="w-full">
              <div className="flex items-center gap-1.5 truncate">
                <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <SelectValue placeholder="Urutkan" />
              </div>
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {hasActiveFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="h-9 text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </Button>
          ) : null}
        </div>
      </div>

      {/* Content Area */}
      {viewMode === "table" ? (
        <div
          className={cn(
            "overflow-hidden rounded-xl border border-border/60 bg-card shadow-sm transition-opacity",
            isPending && "opacity-70",
          )}
        >
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/30 hover:bg-muted/30">
                <TableHead className="w-[44%]">Project</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Jadwal</TableHead>
                <TableHead>Progress</TableHead>
                <TableHead className="text-center">Tim</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((project) => {
                const visibleLabels = project.labels.slice(0, 3);
                const extraLabels = project.labels.length - visibleLabels.length;
                return (
                  <TableRow
                    key={project.id}
                    className="group transition-colors hover:bg-muted/30"
                  >
                    <TableCell className="whitespace-normal py-3.5">
                      <div className="space-y-1.5">
                        <Link
                          href={`/projects/${project.id}`}
                          className="block font-medium leading-snug text-foreground transition-colors hover:text-primary hover:underline"
                        >
                          {project.title}
                        </Link>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant="secondary"
                            className="h-5 px-1.5 text-[11px] font-normal"
                          >
                            {PROJECT_TYPE_LABELS[project.type]}
                          </Badge>
                          {project.skp ? (
                            <Badge
                              variant="outline"
                              className="h-5 gap-1 px-1.5 text-[11px] font-normal text-muted-foreground"
                            >
                              <Award className="h-3 w-3 text-amber-500" />
                              {formatSKP(project.skp)}
                            </Badge>
                          ) : null}
                          {project.tipePelaksanaan ? (
                            <Badge
                              variant="outline"
                              className="h-5 px-1.5 text-[11px] font-normal capitalize text-muted-foreground"
                            >
                              {project.tipePelaksanaan}
                            </Badge>
                          ) : null}
                          {visibleLabels.map((label) => (
                            <Badge
                              key={label.id}
                              variant="outline"
                              className="h-5 px-1.5 text-[11px]"
                              style={{ borderColor: label.color, color: label.color }}
                            >
                              {label.name}
                            </Badge>
                          ))}
                          {extraLabels > 0 ? (
                            <span className="text-[11px] text-muted-foreground">
                              +{extraLabels}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={statusClass(project.status)}>
                        {statusLabel(project.status)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                        <span>{formatProjectDateRange(project.startDate, project.endDate)}</span>
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              project.progress >= 100
                                ? "bg-emerald-500"
                                : project.progress > 0
                                  ? "bg-primary"
                                  : "bg-muted-foreground/30",
                            )}
                            style={{ width: `${project.progress}%` }}
                          />
                        </div>
                        <span className="w-8 text-xs tabular-nums text-muted-foreground">
                          {project.progress}%
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-center">
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Users className="h-3.5 w-3.5" />
                        {project.memberCount}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          asChild
                          variant="ghost"
                          size="icon-sm"
                          title="Buka Detail"
                        >
                          <Link href={`/projects/${project.id}`}>
                            <Eye className="h-4 w-4" />
                          </Link>
                        </Button>
                        {renderActionMenu(project)}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {!hasProjects ? (
            <div className="p-4">
              <EmptyText
                icon={FolderOpen}
                title="Tidak ada project"
                text="Belum ada project yang cocok dengan filter saat ini. Ubah filter atau buat project baru untuk mulai mengelola pekerjaan."
                action={
                  <div className="flex gap-2">
                    {hasActiveFilters ? (
                      <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                        <RotateCcw className="h-4 w-4" />
                        Reset Filter
                      </Button>
                    ) : null}
                    <Button type="button" size="sm" onClick={openCreate}>
                      <Plus className="h-4 w-4" />
                      New Project
                    </Button>
                  </div>
                }
              />
            </div>
          ) : null}
        </div>
      ) : (
        <div className={cn("transition-opacity", isPending && "opacity-70")}>
          {hasProjects ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {data.rows.map((project) => (
                <div
                  key={project.id}
                  className="flex flex-col justify-between rounded-xl border border-border/60 bg-card p-4 shadow-sm transition-all hover:border-primary/40 hover:shadow-md"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary" className="text-[11px] font-normal">
                          {PROJECT_TYPE_LABELS[project.type]}
                        </Badge>
                        <Badge variant="outline" className={statusClass(project.status)}>
                          {statusLabel(project.status)}
                        </Badge>
                      </div>
                      {renderActionMenu(project)}
                    </div>

                    <div>
                      <Link
                        href={`/projects/${project.id}`}
                        className="line-clamp-2 font-semibold leading-snug text-foreground hover:text-primary hover:underline"
                      >
                        {project.title}
                      </Link>
                      {project.labels.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {project.labels.slice(0, 3).map((label) => (
                            <Badge
                              key={label.id}
                              variant="outline"
                              className="h-5 px-1.5 text-[11px]"
                              style={{ borderColor: label.color, color: label.color }}
                            >
                              {label.name}
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-4 space-y-3 border-t border-border/50 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarDays className="h-3.5 w-3.5" />
                        {formatProjectDateRange(project.startDate, project.endDate)}
                      </span>
                      <div className="flex items-center gap-3">
                        {project.skp ? (
                          <span className="inline-flex items-center gap-1 font-medium text-foreground">
                            <Award className="h-3.5 w-3.5 text-amber-500" />
                            {formatSKP(project.skp)}
                          </span>
                        ) : null}
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5" />
                          {project.memberCount}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            project.progress >= 100
                              ? "bg-emerald-500"
                              : project.progress > 0
                                ? "bg-primary"
                                : "bg-muted-foreground/30",
                          )}
                          style={{ width: `${project.progress}%` }}
                        />
                      </div>
                      <span className="text-xs font-medium tabular-nums text-muted-foreground">
                        {project.progress}%
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-border/60 bg-card p-6 shadow-sm">
              <EmptyText
                icon={FolderOpen}
                title="Tidak ada project"
                text="Belum ada project yang cocok dengan filter saat ini. Ubah filter atau buat project baru untuk mulai mengelola pekerjaan."
                action={
                  <Button type="button" size="sm" onClick={openCreate}>
                    <Plus className="h-4 w-4" />
                    New Project
                  </Button>
                }
              />
            </div>
          )}
        </div>
      )}

      {data.totalPages > 1 ? (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            Halaman {data.page} dari {data.totalPages} ({data.total} total)
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={data.page <= 1 || isPending}
              onClick={() => fetchProjects({ page: data.page - 1 })}
            >
              Sebelumnya
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={data.page >= data.totalPages || isPending}
              onClick={() => fetchProjects({ page: data.page + 1 })}
            >
              Berikutnya
            </Button>
          </div>
        </div>
      ) : null}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {editingProject ? "Edit Project" : "New Project"}
            </DialogTitle>
          </DialogHeader>
          <form className="space-y-5" onSubmit={form.handleSubmit(submit)}>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Judul</Label>
                <Input {...form.register("title")} />
                <FormError message={form.formState.errors.title?.message} />
              </div>
              <div className="space-y-2">
                <Label>Tipe</Label>
                <Select
                  value={form.watch("type")}
                  onValueChange={(value) => form.setValue("type", value as ProjectType)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROJECT_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {PROJECT_TYPE_LABELS[type]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Deskripsi</Label>
              <HtmlEditor
                value={form.watch("description") ?? ""}
                onChange={(value) => form.setValue("description", value)}
                placeholder="Tulis deskripsi project..."
                minHeight={170}
              />
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label>Mulai</Label>
                <Input type="date" {...form.register("startDate")} />
              </div>
              <div className="space-y-2">
                <Label>Selesai</Label>
                <Input type="date" {...form.register("endDate")} />
                <FormError message={form.formState.errors.endDate?.message} />
              </div>
              <div className="space-y-2">
                <Label>Harga Anggota</Label>
                <Input type="number" min={0} {...form.register("priceMember")} />
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label>Harga Non-Anggota</Label>
                <Input type="number" min={0} {...form.register("priceNonMember")} />
              </div>
              <div className="space-y-2">
                <Label>Tipe Pelaksanaan</Label>
                <Select
                  value={form.watch("tipePelaksanaan") ?? "none"}
                  onValueChange={(value) =>
                    form.setValue("tipePelaksanaan", value === "none" ? null : value)
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Pilih tipe" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Tidak dipilih</SelectItem>
                    {TIPE_PELAKSANAAN.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t.charAt(0).toUpperCase() + t.slice(1)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label>Waktu Mulai</Label>
                <Input type="time" {...form.register("waktuMulai")} />
              </div>
              <div className="space-y-2">
                <Label>Waktu Selesai</Label>
                <Input type="time" {...form.register("waktuSelesai")} />
              </div>
              <div className="space-y-2">
                <Label>Lokasi</Label>
                <Input {...form.register("lokasi")} placeholder="Venue / ruang / link Zoom" />
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label>Kapasitas Maks</Label>
                <Input type="number" min={1} {...form.register("maxPeserta")} placeholder="Kosong = tidak terbatas" />
              </div>
              <div className="flex items-end gap-2">
                <div className="flex items-center gap-2 pb-2">
                  <input
                    type="checkbox"
                    id="isWaitlistEnabled"
                    checked={form.watch("isWaitlistEnabled") ?? false}
                    onChange={(e) => form.setValue("isWaitlistEnabled", e.target.checked)}
                    className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                  />
                  <Label htmlFor="isWaitlistEnabled" className="cursor-pointer text-sm font-normal">
                    Aktifkan Waiting List
                  </Label>
                </div>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-4">
              <div className="space-y-2">
                <Label>Status</Label>
                <Select
                  value={form.watch("status")}
                  onValueChange={(value) =>
                    form.setValue("status", value as ProjectStatus)
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROJECT_STATUSES.map((status) => (
                      <SelectItem key={status} value={status}>
                        {statusLabel(status)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Mode SKP</Label>
                <Select
                  value={form.watch("skpMode")}
                  onValueChange={(value) =>
                    form.setValue("skpMode", value as "auto" | "manual")
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Otomatis</SelectItem>
                    <SelectItem value="manual">Manual</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>SKP Manual</Label>
                <Input
                  type="number"
                  min={0}
                  disabled={form.watch("skpMode") === "auto"}
                  {...form.register("skp")}
                />
              </div>
              <div className="space-y-2">
                <Label>Setengah Hari</Label>
                <Select
                  value={form.watch("halfDaySkp")}
                  onValueChange={(value) =>
                    form.setValue("halfDaySkp", value as "none" | "2" | "4")
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Tidak</SelectItem>
                    <SelectItem value="2">2 SKP</SelectItem>
                    <SelectItem value="4">4 SKP</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Link Event</Label>
              <Select
                value={form.watch("eventId") || "none"}
                onValueChange={(value) =>
                  form.setValue("eventId", value === "none" ? "" : value)
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Opsional" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Tanpa event</SelectItem>
                  {eventOptions.map((event) => (
                    <SelectItem key={event.id} value={String(event.id)}>
                      {event.title} - {formatTanggal(event.date)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Label</Label>
              <div className="flex flex-wrap gap-2">
                {labelList.map((label) => {
                  const selected = selectedLabels.has(label.id);
                  return (
                    <button
                      key={label.id}
                      type="button"
                      onClick={() => toggleLabel(label.id)}
                      className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-muted"
                      style={{
                        borderColor: selected ? label.color : undefined,
                        color: selected ? label.color : undefined,
                      }}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: label.color }}
                      />
                      {label.name}
                      {label.group ? (
                        <span className="text-[10px] text-muted-foreground">({label.group})</span>
                      ) : null}
                    </button>
                  );
                })}
                {labelList.length === 0 ? (
                  <span className="text-sm text-muted-foreground">
                    Belum ada label.
                  </span>
                ) : null}
              </div>
              <LabelManager labels={labelList} onRefresh={refreshLabels} />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Simpan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buat dari Template</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Template</Label>
              <Select value={selectedTemplateId} onValueChange={setSelectedTemplateId}>
                <SelectTrigger>
                  <SelectValue placeholder="Pilih template" />
                </SelectTrigger>
                <SelectContent>
                  {templates.map((tpl) => (
                    <SelectItem key={tpl.id} value={tpl.id}>
                      {tpl.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {templates.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Belum ada template. Jadikan project sebagai template dari halaman detail project.
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label>Judul Project Baru</Label>
              <Input
                value={templateTitle}
                onChange={(e) => setTemplateTitle(e.target.value)}
                placeholder="Judul project baru"
              />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Mulai</Label>
                <Input
                  type="date"
                  value={templateStartDate}
                  onChange={(e) => setTemplateStartDate(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Selesai</Label>
                <Input
                  type="date"
                  value={templateEndDate}
                  onChange={(e) => setTemplateEndDate(e.target.value)}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setTemplateDialogOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isPending || !selectedTemplateId || !templateTitle.trim()}
              onClick={submitFromTemplate}
            >
              {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Buat Project
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={labelManagerOpen} onOpenChange={setLabelManagerOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Kelola Label Project</DialogTitle>
          </DialogHeader>
          <LabelManager labels={labelList} onRefresh={refreshLabels} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FormError({ message }: { message?: string }) {
  return message ? <p className="text-xs text-destructive">{message}</p> : null;
}
