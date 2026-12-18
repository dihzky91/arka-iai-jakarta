"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Award,
  Bookmark,
  Briefcase,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  ChevronRight,
  Copy,
  Download,
  History,
  LayoutDashboard,
  MapPin,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  Pencil,
  StickyNote,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatSKP } from "@/lib/skp-calculator";
import { formatTanggal } from "@/lib/utils";
import {
  PROJECT_TYPE_LABELS,
  type ProjectStatus,
  type ProjectTaskStatus,
} from "@/lib/project-constants";
import {
  deleteProject,
  duplicateProject,
  getBrevetSummaryByProject,
  getHonorariumSummaryByProject,
  getInvoicesByProject,
  getProjectCertificateInfo,
  getProjectFinancialSummary,
  getProjectMembers,
  getProjectTimesheetSummary,
  listComments,
  listProjectActivity,
  listProjectBudgetItems,
  listProjectExpenses,
  listProjectFiles,
  listProjectMilestones,
  listProjectNotes,
  listProjectSpeakers,
  listProjectTasks,
  listProjectTimesheets,
  toggleProjectTemplate,
  updateProjectStatus,
  type BrevetSummary,
  type HonorariumSummary,
  type InvoiceKuitansiSummary,
  type ProjectActivityRow,
  type ProjectBudgetItemRow,
  type ProjectCertificateInfo,
  type ProjectCommentRow,
  type ProjectDetailRow,
  type ProjectExpenseRow,
  type ProjectFileRow,
  type ProjectFinancialSummary,
  type ProjectMemberRow,
  type ProjectMilestoneRow,
  type ProjectNoteRow,
  type ProjectSpeakerRow,
  type ProjectTaskRow,
  type ProjectTimesheetRow,
  type ProjectTimesheetSummary,
} from "@/server/actions/projects";
import { TaskSection } from "@/components/projects/TaskSection";
import { MilestoneSection } from "@/components/projects/MilestoneSection";
import { NoteSection } from "@/components/projects/NoteSection";
import { canContribute, canManage, statusLabel } from "@/lib/project-display-utils";
import { Overview } from "./ProjectOverviewSection";
import { AnnouncementQuickActions } from "./AnnouncementQuickActions";
import { CommentSection } from "./CommentSection";
import { FileSection } from "./FileSection";
import { MemberSection } from "./MemberSection";
import { SpeakerPanel } from "./SpeakerPanel";
import { ExpensePanel } from "./FinancePanel";
import { TimesheetPanel } from "./TimesheetPanel";
import { ActivityLog } from "./ActivityLog";
import { ProjectEditDialog } from "./ProjectEditDialog";
import { ProjectLabelPicker } from "./ProjectLabelPicker";

function statusStyles(status: ProjectStatus) {
  const styles: Record<ProjectStatus, { dot: string; badge: string }> = {
    not_started: {
      dot: "bg-slate-400",
      badge: "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-300",
    },
    in_progress: {
      dot: "bg-blue-500",
      badge: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/30 dark:text-blue-300",
    },
    on_hold: {
      dot: "bg-amber-500",
      badge: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-300",
    },
    completed: {
      dot: "bg-emerald-500",
      badge: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-300",
    },
    cancelled: {
      dot: "bg-rose-500",
      badge: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/30 dark:text-rose-300",
    },
  };
  return styles[status];
}

function computeCountdownBadge(
  startDate: string | null,
  endDate: string | null,
  status: ProjectStatus,
): { label: string; className: string } | null {
  if (!startDate || status === "completed" || status === "cancelled") return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const parseUtc = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return null;
    return Date.UTC(y, m - 1, d);
  };
  const startUtc = parseUtc(startDate);
  const endUtc = parseUtc(endDate ?? startDate);
  if (startUtc === null || endUtc === null) return null;

  const dayMs = 24 * 60 * 60 * 1000;
  const daysToStart = Math.round((startUtc - todayUtc) / dayMs);
  const daysToEnd = Math.round((endUtc - todayUtc) / dayMs);

  if (daysToStart > 0) {
    const urgent = daysToStart <= 7;
    return {
      label: daysToStart === 1 ? "Besok (H-1)" : `H-${daysToStart}`,
      className: urgent
        ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-300"
        : "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/30 dark:text-sky-300",
    };
  }
  if (daysToEnd >= 0) {
    return {
      label: "Hari ini / Berlangsung",
      className:
        "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-300",
    };
  }
  return null;
}

