"use client";

import { useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  Columns3,
  List,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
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
import { Checkbox } from "@/components/ui/checkbox";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { formatTanggal } from "@/lib/utils";
import { PROJECT_TASK_STATUSES, type ProjectTaskStatus } from "@/lib/project-constants";
import {
  createProjectTask,
  updateProjectTask,
  deleteProjectTask,
  type ProjectTaskRow,
  type ProjectMemberRow,
  type ProjectMilestoneRow,
} from "@/server/actions/projects";
import { KanbanBoard } from "@/components/projects/KanbanBoard";
import { EmptyText } from "./shared-ui";

const taskFormSchema = z.object({
  title: z.string().trim().min(1, "Judul task wajib diisi.").max(255),
  description: z.string().optional(),
  assigneeId: z.string().optional(),
  status: z.enum(PROJECT_TASK_STATUSES),
  dueDate: z.string().optional(),
  milestoneId: z.string().optional(),
});

type TaskFormValues = z.infer<typeof taskFormSchema>;

function taskStatusLabel(status: ProjectTaskStatus) {
  const labels: Record<ProjectTaskStatus, string> = {
    todo: "To Do",
    in_progress: "In Progress",
    done: "Done",
  };
  return labels[status];
}

function taskStatusIcon(status: ProjectTaskStatus) {
  if (status === "done") return <CheckCircle2 className="h-4 w-4 text-emerald-500" />;
  if (status === "in_progress") return <Clock className="h-4 w-4 text-blue-500" />;
  return <Circle className="h-4 w-4 text-muted-foreground" />;
}

function isOverdue(dueDate: string | null) {
  if (!dueDate) return false;
  const today = new Date().toISOString().split("T")[0] ?? "";
  return dueDate < today;
}

export function TaskSection({
  projectId,
  tasks,
  members,
  milestones,
  canManage,
  currentUserId,
  onRefresh,
  pending,
  statusFilter = "all",
  onStatusFilterChange,
  onOptimisticToggle,
}: {
  projectId: string;
  tasks: ProjectTaskRow[];
  members: ProjectMemberRow[];
  milestones: ProjectMilestoneRow[];
  canManage: boolean;
  currentUserId: string;
  onRefresh: () => void;
  pending: boolean;
  statusFilter?: "all" | ProjectTaskStatus;
  onStatusFilterChange?: (status: "all" | ProjectTaskStatus) => void;
  onOptimisticToggle?: (taskId: string, nextStatus: ProjectTaskStatus) => void;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<ProjectTaskRow | null>(null);
  const [deletingTask, setDeletingTask] = useState<ProjectTaskRow | null>(null);
  const [isPending, startTransition] = useTransition();
  const [view, setView] = useState<"list" | "kanban">("list");

  const form = useForm<TaskFormValues>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: {
      title: "",
      description: "",
      assigneeId: "",
      status: "todo",
      dueDate: "",
      milestoneId: "",
    },
  });

  function openCreate(defaultStatus: ProjectTaskStatus = "todo") {
    setEditingTask(null);
    form.reset({
      title: "",
      description: "",
      assigneeId: "",
      status: defaultStatus,
      dueDate: "",
      milestoneId: "",
    });
    setDialogOpen(true);
  }

  function openEdit(task: ProjectTaskRow) {
    setEditingTask(task);
    form.reset({
      title: task.title,
      description: task.description ?? "",
      assigneeId: task.assigneeId ?? "",
      status: task.status,
      dueDate: task.dueDate ?? "",
      milestoneId: task.milestoneId ?? "",
    });
    setDialogOpen(true);
  }

  function submit(values: TaskFormValues) {
    startTransition(async () => {
      const payload = {
        title: values.title,
        description: values.description || null,
        assigneeId: values.assigneeId || null,
        status: values.status,
        dueDate: values.dueDate || null,
        milestoneId: values.milestoneId || null,
      };

      const result = editingTask
        ? await updateProjectTask(editingTask.id, { ...payload, id: editingTask.id })
        : await createProjectTask(projectId, payload);

      if (result.ok) {
        toast.success(editingTask ? "Task berhasil diperbarui." : "Task berhasil dibuat.");
        setDialogOpen(false);
        onRefresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function toggleStatus(task: ProjectTaskRow) {
    const nextStatus: ProjectTaskStatus = task.status === "done" ? "todo" : "done";
    onOptimisticToggle?.(task.id, nextStatus);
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
      if (result.ok) {
        toast.success(nextStatus === "done" ? "Task diselesaikan." : "Task dibuka kembali.");
        onRefresh();
      } else {
        onOptimisticToggle?.(task.id, task.status);
        toast.error(result.error);
      }
    });
  }

  function requestDelete(task: ProjectTaskRow) {
    setDeletingTask(task);
  }

  function confirmDelete() {
    if (!deletingTask) return;
    const target = deletingTask;
    setDeletingTask(null);
    startTransition(async () => {
      const result = await deleteProjectTask(target.id);
      if (result.ok) {
        toast.success("Task berhasil dihapus.");
        onRefresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  const todoTasks = tasks.filter((t) => t.status === "todo");
  const inProgressTasks = tasks.filter((t) => t.status === "in_progress");
  const doneTasks = tasks.filter((t) => t.status === "done");
  const visibleTasks =
    statusFilter === "all" ? tasks : tasks.filter((t) => t.status === statusFilter);

  function handleFilterClick(next: "all" | ProjectTaskStatus) {
    if (!onStatusFilterChange) return;
    onStatusFilterChange(statusFilter === next ? "all" : next);
  }

  return (
    <section className="space-y-4 rounded-xl border border-border/60 bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-base font-semibold">Tasks</h2>
          <div className="flex flex-wrap gap-1.5">
            {statusFilter !== "all" ? (
              <button
                type="button"
                onClick={() => onStatusFilterChange?.("all")}
                className="inline-flex items-center rounded-md border border-border bg-muted/60 px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                Semua ({tasks.length})
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => handleFilterClick("todo")}
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${
                statusFilter === "todo"
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background text-muted-foreground hover:text-foreground"
              }`}
            >
              {todoTasks.length} To Do
            </button>
            <button
              type="button"
              onClick={() => handleFilterClick("in_progress")}
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${
                statusFilter === "in_progress"
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100/80 dark:border-blue-900/70 dark:bg-blue-950/30 dark:text-blue-300"
              }`}
            >
              {inProgressTasks.length} In Progress
            </button>
            <button
              type="button"
              onClick={() => handleFilterClick("done")}
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${
                statusFilter === "done"
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/80 dark:border-emerald-900/70 dark:bg-emerald-950/30 dark:text-emerald-300"
              }`}
            >
              {doneTasks.length} Done
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-border/60">
            <Button
              type="button"
              variant={view === "list" ? "secondary" : "ghost"}
              size="icon-sm"
              onClick={() => setView("list")}
              title="List view"
            >
              <List className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant={view === "kanban" ? "secondary" : "ghost"}
              size="icon-sm"
              onClick={() => setView("kanban")}
              title="Kanban board"
            >
              <Columns3 className="h-4 w-4" />
            </Button>
          </div>
          {canManage ? (
            <Button type="button" size="sm" onClick={() => openCreate("todo")} disabled={isPending || pending}>
              <Plus className="h-4 w-4" />
              Tambah Task
            </Button>
          ) : null}
        </div>
      </div>

      {view === "kanban" ? (
        <KanbanBoard
          projectId={projectId}
          tasks={tasks}
          members={members}
          milestones={milestones}
          canManage={canManage}
          currentUserId={currentUserId}
          onRefresh={onRefresh}
          pending={isPending || pending}
          onEditTask={openEdit}
          onDeleteTask={requestDelete}
          onToggleStatus={toggleStatus}
          onAddTask={openCreate}
        />
      ) : (
        <div className="space-y-2">
          {visibleTasks.map((task) => {
            const canEdit =
              canManage ||
              task.assigneeId === currentUserId ||
              task.createdBy === currentUserId;
            return (
              <div
                key={task.id}
                className={`flex items-start gap-3 rounded-lg border border-border/60 p-3 transition-colors hover:bg-muted/30 ${
                  task.status === "done" ? "bg-muted/50" : ""
                }`}
              >
                <button
                  type="button"
                  className="mt-0.5 flex-shrink-0"
                  onClick={() => toggleStatus(task)}
                  disabled={isPending || pending}
                >
                  {taskStatusIcon(task.status)}
                </button>
                <div className="min-w-0 flex-1">
                  <p
                    className={`font-medium ${
                      task.status === "done" ? "text-muted-foreground line-through" : ""
                    }`}
                  >
                    {task.title}
                  </p>
                  {task.description ? (
                    <p className="mt-1 text-sm text-muted-foreground">{task.description}</p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {task.assigneeName ? (
                      <Badge variant="secondary" className="text-xs">
                        {task.assigneeName}
                      </Badge>
                    ) : null}
                    {task.dueDate ? (
                      <Badge
                        variant="outline"
                        className={`text-xs ${
                          isOverdue(task.dueDate) && task.status !== "done"
                            ? "border-red-300 bg-red-50 text-red-700 dark:border-red-900/70 dark:bg-red-950/30 dark:text-red-300"
                            : ""
                        }`}
                      >
                        <CalendarDays className="mr-1 h-3 w-3" />
                        {formatTanggal(task.dueDate)}
                      </Badge>
                    ) : null}
                    {task.milestoneId ? (
                      <Badge variant="outline" className="text-xs">
                        {milestones.find((m) => m.id === task.milestoneId)?.title ?? "Milestone"}
                      </Badge>
                    ) : null}
                    <Badge
                      variant="outline"
                      className={`text-xs ${
                        task.status === "done"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/30 dark:text-emerald-300"
                          : task.status === "in_progress"
                            ? "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/70 dark:bg-blue-950/30 dark:text-blue-300"
                            : ""
                      }`}
                    >
                      {taskStatusLabel(task.status)}
                    </Badge>
                  </div>
                </div>
                {canEdit ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="ghost" size="icon-sm" disabled={isPending || pending}>
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEdit(task)}>
                        <Pencil className="mr-2 h-4 w-4" />
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={() => requestDelete(task)}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Hapus
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
            );
          })}
          {tasks.length === 0 ? (
            <EmptyText
              icon={CheckCircle2}
              title="Belum ada task"
              text="Tambahkan task untuk membagi pekerjaan, memberi assignee, dan memantau progres harian."
              action={
                canManage ? (
                  <Button type="button" size="sm" onClick={() => openCreate("todo")} disabled={isPending || pending}>
                    <Plus className="h-4 w-4" />
                    Tambah Task
                  </Button>
                ) : null
              }
            />
          ) : visibleTasks.length === 0 ? (
            <div className="flex items-center justify-between rounded-lg border border-dashed border-border/70 bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
              <span>Tidak ada task dengan status {taskStatusLabel(statusFilter as ProjectTaskStatus)}.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-xs"
                onClick={() => onStatusFilterChange?.("all")}
              >
                Tampilkan Semua
              </Button>
            </div>
          ) : null}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingTask ? "Edit Task" : "Tambah Task"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="task-title">Judul</Label>
              <Input id="task-title" {...form.register("title")} placeholder="Nama task" />
              {form.formState.errors.title ? (
                <p className="text-sm text-destructive">
                  {form.formState.errors.title.message}
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="task-desc">Deskripsi</Label>
              <Textarea
                id="task-desc"
                {...form.register("description")}
                placeholder="Deskripsi task (opsional)"
                rows={3}
              />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Assignee</Label>
                <Select
                  value={form.watch("assigneeId") || "__none__"}
                  onValueChange={(value) =>
                    form.setValue("assigneeId", value === "__none__" ? "" : value)
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih anggota" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Tidak di-assign</SelectItem>
                    {members.map((member) => (
                      <SelectItem key={member.userId} value={member.userId}>
                        {member.namaLengkap ?? member.email}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Status</Label>
                <Select
                  value={form.watch("status")}
                  onValueChange={(value) =>
                    form.setValue("status", value as ProjectTaskStatus)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROJECT_TASK_STATUSES.map((status) => (
                      <SelectItem key={status} value={status}>
                        {taskStatusLabel(status)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="task-due">Due Date</Label>
                <Input id="task-due" type="date" {...form.register("dueDate")} />
              </div>
              <div className="space-y-2">
                <Label>Milestone</Label>
                <Select
                  value={form.watch("milestoneId") || "__none__"}
                  onValueChange={(value) =>
                    form.setValue("milestoneId", value === "__none__" ? "" : value)
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih milestone" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Tanpa milestone</SelectItem>
                    {milestones.map((milestone) => (
                      <SelectItem key={milestone.id} value={milestone.id}>
                        {milestone.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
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
                {isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {editingTask ? "Simpan" : "Buat Task"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deletingTask)}
        onOpenChange={(open) => {
          if (!open) setDeletingTask(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Task?</AlertDialogTitle>
            <AlertDialogDescription>
              Task &ldquo;{deletingTask?.title}&rdquo; akan dihapus permanen dari project ini.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
