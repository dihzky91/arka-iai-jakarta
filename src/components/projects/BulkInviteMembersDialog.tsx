"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import {
  BellRing,
  Check,
  FolderKanban,
  Loader2,
  Search,
  UserPlus,
  Users,
  X,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  PROJECT_MEMBER_ROLES,
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
  type ProjectMemberRole,
  type ProjectStatus,
  type ProjectType,
} from "@/lib/project-constants";
import { cn, formatTanggal } from "@/lib/utils";
import {
  bulkAddProjectMembers,
  getBulkInviteOptions,
  type BulkInviteProjectOption,
  type InviteUserRow,
} from "@/server/actions/projects";
import { Avatar } from "./ProjectAvatar";

const NO_DIVISION_VALUE = "__no_division__";

type ProjectStatusFilter = "active" | "all" | ProjectStatus;

const STATUS_LABELS: Record<ProjectStatus, string> = {
  not_started: "Belum Mulai",
  in_progress: "Berjalan",
  on_hold: "Tertunda",
  completed: "Selesai",
  cancelled: "Dibatalkan",
};

const STATUS_CLASSES: Record<ProjectStatus, string> = {
  not_started:
    "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-300",
  in_progress:
    "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/30 dark:text-blue-300",
  on_hold:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-300",
  completed:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-300",
  cancelled:
    "border-red-200 bg-red-50 text-red-700 dark:border-red-800/70 dark:bg-red-950/30 dark:text-red-300",
};

const ROLE_LABELS: Record<ProjectMemberRole, string> = {
  owner: "Owner",
  manager: "Manager",
  member: "Member",
  viewer: "Viewer",
};

export interface BulkInviteMembersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialProjectIds?: string[];
  initialUserIds?: string[];
  initialRole?: ProjectMemberRole;
  onCompleted?: () => void;
}