function TabSkeleton() {
  return (
    <div className="space-y-4 rounded-xl border border-border/60 bg-card p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-8 w-28" />
      </div>
      <div className="space-y-2.5">
        <Skeleton className="h-12 w-full rounded-lg" />
        <Skeleton className="h-12 w-full rounded-lg" />
        <Skeleton className="h-12 w-3/4 rounded-lg" />
      </div>
    </div>
  );
}

export function ProjectDetail({
  project,
  currentUserId,
  initialMembers,
  initialComments,
  initialFiles,
  initialActivity,
  initialTasks,
  initialMilestones,
  initialNotes = [],
  initialSpeakers = [],
  initialBudgetItems = [],
  initialExpenses = [],
  initialFinancialSummary,
  initialTimesheets = [],
  initialTimesheetSummary,
  initialBrevetSummary,
  initialHonorariumSummary,
  initialInvoiceKuitansiSummary,
  initialCertificateInfo,
  initialPplSummary,
  initialLoadedTabs = ["overview", "members", "activity"],
  defaultTab = "overview",
  canDuplicate = false,
}: {
  canDuplicate?: boolean;
  project: ProjectDetailRow;
  currentUserId: string;
  initialMembers: ProjectMemberRow[];
  initialComments: ProjectCommentRow[];
  initialFiles: ProjectFileRow[];
  initialActivity: ProjectActivityRow[];
  initialTasks: ProjectTaskRow[];
  initialMilestones: ProjectMilestoneRow[];
  initialNotes?: ProjectNoteRow[];
  initialSpeakers?: ProjectSpeakerRow[];
  initialBudgetItems?: ProjectBudgetItemRow[];
  initialExpenses?: ProjectExpenseRow[];
  initialFinancialSummary: ProjectFinancialSummary;
  initialTimesheets?: ProjectTimesheetRow[];
  initialTimesheetSummary: ProjectTimesheetSummary;
  initialBrevetSummary?: BrevetSummary | null;
  initialHonorariumSummary?: HonorariumSummary | null;
  initialInvoiceKuitansiSummary?: InvoiceKuitansiSummary;
  initialCertificateInfo?: ProjectCertificateInfo | null;
  initialPplSummary?: {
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
  initialLoadedTabs?: string[];
  defaultTab?: string;
}) {
  const router = useRouter();
  const [projectState, setProjectState] = useState<ProjectDetailRow>(project);
  const [status, setStatus] = useState(project.status);
  const [isTemplate, setIsTemplate] = useState(project.isTemplate);
  const [members, setMembers] = useState(initialMembers);
  const [comments, setComments] = useState(initialComments);
  const [files, setFiles] = useState(initialFiles);
  const [activity, setActivity] = useState(initialActivity);
  const [tasks, setTasks] = useState(initialTasks);
  const [milestones, setMilestones] = useState(initialMilestones);
  const [notes, setNotes] = useState(initialNotes);
  const [speakers, setSpeakers] = useState(initialSpeakers);
  const [budgetItems, setBudgetItems] = useState(initialBudgetItems);
  const [expenses, setExpenses] = useState(initialExpenses);
  const [financialSummary, setFinancialSummary] = useState(initialFinancialSummary);
  const [timesheets, setTimesheets] = useState(initialTimesheets);
  const [timesheetSummary, setTimesheetSummary] = useState(initialTimesheetSummary);
  const [brevetSummary, setBrevetSummary] = useState<BrevetSummary | null | undefined>(initialBrevetSummary);
  const [honorariumSummary, setHonorariumSummary] = useState<HonorariumSummary | null | undefined>(initialHonorariumSummary);
  const [invoiceKuitansiSummary, setInvoiceKuitansiSummary] = useState<InvoiceKuitansiSummary | undefined>(initialInvoiceKuitansiSummary);
  const [certificateInfo, setCertificateInfo] = useState<ProjectCertificateInfo | null | undefined>(initialCertificateInfo);

  const [activeTab, setActiveTab] = useState(defaultTab);
  const [loadedTabs, setLoadedTabs] = useState<Set<string>>(() => new Set(initialLoadedTabs));
  const [loadingTab, setLoadingTab] = useState<string | null>(null);
  const [taskStatusFilter, setTaskStatusFilter] = useState<"all" | ProjectTaskStatus>("all");

  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [duplicateDialogOpen, setDuplicateDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [isHeaderSticky, setIsHeaderSticky] = useState(false);
  const [isPending, startTransition] = useTransition();

  const headerRef = useRef<HTMLDivElement>(null);
  const role = projectState.currentUserProjectRole;
  const userCanManage = canManage(role);
  const userCanContribute = canContribute(role);
  const userCanDelete = role === "owner" || role === "admin";

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry) setIsHeaderSticky(!entry.isIntersecting);
      },
      { threshold: 0, rootMargin: "-16px 0px 0px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const ensureTabLoaded = useCallback(
    async (tabValue: string) => {
      if (loadedTabs.has(tabValue)) return;
      setLoadingTab(tabValue);
      try {
        if (tabValue === "tasks") {
          const nextMilestones = await listProjectMilestones(projectState.id);
          setMilestones(nextMilestones);
        } else if (tabValue === "notes") {
          const nextNotes = await listProjectNotes(projectState.id);
          setNotes(nextNotes);
        } else if (tabValue === "comments") {
          const nextComments = await listComments(projectState.id);
          setComments(nextComments);
        } else if (tabValue === "files") {
          const nextFiles = await listProjectFiles(projectState.id);
          setFiles(nextFiles);
        } else if (tabValue === "admin") {
          const [nextBudgetItems, nextExpenses, nextTimesheets, nextTimesheetSummary] =
            await Promise.all([
              listProjectBudgetItems(projectState.id),
              listProjectExpenses(projectState.id),
              listProjectTimesheets(projectState.id),
              getProjectTimesheetSummary(projectState.id),
            ]);
          setBudgetItems(nextBudgetItems);
          setExpenses(nextExpenses);
          setTimesheets(nextTimesheets);
          setTimesheetSummary(nextTimesheetSummary);
        }
        setLoadedTabs((prev) => new Set(prev).add(tabValue));
      } catch {
        toast.error("Gagal memuat data tab.");
      } finally {
        setLoadingTab((curr) => (curr === tabValue ? null : curr));
      }
    },
    [loadedTabs, projectState.id],
  );

  const handleTabChange = useCallback(
    (nextTab: string) => {
      setActiveTab(nextTab);
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        if (nextTab === "overview") {
          url.searchParams.delete("tab");
        } else {
          url.searchParams.set("tab", nextTab);
        }
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
      void ensureTabLoaded(nextTab);
    },
    [ensureTabLoaded],
  );

  function openTasksWithFilter(filter: "all" | ProjectTaskStatus) {
    setTaskStatusFilter(filter);
    handleTabChange("tasks");
  }

  function refreshActivity() {
    startTransition(async () => {
      const nextActivity = await listProjectActivity(projectState.id);
      setActivity(nextActivity);
    });
  }

  function refreshTasks() {
    startTransition(async () => {
      const [nextTasks, nextMilestones, nextActivity] = await Promise.all([
        listProjectTasks(projectState.id),
        loadedTabs.has("tasks")
          ? listProjectMilestones(projectState.id)
          : Promise.resolve(milestones),
        listProjectActivity(projectState.id),
      ]);
      setTasks(nextTasks);
      setMilestones(nextMilestones);
      setActivity(nextActivity);
    });
  }

  function handleOptimisticToggleTask(taskId: string, nextStatus: ProjectTaskStatus) {
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status: nextStatus } : t)),
    );
  }

  function refreshNotes() {
    startTransition(async () => {
      const [nextNotes, nextActivity] = await Promise.all([
        listProjectNotes(projectState.id),
        listProjectActivity(projectState.id),
      ]);
      setNotes(nextNotes);
      setActivity(nextActivity);
    });
  }

  function refreshComments() {
    startTransition(async () => {
      const [nextComments, nextActivity] = await Promise.all([
        listComments(projectState.id),
        listProjectActivity(projectState.id),
      ]);
      setComments(nextComments);
      setActivity(nextActivity);
    });
  }

  function refreshFiles() {
    startTransition(async () => {
      const [nextFiles, nextActivity] = await Promise.all([
        listProjectFiles(projectState.id),
        listProjectActivity(projectState.id),
      ]);
      setFiles(nextFiles);
      setActivity(nextActivity);
    });
  }

  function refreshMembers() {
    startTransition(async () => {
      const [nextMembers, nextActivity] = await Promise.all([
        getProjectMembers(projectState.id),
        listProjectActivity(projectState.id),
      ]);
      setMembers(nextMembers);
      setActivity(nextActivity);
    });
  }

  function refreshAdmin() {
    startTransition(async () => {
      const [
        nextSpeakers,
        nextBudgetItems,
        nextExpenses,
        nextFinancialSummary,
        nextTimesheets,
        nextTimesheetSummary,
        nextActivity,
      ] = await Promise.all([
        listProjectSpeakers(projectState.id),
        listProjectBudgetItems(projectState.id),
        listProjectExpenses(projectState.id),
        getProjectFinancialSummary(projectState.id),
        listProjectTimesheets(projectState.id),
        getProjectTimesheetSummary(projectState.id),
        listProjectActivity(projectState.id),
      ]);
      setSpeakers(nextSpeakers);
      setBudgetItems(nextBudgetItems);
      setExpenses(nextExpenses);
      setFinancialSummary(nextFinancialSummary);
      setTimesheets(nextTimesheets);
      setTimesheetSummary(nextTimesheetSummary);
      setActivity(nextActivity);
    });
  }

  function refreshAll() {
    startTransition(async () => {
      const [
        nextMembers,
        nextActivity,
        nextTasks,
        nextSpeakers,
        nextFinancialSummary,
        nextBrevet,
        nextHonorarium,
        nextInvoiceKuitansi,
        nextCertificate,
      ] = await Promise.all([
        getProjectMembers(projectState.id),
        listProjectActivity(projectState.id),
        listProjectTasks(projectState.id),
        listProjectSpeakers(projectState.id),
        getProjectFinancialSummary(projectState.id),
        projectState.kelasUjianId
          ? getBrevetSummaryByProject(projectState.id)
          : Promise.resolve(null),
        getHonorariumSummaryByProject(projectState.id).catch(() => null),
        getInvoicesByProject(projectState.id),
        getProjectCertificateInfo(projectState.id).catch(() => null),
      ]);
      setMembers(nextMembers);
      setActivity(nextActivity);
      setTasks(nextTasks);
      setSpeakers(nextSpeakers);
      setFinancialSummary(nextFinancialSummary);
      setBrevetSummary(nextBrevet);
      setHonorariumSummary(nextHonorarium);
      setInvoiceKuitansiSummary(nextInvoiceKuitansi);
      setCertificateInfo(nextCertificate);
    });
  }

  function changeStatus(next: ProjectStatus) {
    const previous = status;
    setStatus(next);
    startTransition(async () => {
      const result = await updateProjectStatus(projectState.id, next);
      if (result.ok) {
        setProjectState((prev) => ({ ...prev, status: next }));
        toast.success("Status project berhasil diperbarui.");
        refreshActivity();
      } else {
        setStatus(previous);
        toast.error(result.error);
      }
    });
  }

  function confirmDuplicate() {
    setDuplicateDialogOpen(false);
    startTransition(async () => {
      const result = await duplicateProject(projectState.id);
      if (result.ok) {
        toast.success("Project berhasil diduplikat.");
        router.push(`/projects/${result.data.id}`);
      } else {
        toast.error(result.error);
      }
    });
  }

  function confirmDeleteProject() {
    setDeleteDialogOpen(false);
    startTransition(async () => {
      const result = await deleteProject(projectState.id);
      if (result.ok) {
        toast.success("Project berhasil dihapus.");
        router.push("/projects");
      } else {
        toast.error(result.error);
      }
    });
  }

  function handleToggleTemplate() {
    startTransition(async () => {
      const result = await toggleProjectTemplate(projectState.id);
      if (result.ok) {
        toast.success(
          isTemplate
            ? "Template berhasil dinonaktifkan."
            : "Project berhasil dijadikan template.",
        );
        setIsTemplate(!isTemplate);
        refreshActivity();
      } else {
        toast.error(result.error);
      }
    });
  }

  const todoCount = tasks.filter((t) => t.status === "todo").length;
  const inProgressCount = tasks.filter((t) => t.status === "in_progress").length;
  const doneCount = tasks.filter((t) => t.status === "done").length;
  const computedProgress =
    tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : projectState.progress;
  const currentStatusStyle = statusStyles(status);
  const countdownBadge = useMemo(
    () => computeCountdownBadge(projectState.startDate, projectState.endDate, status),
    [projectState.startDate, projectState.endDate, status],
  );

  const commentCount = loadedTabs.has("comments") ? comments.length : projectState.commentCount;
  const fileCount = loadedTabs.has("files") ? files.length : projectState.fileCount;

  const tabItems = [
    { value: "overview", icon: LayoutDashboard, label: "Ringkasan", count: null },
    { value: "tasks", icon: CheckSquare, label: "Tugas", count: tasks.length },
    { value: "notes", icon: StickyNote, label: "Catatan", count: loadedTabs.has("notes") ? notes.length : null },
    { value: "admin", icon: Briefcase, label: "Operasional", count: null },
    { value: "comments", icon: MessageSquare, label: "Diskusi", count: commentCount },
    { value: "files", icon: Paperclip, label: "Berkas", count: fileCount },
    { value: "members", icon: Users, label: "Anggota", count: members.length },
    { value: "activity", icon: History, label: "Aktivitas", count: null },
  ];

  const financeCount = budgetItems.length + expenses.length;

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Link
          href="/projects"
          className="transition-colors hover:text-foreground"
        >
          Semua Project
        </Link>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate font-medium text-foreground">{projectState.title}</span>
      </nav>

      {/* Hero Header Card */}
      <div
        ref={headerRef}
        className="rounded-xl border border-border/60 bg-card p-5 shadow-sm"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="font-medium">
                {PROJECT_TYPE_LABELS[projectState.type] ?? projectState.type}
              </Badge>
              <Badge variant="outline" className={`gap-1.5 ${currentStatusStyle.badge}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${currentStatusStyle.dot}`} />
                {statusLabel(status)}
              </Badge>
              {countdownBadge ? (
                <Badge variant="outline" className={`gap-1 ${countdownBadge.className}`}>
                  <CalendarClock className="h-3 w-3" />
                  {countdownBadge.label}
                </Badge>
              ) : null}
              {isTemplate ? (
                <Badge variant="outline" className="gap-1 border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/70 dark:bg-violet-950/30 dark:text-violet-300">
                  <Bookmark className="h-3 w-3" />
                  Template
                </Badge>
              ) : null}
              <ProjectLabelPicker
                projectId={projectState.id}
                selectedLabels={projectState.labels}
                canManage={userCanManage}
                onLabelsUpdated={(nextLabels) => {
                  setProjectState((prev) => ({ ...prev, labels: nextLabels }));
                  refreshActivity();
                }}
              />
            </div>

            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {projectState.title}
            </h1>

            {/* Compact Metadata Line (non-redundant) */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground sm:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                {formatTanggal(projectState.startDate)} – {formatTanggal(projectState.endDate)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Award className="h-3.5 w-3.5 shrink-0" />
                {formatSKP(projectState.skp)}
              </span>
              {projectState.lokasi ? (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span className="max-w-xs truncate">{projectState.lokasi}</span>
                </span>
              ) : null}
            </div>
          </div>

          {/* Clean Hierarchical Action Bar */}
          <div className="flex flex-wrap items-center gap-2">
            {userCanManage ? (
              <Select value={status} onValueChange={(value) => changeStatus(value as ProjectStatus)}>
                <SelectTrigger className="h-9 w-40 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    ["not_started", "in_progress", "on_hold", "completed", "cancelled"] as ProjectStatus[]
                  ).map((item) => (
                    <SelectItem key={item} value={item}>
                      <span className="flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${statusStyles(item).dot}`} />
                        {statusLabel(item)}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            <AnnouncementQuickActions
              projectId={projectState.id}
              canManage={userCanManage}
              onComplete={refreshActivity}
              variant="dropdown"
            />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  className="h-9 w-9"
                  disabled={isPending}
                  aria-label="Aksi lainnya"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {userCanManage ? (
                  <>
                    <DropdownMenuItem onSelect={() => setEditDialogOpen(true)}>
                      <Pencil className="h-4 w-4" />
                      Edit Project
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                ) : null}
                <DropdownMenuItem asChild>
                  <Link href={`/api/projects/${projectState.id}/export`} target="_blank">
                    <Download className="h-4 w-4" />
                    Export PDF
                  </Link>
                </DropdownMenuItem>
                {userCanManage ? (
                  <>
                    <DropdownMenuSeparator />
                    {canDuplicate ? (
                      <DropdownMenuItem onSelect={() => setDuplicateDialogOpen(true)}>
                        <Copy className="h-4 w-4" />
                        Duplikat Project
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem onSelect={handleToggleTemplate}>
                      <Bookmark className="h-4 w-4" />
                      {isTemplate ? "Nonaktifkan Template" : "Jadikan Template"}
                    </DropdownMenuItem>
                  </>
                ) : null}
                {userCanDelete ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setDeleteDialogOpen(true)}
                    >
                      <Trash2 className="h-4 w-4" />
                      Hapus Project
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Unified Progress Strip (single source of truth) */}
        <div className="mt-4 flex flex-col gap-2 border-t border-border/50 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 items-center gap-3">
            <span className="min-w-10 text-sm font-semibold tabular-nums text-foreground">
              {computedProgress}%
            </span>
            <div className="h-2 max-w-md flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{ width: `${computedProgress}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => openTasksWithFilter("todo")}
              title="Lihat tugas berstatus Belum"
              className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 text-muted-foreground transition-colors hover:border-border hover:text-foreground"
            >
              <span className="font-semibold tabular-nums text-foreground">{todoCount}</span>
              Belum
            </button>
            <button
              type="button"
              onClick={() => openTasksWithFilter("in_progress")}
              title="Lihat tugas berstatus Berjalan"
              className="inline-flex items-center gap-1 rounded-md border border-blue-200/80 bg-blue-50/70 px-2 py-0.5 text-blue-700 transition-colors hover:bg-blue-50 dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-blue-300"
            >
              <span className="font-semibold tabular-nums">{inProgressCount}</span>
              Berjalan
            </button>
            <button
              type="button"
              onClick={() => openTasksWithFilter("done")}
              title="Lihat tugas berstatus Selesai"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200/80 bg-emerald-50/70 px-2 py-0.5 text-emerald-700 transition-colors hover:bg-emerald-50 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300"
            >
              <span className="font-semibold tabular-nums">{doneCount}</span>
              Selesai
            </button>
          </div>
        </div>
      </div>

      {/* Tabs with Sticky Context Bar */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
        <div className="sticky top-14 z-10 -mx-1 bg-background/95 px-1 pt-1 backdrop-blur supports-[backdrop-filter]:bg-background/85">
          {isHeaderSticky ? (
            <div className="mb-2 flex items-center justify-between gap-3 border-b border-border/40 pb-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-semibold text-foreground">
                  {projectState.title}
                </span>
                <Badge variant="outline" className={`shrink-0 gap-1 text-[11px] ${currentStatusStyle.badge}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${currentStatusStyle.dot}`} />
                  {statusLabel(status)}
                </Badge>
              </div>
              <span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">
                {computedProgress}% selesai
              </span>
            </div>
          ) : null}

          <TabsList
            variant="line"
            className="flex h-auto w-full justify-start gap-1 overflow-x-auto overflow-y-hidden border-b border-border/60 bg-transparent p-0"
          >
            {tabItems.map((tab) => {
              const Icon = tab.icon;
              return (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  className="flex-none items-center gap-1.5 whitespace-nowrap rounded-t-lg px-3 py-2 text-sm data-[state=active]:bg-primary/5 data-[state=active]:font-semibold data-[state=active]:text-primary"
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                  {tab.count !== null && tab.count > 0 ? (
                    <Badge
                      variant="secondary"
                      className="ml-0.5 h-5 min-w-5 rounded-full px-1.5 text-[11px] font-medium tabular-nums"
                    >
                      {tab.count}
                    </Badge>
                  ) : null}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>

        <TabsContent value="overview" className="mt-0">
          <Overview
            project={{ ...projectState, status }}
            tasks={tasks}
            activity={activity}
            members={members}
            files={files}
            speakers={speakers}
            financialSummary={financialSummary}
            brevetSummary={brevetSummary}
            honorariumSummary={honorariumSummary}
            invoiceKuitansiSummary={invoiceKuitansiSummary}
            certificateInfo={certificateInfo}
            pplSummary={initialPplSummary}
            canManage={userCanManage}
            canContribute={userCanContribute}
            currentUserId={currentUserId}
            projectId={projectState.id}
            onRefresh={refreshAll}
            onRefreshTasks={refreshTasks}
            onOptimisticToggleTask={handleOptimisticToggleTask}
            onNavigateTab={handleTabChange}
          />
        </TabsContent>

        <TabsContent value="tasks" className="mt-0">
          {loadingTab === "tasks" && !loadedTabs.has("tasks") ? (
            <TabSkeleton />
          ) : (
            <div className="space-y-4">
              <MilestoneSection
                projectId={projectState.id}
                milestones={milestones}
                canManage={userCanManage}
                onRefresh={refreshTasks}
                pending={isPending}
              />
              <TaskSection
                projectId={projectState.id}
                tasks={tasks}
                members={members}
                milestones={milestones}
                canManage={userCanManage}
                currentUserId={currentUserId}
                onRefresh={refreshTasks}
                pending={isPending}
                statusFilter={taskStatusFilter}
                onStatusFilterChange={setTaskStatusFilter}
                onOptimisticToggle={handleOptimisticToggleTask}
              />
            </div>
          )}
        </TabsContent>

        <TabsContent value="notes" className="mt-0">
          {loadingTab === "notes" && !loadedTabs.has("notes") ? (
            <TabSkeleton />
          ) : (
            <NoteSection
              projectId={projectState.id}
              notes={notes}
              canManage={userCanManage}
              onRefresh={refreshNotes}
              pending={isPending}
            />
          )}
        </TabsContent>

        <TabsContent value="admin" className="mt-0">
          {loadingTab === "admin" && !loadedTabs.has("admin") ? (
            <TabSkeleton />
          ) : (
            <Tabs defaultValue="speakers" className="space-y-4">
              <TabsList
                variant="line"
                className="flex h-auto w-full justify-start gap-1 overflow-x-auto overflow-y-hidden border-b border-border/60 bg-transparent p-0"
              >
                <TabsTrigger value="speakers" className="gap-1.5">
                  Narasumber
                  {speakers.length > 0 ? (
                    <Badge variant="secondary" className="h-5 min-w-5 rounded-full px-1.5 text-[11px]">
                      {speakers.length}
                    </Badge>
                  ) : null}
                </TabsTrigger>
                <TabsTrigger value="expenses" className="gap-1.5">
                  Keuangan
                  {financeCount > 0 ? (
                    <Badge variant="secondary" className="h-5 min-w-5 rounded-full px-1.5 text-[11px]">
                      {financeCount}
                    </Badge>
                  ) : null}
                </TabsTrigger>
                <TabsTrigger value="timesheets" className="gap-1.5">
                  Timesheet
                  {timesheets.length > 0 ? (
                    <Badge variant="secondary" className="h-5 min-w-5 rounded-full px-1.5 text-[11px]">
                      {timesheets.length}
                    </Badge>
                  ) : null}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="speakers">
                <SpeakerPanel
                  projectId={projectState.id}
                  members={members}
                  speakers={speakers}
                  canManage={userCanManage}
                  onRefresh={refreshAdmin}
                  pending={isPending}
                />
              </TabsContent>
              <TabsContent value="expenses">
                <ExpensePanel
                  projectId={projectState.id}
                  budgetItems={budgetItems}
                  expenses={expenses}
                  summary={financialSummary}
                  canManage={userCanManage}
                  onRefresh={refreshAdmin}
                  pending={isPending}
                />
              </TabsContent>
              <TabsContent value="timesheets">
                <TimesheetPanel
                  projectId={projectState.id}
                  timesheets={timesheets}
                  summary={timesheetSummary}
                  canManage={userCanManage}
                  canContribute={userCanContribute}
                  currentUserId={currentUserId}
                  onRefresh={refreshAdmin}
                  pending={isPending}
                />
              </TabsContent>
            </Tabs>
          )}
        </TabsContent>

        <TabsContent value="comments" className="mt-0">
          {loadingTab === "comments" && !loadedTabs.has("comments") ? (
            <TabSkeleton />
          ) : (
            <CommentSection
              projectId={projectState.id}
              comments={comments}
              members={members}
              currentUserId={currentUserId}
              canModerateComments={userCanManage}
              canComment={userCanContribute}
              onRefresh={refreshComments}
              pending={isPending}
            />
          )}
        </TabsContent>

        <TabsContent value="files" className="mt-0">
          {loadingTab === "files" && !loadedTabs.has("files") ? (
            <TabSkeleton />
          ) : (
            <FileSection
              projectId={projectState.id}
              files={files}
              canUpload={userCanContribute}
              onRefresh={refreshFiles}
              pending={isPending}
            />
          )}
        </TabsContent>

        <TabsContent value="members" className="mt-0">
          <MemberSection
            projectId={projectState.id}
            members={members}
            canManage={userCanManage}
            actorRole={role}
            onRefresh={refreshMembers}
            pending={isPending}
          />
        </TabsContent>

        <TabsContent value="activity" className="mt-0">
          <ActivityLog rows={activity} />
        </TabsContent>
      </Tabs>

      {/* Edit Project Dialog */}
      {userCanManage ? (
        <ProjectEditDialog
          project={{ ...projectState, status }}
          open={editDialogOpen}
          onOpenChange={setEditDialogOpen}
          onUpdated={(next) => {
            setProjectState(next);
            setStatus(next.status);
            refreshActivity();
          }}
        />
      ) : null}

      {/* Duplicate Confirmation Dialog */}
      <AlertDialog open={duplicateDialogOpen} onOpenChange={setDuplicateDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Duplikat Project?</AlertDialogTitle>
            <AlertDialogDescription>
              Salinan baru dari &ldquo;{projectState.title}&rdquo; akan dibuat beserta label, milestone, dan daftar tugasnya (status direset ke Belum Mulai).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDuplicate}>Duplikat</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Project Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Project Permanen?</AlertDialogTitle>
            <AlertDialogDescription>
              Project &ldquo;{projectState.title}&rdquo; beserta seluruh tugas, catatan, komentar, dan berkas di dalamnya akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteProject}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Hapus Project
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
