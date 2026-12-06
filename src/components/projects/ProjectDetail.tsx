"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  Award,
  Bookmark,
  Briefcase,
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
  StickyNote,
  Users,
} from "lucide-react";
import { toast } from "sonner";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatSKP } from "@/lib/skp-calculator";
import { formatTanggal } from "@/lib/utils";
import {
  PROJECT_TYPE_LABELS,
  type ProjectStatus,
} from "@/lib/project-constants";
import {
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
  defaultTab = "overview",
}: {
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
  defaultTab?: string;
}) {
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
  const [isHeaderSticky, setIsHeaderSticky] = useState(false);
  const [isPending, startTransition] = useTransition();

  const headerRef = useRef<HTMLDivElement>(null);
  const role = project.currentUserProjectRole;
  const userCanManage = canManage(role);
  const userCanContribute = canContribute(role);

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

  function refreshActivity() {
    startTransition(async () => {
      const nextActivity = await listProjectActivity(project.id);
      setActivity(nextActivity);
    });
  }

  function refreshTasks() {
    startTransition(async () => {
      const [nextTasks, nextMilestones, nextActivity] = await Promise.all([
        listProjectTasks(project.id),
        listProjectMilestones(project.id),
        listProjectActivity(project.id),
      ]);
      setTasks(nextTasks);
      setMilestones(nextMilestones);
      setActivity(nextActivity);
    });
  }

  function refreshNotes() {
    startTransition(async () => {
      const [nextNotes, nextActivity] = await Promise.all([
        listProjectNotes(project.id),
        listProjectActivity(project.id),
      ]);
      setNotes(nextNotes);
      setActivity(nextActivity);
    });
  }

  function refreshComments() {
    startTransition(async () => {
      const [nextComments, nextActivity] = await Promise.all([
        listComments(project.id),
        listProjectActivity(project.id),
      ]);
      setComments(nextComments);
      setActivity(nextActivity);
    });
  }

  function refreshFiles() {
    startTransition(async () => {
      const [nextFiles, nextActivity] = await Promise.all([
        listProjectFiles(project.id),
        listProjectActivity(project.id),
      ]);
      setFiles(nextFiles);
      setActivity(nextActivity);
    });
  }

  function refreshMembers() {
    startTransition(async () => {
      const [nextMembers, nextActivity] = await Promise.all([
        getProjectMembers(project.id),
        listProjectActivity(project.id),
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
        listProjectSpeakers(project.id),
        listProjectBudgetItems(project.id),
        listProjectExpenses(project.id),
        getProjectFinancialSummary(project.id),
        listProjectTimesheets(project.id),
        getProjectTimesheetSummary(project.id),
        listProjectActivity(project.id),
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
        nextComments,
        nextFiles,
        nextActivity,
        nextTasks,
        nextMilestones,
        nextNotes,
        nextSpeakers,
        nextBudgetItems,
        nextExpenses,
        nextFinancialSummary,
        nextTimesheets,
        nextTimesheetSummary,
        nextBrevet,
        nextHonorarium,
        nextInvoiceKuitansi,
        nextCertificate,
      ] = await Promise.all([
        getProjectMembers(project.id),
        listComments(project.id),
        listProjectFiles(project.id),
        listProjectActivity(project.id),
        listProjectTasks(project.id),
        listProjectMilestones(project.id),
        listProjectNotes(project.id),
        listProjectSpeakers(project.id),
        listProjectBudgetItems(project.id),
        listProjectExpenses(project.id),
        getProjectFinancialSummary(project.id),
        listProjectTimesheets(project.id),
        getProjectTimesheetSummary(project.id),
        project.kelasUjianId ? getBrevetSummaryByProject(project.id) : Promise.resolve(null),
        getHonorariumSummaryByProject(project.id).catch(() => null),
        getInvoicesByProject(project.id),
        getProjectCertificateInfo(project.id).catch(() => null),
      ]);
      setMembers(nextMembers);
      setComments(nextComments);
      setFiles(nextFiles);
      setActivity(nextActivity);
      setTasks(nextTasks);
      setMilestones(nextMilestones);
      setNotes(nextNotes);
      setSpeakers(nextSpeakers);
      setBudgetItems(nextBudgetItems);
      setExpenses(nextExpenses);
      setFinancialSummary(nextFinancialSummary);
      setTimesheets(nextTimesheets);
      setTimesheetSummary(nextTimesheetSummary);
      setBrevetSummary(nextBrevet);
      setHonorariumSummary(nextHonorarium);
      setInvoiceKuitansiSummary(nextInvoiceKuitansi);
      setCertificateInfo(nextCertificate);
    });
  }

  function changeStatus(next: ProjectStatus) {
    startTransition(async () => {
      const result = await updateProjectStatus(project.id, next);
      if (result.ok) {
        setStatus(next);
        toast.success("Status project berhasil diperbarui.");
        refreshActivity();
      } else {
        toast.error(result.error);
      }
    });
  }

  function handleDuplicate() {
    if (!window.confirm(`Duplikat project "${project.title}"?`)) return;
    startTransition(async () => {
      const result = await duplicateProject(project.id);
      if (result.ok) {
        toast.success("Project berhasil diduplikat.");
        window.location.href = `/projects/${result.data.id}`;
      } else {
        toast.error(result.error);
      }
    });
  }

  function handleToggleTemplate() {
    startTransition(async () => {
      const result = await toggleProjectTemplate(project.id);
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
    tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : project.progress;
  const currentStatusStyle = statusStyles(status);

  const tabItems = [
    { value: "overview", icon: LayoutDashboard, label: "Ringkasan", count: null },
    { value: "tasks", icon: CheckSquare, label: "Tugas", count: tasks.length },
    { value: "notes", icon: StickyNote, label: "Catatan", count: notes.length },
    { value: "admin", icon: Briefcase, label: "Operasional", count: null },
    { value: "comments", icon: MessageSquare, label: "Diskusi", count: comments.length },
    { value: "files", icon: Paperclip, label: "Berkas", count: files.length },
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
        <span className="truncate font-medium text-foreground">{project.title}</span>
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
                {PROJECT_TYPE_LABELS[project.type] ?? project.type}
              </Badge>
              <Badge variant="outline" className={`gap-1.5 ${currentStatusStyle.badge}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${currentStatusStyle.dot}`} />
                {statusLabel(status)}
              </Badge>
              {isTemplate ? (
                <Badge variant="outline" className="gap-1 border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/70 dark:bg-violet-950/30 dark:text-violet-300">
                  <Bookmark className="h-3 w-3" />
                  Template
                </Badge>
              ) : null}
              {project.labels.map((label) => (
                <Badge
                  key={label.id}
                  variant="outline"
                  style={{ borderColor: label.color, color: label.color }}
                >
                  {label.name}
                </Badge>
              ))}
            </div>

            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {project.title}
            </h1>

            {/* Compact Metadata Line (non-redundant) */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground sm:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                {formatTanggal(project.startDate)} – {formatTanggal(project.endDate)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Award className="h-3.5 w-3.5 shrink-0" />
                {formatSKP(project.skp)}
              </span>
              {project.lokasi ? (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span className="max-w-xs truncate">{project.lokasi}</span>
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
              projectId={project.id}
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
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem asChild>
                  <Link href={`/api/projects/${project.id}/export`} target="_blank">
                    <Download className="h-4 w-4" />
                    Export PDF
                  </Link>
                </DropdownMenuItem>
                {userCanManage ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={handleDuplicate}>
                      <Copy className="h-4 w-4" />
                      Duplikat Project
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={handleToggleTemplate}>
                      <Bookmark className="h-4 w-4" />
                      {isTemplate ? "Nonaktifkan Template" : "Jadikan Template"}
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
              onClick={() => setActiveTab("tasks")}
              className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 text-muted-foreground transition-colors hover:border-border hover:text-foreground"
            >
              <span className="font-semibold tabular-nums text-foreground">{todoCount}</span>
              Belum
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("tasks")}
              className="inline-flex items-center gap-1 rounded-md border border-blue-200/80 bg-blue-50/70 px-2 py-0.5 text-blue-700 transition-colors hover:bg-blue-50 dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-blue-300"
            >
              <span className="font-semibold tabular-nums">{inProgressCount}</span>
              Berjalan
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("tasks")}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200/80 bg-emerald-50/70 px-2 py-0.5 text-emerald-700 transition-colors hover:bg-emerald-50 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300"
            >
              <span className="font-semibold tabular-nums">{doneCount}</span>
              Selesai
            </button>
          </div>
        </div>
      </div>

      {/* Tabs with Sticky Context Bar */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <div className="sticky top-14 z-10 -mx-1 bg-background/95 px-1 pt-1 backdrop-blur supports-[backdrop-filter]:bg-background/85">
          {isHeaderSticky ? (
            <div className="mb-2 flex items-center justify-between gap-3 border-b border-border/40 pb-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-semibold text-foreground">
                  {project.title}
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
            className="flex h-auto w-full justify-start gap-1 overflow-x-auto border-b border-border/60 bg-transparent pb-px"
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
            project={{ ...project, status }}
            tasks={tasks}
            activity={activity}
            members={members}
            files={files}
            brevetSummary={brevetSummary}
            honorariumSummary={honorariumSummary}
            invoiceKuitansiSummary={invoiceKuitansiSummary}
            certificateInfo={certificateInfo}
            pplSummary={initialPplSummary}
            canManage={userCanManage}
            canContribute={userCanContribute}
            currentUserId={currentUserId}
            projectId={project.id}
            onRefresh={refreshAll}
            onRefreshTasks={refreshTasks}
            onNavigateTab={setActiveTab}
          />
        </TabsContent>

        <TabsContent value="tasks" className="mt-0">
          <div className="space-y-4">
            <MilestoneSection
              projectId={project.id}
              milestones={milestones}
              canManage={userCanManage}
              onRefresh={refreshTasks}
              pending={isPending}
            />
            <TaskSection
              projectId={project.id}
              tasks={tasks}
              members={members}
              milestones={milestones}
              canManage={userCanManage}
              currentUserId={currentUserId}
              onRefresh={refreshTasks}
              pending={isPending}
            />
          </div>
        </TabsContent>

        <TabsContent value="notes" className="mt-0">
          <NoteSection
            projectId={project.id}
            notes={notes}
            canManage={userCanManage}
            onRefresh={refreshNotes}
            pending={isPending}
          />
        </TabsContent>

        <TabsContent value="admin" className="mt-0">
          <Tabs defaultValue="speakers" className="space-y-4">
            <TabsList
              variant="line"
              className="flex h-auto w-full justify-start gap-1 overflow-x-auto border-b border-border/60 bg-transparent pb-px"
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
                projectId={project.id}
                members={members}
                speakers={speakers}
                canManage={userCanManage}
                onRefresh={refreshAdmin}
                pending={isPending}
              />
            </TabsContent>
            <TabsContent value="expenses">
              <ExpensePanel
                projectId={project.id}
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
                projectId={project.id}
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
        </TabsContent>

        <TabsContent value="comments" className="mt-0">
          <CommentSection
            projectId={project.id}
            comments={comments}
            members={members}
            currentUserId={currentUserId}
            canModerateComments={userCanManage}
            canComment={userCanContribute}
            onRefresh={refreshComments}
            pending={isPending}
          />
        </TabsContent>

        <TabsContent value="files" className="mt-0">
          <FileSection
            projectId={project.id}
            files={files}
            canUpload={userCanContribute}
            onRefresh={refreshFiles}
            pending={isPending}
          />
        </TabsContent>

        <TabsContent value="members" className="mt-0">
          <MemberSection
            projectId={project.id}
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
    </div>
  );
}