export function BulkInviteMembersDialog({
  open,
  onOpenChange,
  initialProjectIds,
  initialUserIds,
  initialRole = "member",
  onCompleted,
}: BulkInviteMembersDialogProps) {
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [users, setUsers] = useState<InviteUserRow[]>([]);
  const [projects, setProjects] = useState<BulkInviteProjectOption[]>([]);
  const [canAssignOwnerAny, setCanAssignOwnerAny] = useState(false);

  // User picker state
  const [userSearch, setUserSearch] = useState("");
  const [divisionFilter, setDivisionFilter] = useState<string>("all");
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [role, setRole] = useState<ProjectMemberRole>(initialRole);

  // Project picker state
  const [projectSearch, setProjectSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ProjectStatusFilter>("active");
  const [typeFilter, setTypeFilter] = useState<ProjectType | "all">("all");
  const [onlyUninvited, setOnlyUninvited] = useState(true);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);

  const [isSubmitting, startSubmit] = useTransition();

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setUserSearch("");
    setDivisionFilter("all");
    setProjectSearch("");
    setTypeFilter("all");
    setOnlyUninvited(true);
    setRole(initialRole);
    setSelectedUserIds(initialUserIds ? Array.from(new Set(initialUserIds)) : []);
    setSelectedProjectIds(initialProjectIds ? Array.from(new Set(initialProjectIds)) : []);

    getBulkInviteOptions()
      .then((res) => {
        if (cancelled) return;
        setUsers(res.users);
        setProjects(res.projects);
        setCanAssignOwnerAny(res.canAssignOwnerAny);

        const initialSet = new Set(initialProjectIds ?? []);
        const validInitialProjectIds = res.projects
          .filter((p) => initialSet.has(p.id))
          .map((p) => p.id);
        setSelectedProjectIds(validInitialProjectIds);

        const hasNonActiveInitial = res.projects.some(
          (p) =>
            initialSet.has(p.id) &&
            p.status !== "not_started" &&
            p.status !== "in_progress",
        );
        setStatusFilter(hasNonActiveInitial ? "all" : "active");

        const validUserIdSet = new Set(res.users.map((u) => u.id));
        setSelectedUserIds(
          (initialUserIds ?? []).filter((id) => validUserIdSet.has(id)),
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : "Gagal memuat data pegawai dan project.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, initialProjectIds, initialUserIds, initialRole]);

  const userById = useMemo(() => {
    return new Map(users.map((u) => [u.id, u]));
  }, [users]);

  const divisionOptions = useMemo(() => {
    const names = new Set<string>();
    let hasEmpty = false;
    for (const user of users) {
      if (user.divisiNama) names.add(user.divisiNama);
      else hasEmpty = true;
    }
    return {
      divisions: Array.from(names).sort((a, b) => a.localeCompare(b)),
      hasEmpty,
    };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((user) => {
      if (divisionFilter === NO_DIVISION_VALUE && user.divisiNama) return false;
      if (
        divisionFilter !== "all" &&
        divisionFilter !== NO_DIVISION_VALUE &&
        user.divisiNama !== divisionFilter
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = `${user.namaLengkap ?? ""} ${user.email} ${user.divisiNama ?? ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [users, divisionFilter, userSearch]);

  const projectMemberSetMap = useMemo(() => {
    return new Map(projects.map((p) => [p.id, new Set(p.memberUserIds)]));
  }, [projects]);

  const enrichedProjects = useMemo(() => {
    return projects.map((project) => {
      const memberSet = projectMemberSetMap.get(project.id) ?? new Set<string>();
      const alreadyCount = selectedUserIds.filter((uid) => memberSet.has(uid)).length;
      const uninvitedCount = selectedUserIds.length - alreadyCount;
      return {
        project,
        alreadyCount,
        uninvitedCount,
        allAlreadyMembers: selectedUserIds.length > 0 && uninvitedCount === 0,
      };
    });
  }, [projects, projectMemberSetMap, selectedUserIds]);

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    return enrichedProjects.filter(({ project, allAlreadyMembers }) => {
      if (statusFilter === "active") {
        if (project.status !== "not_started" && project.status !== "in_progress") {
          return false;
        }
      } else if (statusFilter !== "all" && project.status !== statusFilter) {
        return false;
      }

      if (typeFilter !== "all" && project.type !== typeFilter) {
        return false;
      }

      if (onlyUninvited && allAlreadyMembers) {
        return false;
      }

      if (!q) return true;
      return project.title.toLowerCase().includes(q);
    });
  }, [enrichedProjects, statusFilter, typeFilter, onlyUninvited, projectSearch]);

  const canAssignOwnerForSelected = useMemo(() => {
    if (selectedProjectIds.length === 0) return canAssignOwnerAny;
    const selectedSet = new Set(selectedProjectIds);
    return projects
      .filter((p) => selectedSet.has(p.id))
      .every((p) => p.actorCanAssignOwner);
  }, [projects, selectedProjectIds, canAssignOwnerAny]);

  useEffect(() => {
    if (role === "owner" && !canAssignOwnerForSelected) {
      setRole("member");
    }
  }, [role, canAssignOwnerForSelected]);

  const selectedUserSet = useMemo(() => new Set(selectedUserIds), [selectedUserIds]);
  const selectedProjectSet = useMemo(() => new Set(selectedProjectIds), [selectedProjectIds]);

  const allFilteredUsersSelected =
    filteredUsers.length > 0 && filteredUsers.every((u) => selectedUserSet.has(u.id));

  const selectableFilteredProjects = useMemo(
    () => filteredProjects.filter((item) => !item.allAlreadyMembers),
    [filteredProjects],
  );
  const allFilteredProjectsSelected =
    selectableFilteredProjects.length > 0 &&
    selectableFilteredProjects.every((item) => selectedProjectSet.has(item.project.id));

  const summary = useMemo(() => {
    let newAssignments = 0;
    let skippedAssignments = 0;
    const effectiveProjectIds: string[] = [];

    for (const item of enrichedProjects) {
      if (!selectedProjectSet.has(item.project.id)) continue;
      if (item.uninvitedCount > 0) {
        effectiveProjectIds.push(item.project.id);
        newAssignments += item.uninvitedCount;
      }
      skippedAssignments += item.alreadyCount;
    }

    return {
      effectiveProjectIds,
      newAssignments,
      skippedAssignments,
    };
  }, [enrichedProjects, selectedProjectSet]);

  function toggleUser(userId: string) {
    setSelectedUserIds((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId],
    );
  }

  function toggleAllFilteredUsers() {
    const visibleIds = filteredUsers.map((u) => u.id);
    if (allFilteredUsersSelected) {
      const visibleSet = new Set(visibleIds);
      setSelectedUserIds((current) => current.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedUserIds((current) => Array.from(new Set([...current, ...visibleIds])));
    }
  }

  function toggleProject(projectId: string) {
    setSelectedProjectIds((current) =>
      current.includes(projectId)
        ? current.filter((id) => id !== projectId)
        : [...current, projectId],
    );
  }

  function toggleAllFilteredProjects() {
    const visibleIds = selectableFilteredProjects.map((item) => item.project.id);
    if (allFilteredProjectsSelected) {
      const visibleSet = new Set(visibleIds);
      setSelectedProjectIds((current) => current.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedProjectIds((current) => Array.from(new Set([...current, ...visibleIds])));
    }
  }

  function handleSubmit() {
    if (summary.effectiveProjectIds.length === 0 || selectedUserIds.length === 0) return;

    startSubmit(async () => {
      const result = await bulkAddProjectMembers({
        projectIds: summary.effectiveProjectIds,
        userIds: selectedUserIds,
        role,
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      const { addedCount, skippedCount, affectedProjectCount } = result.data;
      if (addedCount === 0) {
        toast.info("Semua anggota yang dipilih sudah tergabung di project tujuan.");
      } else {
        const skippedNote =
          skippedCount > 0 ? ` (${skippedCount} dilewati karena sudah tergabung)` : "";
        toast.success(
          `Berhasil menambahkan ${addedCount} keanggotaan di ${affectedProjectCount} project${skippedNote}.`,
        );
      }

      onOpenChange(false);
      onCompleted?.();
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="border-b border-border/60 px-5 py-4">
          <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
            <UserPlus className="h-5 w-5 text-primary" />
            Undang Anggota ke Beberapa Project
          </DialogTitle>
          <DialogDescription>
            Pilih satu atau banyak pegawai sekaligus, lalu tentukan project tujuan yang belum
            mengundang mereka.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="grid gap-4 p-5 lg:grid-cols-2">
            <div className="space-y-3 rounded-xl border border-border/60 p-4">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-52 w-full" />
            </div>
            <div className="space-y-3 rounded-xl border border-border/60 p-4">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-52 w-full" />
            </div>
          </div>
        ) : loadError ? (
          <div className="p-8 text-center">
            <p className="text-sm text-destructive">{loadError}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => onOpenChange(false)}
            >
              Tutup
            </Button>
          </div>
        ) : projects.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 p-10 text-center">
            <FolderKanban className="h-9 w-9 text-muted-foreground/60" />
            <p className="font-medium">Belum ada project yang dapat dikelola</p>
            <p className="max-w-md text-sm text-muted-foreground">
              Hanya Admin, Owner, atau Manager project yang dapat menambahkan anggota secara
              massal.
            </p>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-5 lg:grid-cols-2 lg:overflow-hidden">
            {/* LEFT PANEL: MEMBERS */}
            <div className="flex min-h-[340px] flex-col rounded-xl border border-border/60 bg-card lg:min-h-0">
              <div className="space-y-3 border-b border-border/60 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      1
                    </span>
                    <h3 className="text-sm font-semibold">Pilih Anggota</h3>
                    <Badge variant={selectedUserIds.length > 0 ? "default" : "secondary"}>
                      {selectedUserIds.length} dipilih
                    </Badge>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">Role:</span>
                    <Select
                      value={role}
                      onValueChange={(value) => setRole(value as ProjectMemberRole)}
                    >
                      <SelectTrigger className="h-8 w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PROJECT_MEMBER_ROLES.filter(
                          (item) => item !== "owner" || canAssignOwnerForSelected,
                        ).map((item) => (
                          <SelectItem key={item} value={item}>
                            {ROLE_LABELS[item]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-[1fr_165px]">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Cari nama, email, divisi..."
                      className="h-8 pl-8 pr-7 text-xs"
                    />
                    {userSearch ? (
                      <button
                        type="button"
                        onClick={() => setUserSearch("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        aria-label="Hapus pencarian anggota"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <Select value={divisionFilter} onValueChange={setDivisionFilter}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Semua Divisi" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Semua Divisi</SelectItem>
                      {divisionOptions.divisions.map((divName) => (
                        <SelectItem key={divName} value={divName}>
                          {divName}
                        </SelectItem>
                      ))}
                      {divisionOptions.hasEmpty ? (
                        <SelectItem value={NO_DIVISION_VALUE}>Tanpa Divisi</SelectItem>
                      ) : null}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={toggleAllFilteredUsers}
                    disabled={filteredUsers.length === 0}
                    className="font-medium text-primary hover:underline disabled:pointer-events-none disabled:opacity-40"
                  >
                    {allFilteredUsersSelected
                      ? `Batal pilih yang tampil (${filteredUsers.length})`
                      : `Pilih semua yang tampil (${filteredUsers.length})`}
                  </button>
                  {selectedUserIds.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setSelectedUserIds([])}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      Reset pilihan
                    </button>
                  ) : null}
                </div>

                {selectedUserIds.length > 0 ? (
                  <div className="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto pt-0.5">
                    {selectedUserIds.map((uid) => {
                      const u = userById.get(uid);
                      if (!u) return null;
                      return (
                        <Badge
                          key={uid}
                          variant="secondary"
                          className="gap-1 py-0.5 pl-2 pr-1 text-xs font-normal"
                        >
                          <span className="max-w-[140px] truncate">
                            {u.namaLengkap ?? u.email}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleUser(uid)}
                            className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                            aria-label={`Hapus ${u.namaLengkap ?? u.email}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </Badge>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              <div className="min-h-0 flex-1 divide-y divide-border/50 overflow-y-auto p-1.5 lg:max-h-[360px]">
                {filteredUsers.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-center text-xs text-muted-foreground">
                    <Users className="h-6 w-6 opacity-50" />
                    <p>Tidak ada pegawai yang cocok dengan filter.</p>
                  </div>
                ) : (
                  filteredUsers.map((user) => {
                    const checked = selectedUserSet.has(user.id);
                    return (
                      <div
                        key={user.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => toggleUser(user.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            toggleUser(user.id);
                          }
                        }}
                        className={cn(
                          "flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted/50",
                          checked && "bg-primary/5",
                        )}
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggleUser(user.id)}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={user.namaLengkap ?? user.email}
                        />
                        <Avatar name={user.namaLengkap} avatarUrl={user.avatarUrl} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium leading-tight">
                            {user.namaLengkap ?? user.email}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {user.divisiNama ? `${user.divisiNama} · ` : ""}
                            {user.email}
                          </p>
                        </div>
                        {checked ? <Check className="h-4 w-4 shrink-0 text-primary" /> : null}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* RIGHT PANEL: PROJECTS */}
            <div className="flex min-h-[340px] flex-col rounded-xl border border-border/60 bg-card lg:min-h-0">
              <div className="space-y-3 border-b border-border/60 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      2
                    </span>
                    <h3 className="text-sm font-semibold">Pilih Project Tujuan</h3>
                    <Badge
                      variant={
                        summary.effectiveProjectIds.length > 0 || selectedProjectIds.length > 0
                          ? "default"
                          : "secondary"
                      }
                    >
                      {selectedUserIds.length > 0
                        ? summary.effectiveProjectIds.length
                        : selectedProjectIds.length}{" "}
                      dipilih
                    </Badge>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 text-xs">
                    <Switch
                      checked={onlyUninvited}
                      onCheckedChange={setOnlyUninvited}
                      aria-label="Hanya project yang belum di-invite"
                    />
                    <span className="text-muted-foreground">Belum di-invite</span>
                  </label>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={projectSearch}
                    onChange={(e) => setProjectSearch(e.target.value)}
                    placeholder="Cari judul project..."
                    className="h-8 pl-8 pr-7 text-xs"
                  />
                  {projectSearch ? (
                    <button
                      type="button"
                      onClick={() => setProjectSearch("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label="Hapus pencarian project"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Select
                    value={statusFilter}
                    onValueChange={(value) => setStatusFilter(value as ProjectStatusFilter)}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Aktif (Belum & Berjalan)</SelectItem>
                      <SelectItem value="all">Semua Status</SelectItem>
                      <SelectItem value="not_started">Belum Mulai</SelectItem>
                      <SelectItem value="in_progress">Berjalan</SelectItem>
                      <SelectItem value="on_hold">Tertunda</SelectItem>
                      <SelectItem value="completed">Selesai</SelectItem>
                      <SelectItem value="cancelled">Dibatalkan</SelectItem>
                    </SelectContent>
                  </Select>

                  <Select
                    value={typeFilter}
                    onValueChange={(value) => setTypeFilter(value as ProjectType | "all")}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Semua Tipe</SelectItem>
                      {PROJECT_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>
                          {PROJECT_TYPE_LABELS[type] ?? type}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={toggleAllFilteredProjects}
                    disabled={selectableFilteredProjects.length === 0}
                    className="font-medium text-primary hover:underline disabled:pointer-events-none disabled:opacity-40"
                  >
                    {allFilteredProjectsSelected
                      ? `Batal pilih yang tampil (${selectableFilteredProjects.length})`
                      : `Pilih semua yang tampil (${selectableFilteredProjects.length})`}
                  </button>
                  {selectedProjectIds.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setSelectedProjectIds([])}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      Reset pilihan
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="min-h-0 flex-1 divide-y divide-border/50 overflow-y-auto p-1.5 lg:max-h-[360px]">
                {filteredProjects.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center text-xs text-muted-foreground">
                    <FolderKanban className="h-6 w-6 opacity-50" />
                    <p>
                      {onlyUninvited && selectedUserIds.length > 0
                        ? "Semua project pada filter ini sudah memiliki anggota yang dipilih."
                        : "Tidak ada project yang cocok dengan filter."}
                    </p>
                    {statusFilter === "active" ? (
                      <button
                        type="button"
                        onClick={() => setStatusFilter("all")}
                        className="mt-1 font-medium text-primary hover:underline"
                      >
                        Tampilkan semua status (termasuk Selesai)
                      </button>
                    ) : null}
                  </div>
                ) : (
                  filteredProjects.map(
                    ({ project, alreadyCount, uninvitedCount, allAlreadyMembers }) => {
                      const checked = selectedProjectSet.has(project.id) && !allAlreadyMembers;
                      return (
                        <div
                          key={project.id}
                          role="button"
                          tabIndex={allAlreadyMembers ? -1 : 0}
                          onClick={() => {
                            if (!allAlreadyMembers) toggleProject(project.id);
                          }}
                          onKeyDown={(e) => {
                            if (allAlreadyMembers) return;
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              toggleProject(project.id);
                            }
                          }}
                          className={cn(
                            "flex items-start gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition-colors",
                            allAlreadyMembers
                              ? "cursor-not-allowed opacity-55"
                              : "cursor-pointer hover:bg-muted/50",
                            checked && "bg-primary/5",
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            disabled={allAlreadyMembers}
                            onCheckedChange={() => {
                              if (!allAlreadyMembers) toggleProject(project.id);
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className="mt-0.5"
                            aria-label={project.title}
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="line-clamp-2 text-sm font-medium leading-snug">
                              {project.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                              <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground/80">
                                {PROJECT_TYPE_LABELS[project.type] ?? project.type}
                              </span>
                              <span
                                className={cn(
                                  "rounded border px-1.5 py-0.5 font-medium",
                                  STATUS_CLASSES[project.status],
                                )}
                              >
                                {STATUS_LABELS[project.status]}
                              </span>
                              {project.startDate ? (
                                <span>{formatTanggal(project.startDate)}</span>
                              ) : null}
                            </div>
                          </div>

                          <div className="shrink-0 pt-0.5 text-right">
                            {selectedUserIds.length === 0 ? (
                              <span className="text-[11px] text-muted-foreground">
                                {project.memberUserIds.length} anggota
                              </span>
                            ) : allAlreadyMembers ? (
                              <Badge variant="secondary" className="text-[10px] font-normal">
                                Sudah tergabung
                              </Badge>
                            ) : selectedUserIds.length === 1 ? (
                              <Badge
                                variant="outline"
                                className="border-emerald-200 bg-emerald-50 text-[10px] font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                              >
                                Belum di-invite
                              </Badge>
                            ) : (
                              <div className="flex flex-col items-end gap-0.5">
                                <Badge
                                  variant="outline"
                                  className="border-blue-200 bg-blue-50 text-[10px] font-medium text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
                                >
                                  {uninvitedCount}/{selectedUserIds.length} belum
                                </Badge>
                                {alreadyCount > 0 ? (
                                  <span className="text-[10px] text-muted-foreground">
                                    {alreadyCount} sudah masuk
                                  </span>
                                ) : null}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    },
                  )
                )}
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="flex-col gap-3 border-t border-border/60 bg-muted/20 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5 text-xs text-muted-foreground">
            {summary.newAssignments > 0 ? (
              <>
                <p className="text-foreground">
                  Akan menambahkan{" "}
                  <strong className="font-semibold">{summary.newAssignments} keanggotaan</strong>{" "}
                  baru di{" "}
                  <strong className="font-semibold">
                    {summary.effectiveProjectIds.length} project
                  </strong>{" "}
                  sebagai <strong className="font-semibold">{ROLE_LABELS[role]}</strong>
                  {summary.skippedAssignments > 0
                    ? ` (${summary.skippedAssignments} sudah tergabung dilewati)`
                    : ""}
                  .
                </p>
                {summary.effectiveProjectIds.length > 1 ? (
                  <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    <BellRing className="h-3 w-3 shrink-0" />
                    Notifikasi undangan otomatis dirangkum jadi 1 notif per anggota.
                  </p>
                ) : null}
              </>
            ) : selectedUserIds.length > 0 && selectedProjectIds.length > 0 ? (
              <p className="text-amber-600 dark:text-amber-400">
                Semua anggota yang dipilih sudah tergabung di project terpilih.
              </p>
            ) : (
              <p>Pilih minimal 1 anggota dan 1 project untuk melanjutkan.</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={summary.newAssignments === 0 || isSubmitting || loading}
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              {summary.newAssignments > 0
                ? `Undang (${summary.newAssignments})`
                : "Undang Anggota"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
