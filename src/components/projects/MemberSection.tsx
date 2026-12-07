"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import {
  Check,
  FolderPlus,
  Loader2,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { PROJECT_MEMBER_ROLES, type ProjectMemberRole } from "@/lib/project-constants";
import { cn } from "@/lib/utils";
import {
  addProjectMembers,
  getBulkInviteOptions,
  removeProjectMember,
  updateMemberRole,
  type InviteUserRow,
  type ProjectMemberRow,
} from "@/server/actions/projects";
import { BulkInviteMembersDialog } from "./BulkInviteMembersDialog";
import { Avatar } from "./ProjectAvatar";
import { EmptyText } from "./shared-ui";

const NO_DIVISION_VALUE = "__no_division__";

const ROLE_LABELS: Record<ProjectMemberRole, string> = {
  owner: "Owner",
  manager: "Manager",
  member: "Member",
  viewer: "Viewer",
};

export function MemberSection({
  projectId,
  members,
  canManage,
  actorRole,
  onRefresh,
  pending,
}: {
  projectId: string;
  members: ProjectMemberRow[];
  canManage: boolean;
  actorRole: ProjectMemberRole | "admin";
  onRefresh: () => void;
  pending: boolean;
}) {
  const [allUsers, setAllUsers] = useState<InviteUserRow[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [query, setQuery] = useState("");
  const [divisionFilter, setDivisionFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [role, setRole] = useState<ProjectMemberRole>("member");
  const [memberSearch, setMemberSearch] = useState("");
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!canManage) return;
    let cancelled = false;
    setLoadingUsers(true);

    getBulkInviteOptions()
      .then((res) => {
        if (!cancelled) {
          setAllUsers(res.users);
        }
      })
      .catch(() => {
        if (!cancelled) {
          toast.error("Gagal memuat daftar pegawai.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingUsers(false);
      });

    return () => {
      cancelled = true;
    };
  }, [canManage]);

  const existingMemberIds = useMemo(
    () => new Set(members.map((member) => member.userId)),
    [members],
  );

  const availableUsers = useMemo(
    () => allUsers.filter((user) => !existingMemberIds.has(user.id)),
    [allUsers, existingMemberIds],
  );

  // Drop selected IDs that became existing members after refresh
  useEffect(() => {
    setSelectedIds((current) => {
      const next = current.filter((id) => !existingMemberIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [existingMemberIds]);

  const userById = useMemo(
    () => new Map(availableUsers.map((user) => [user.id, user])),
    [availableUsers],
  );

  const divisionOptions = useMemo(() => {
    const names = new Set<string>();
    let hasEmpty = false;
    for (const user of availableUsers) {
      if (user.divisiNama) names.add(user.divisiNama);
      else hasEmpty = true;
    }
    return {
      divisions: Array.from(names).sort((a, b) => a.localeCompare(b)),
      hasEmpty,
    };
  }, [availableUsers]);

  const filteredCandidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return availableUsers.filter((user) => {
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
  }, [availableUsers, divisionFilter, query]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allFilteredSelected =
    filteredCandidates.length > 0 &&
    filteredCandidates.every((user) => selectedSet.has(user.id));

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter((member) => {
      const haystack = `${member.namaLengkap ?? ""} ${member.email ?? ""} ${member.divisiNama ?? ""} ${member.role}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [members, memberSearch]);

  function toggleUser(userId: string) {
    setSelectedIds((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId],
    );
  }

  function toggleAllFiltered() {
    const visibleIds = filteredCandidates.map((user) => user.id);
    if (allFilteredSelected) {
      const visibleSet = new Set(visibleIds);
      setSelectedIds((current) => current.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds((current) => Array.from(new Set([...current, ...visibleIds])));
    }
  }

  function addMembers() {
    if (selectedIds.length === 0) return;
    startTransition(async () => {
      const result = await addProjectMembers(projectId, { userIds: selectedIds, role });
      if (result.ok) {
        const added = result.data?.addedCount ?? selectedIds.length;
        setSelectedIds([]);
        setQuery("");
        toast.success(
          added > 0
            ? `${added} anggota berhasil ditambahkan ke project ini.`
            : "Anggota yang dipilih sudah tergabung di project ini.",
        );
        onRefresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function changeRole(userId: string, nextRole: ProjectMemberRole) {
    startTransition(async () => {
      const result = await updateMemberRole(projectId, userId, nextRole);
      if (result.ok) {
        toast.success("Role anggota berhasil diperbarui.");
        onRefresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function remove(userId: string) {
    if (!window.confirm("Hapus anggota ini dari project?")) return;
    startTransition(async () => {
      const result = await removeProjectMember(projectId, userId);
      if (result.ok) {
        toast.success("Anggota berhasil dihapus.");
        onRefresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  const canEditRoles = actorRole === "admin" || actorRole === "owner";

  return (
    <section className="space-y-5 rounded-xl border border-border/60 bg-card p-5 shadow-sm">
      {canManage ? (
        <div className="space-y-3.5 rounded-xl border border-border/60 bg-muted/15 p-4">
          {/* Header & Multi-Project Trigger */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold">Tambah Anggota</h3>
                {selectedIds.length > 0 ? (
                  <Badge variant="default" className="text-xs">
                    {selectedIds.length} dipilih
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                Pilih satu atau banyak pegawai sekaligus, atau langsung masukkan ke beberapa
                project yang belum di-invite.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => setBulkDialogOpen(true)}
            >
              <FolderPlus className="h-4 w-4" />
              {selectedIds.length > 0
                ? `Masukkan ${selectedIds.length} ke Project Lain`
                : "Undang ke Beberapa Project"}
            </Button>
          </div>

          {/* Search, Division Filter, Role, Submit */}
          <div className="grid gap-2.5 md:grid-cols-[1fr_200px_140px_auto]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Cari nama, email, atau divisi..."
                className="bg-background pl-9 pr-8"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Hapus pencarian"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            <Select value={divisionFilter} onValueChange={setDivisionFilter}>
              <SelectTrigger className="w-full bg-background">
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

            <Select value={role} onValueChange={(value) => setRole(value as ProjectMemberRole)}>
              <SelectTrigger className="w-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROJECT_MEMBER_ROLES.filter((item) => item !== "owner" || canEditRoles).map(
                  (item) => (
                    <SelectItem key={item} value={item}>
                      {ROLE_LABELS[item]}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>

            <Button
              type="button"
              disabled={selectedIds.length === 0 || isPending || pending}
              onClick={addMembers}
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              {selectedIds.length > 0 ? `Tambah (${selectedIds.length})` : "Tambah"}
            </Button>
          </div>

          {/* Selected chips */}
          {selectedIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/50 bg-background px-3 py-2">
              <span className="mr-1 text-xs font-medium text-muted-foreground">Terpilih:</span>
              {selectedIds.map((uid) => {
                const u = userById.get(uid);
                if (!u) return null;
                return (
                  <Badge
                    key={uid}
                    variant="secondary"
                    className="gap-1 py-0.5 pl-2 pr-1 text-xs font-normal"
                  >
                    <span className="max-w-[160px] truncate">{u.namaLengkap ?? u.email}</span>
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
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="ml-auto text-xs text-muted-foreground hover:text-foreground"
              >
                Bersihkan
              </button>
            </div>
          ) : null}

          {/* Candidate list */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {loadingUsers
                  ? "Memuat pegawai..."
                  : `${filteredCandidates.length} pegawai tersedia untuk diundang`}
              </span>
              {!loadingUsers && filteredCandidates.length > 0 ? (
                <button
                  type="button"
                  onClick={toggleAllFiltered}
                  className="font-medium text-primary hover:underline"
                >
                  {allFilteredSelected
                    ? `Batal pilih yang tampil (${filteredCandidates.length})`
                    : `Pilih semua yang tampil (${filteredCandidates.length})`}
                </button>
              ) : null}
            </div>

            {loadingUsers ? (
              <div className="grid gap-2 md:grid-cols-2">
                <Skeleton className="h-14 w-full rounded-lg" />
                <Skeleton className="h-14 w-full rounded-lg" />
                <Skeleton className="h-14 w-full rounded-lg" />
                <Skeleton className="h-14 w-full rounded-lg" />
              </div>
            ) : availableUsers.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border/60 bg-background px-4 py-5 text-center text-xs text-muted-foreground">
                Semua pegawai aktif sudah tergabung di project ini.
              </p>
            ) : filteredCandidates.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border/60 bg-background px-4 py-5 text-center text-xs text-muted-foreground">
                Tidak ada pegawai yang cocok dengan pencarian atau filter divisi.
              </p>
            ) : (
              <div className="grid max-h-64 gap-2 overflow-y-auto pr-1 md:grid-cols-2">
                {filteredCandidates.map((user) => {
                  const checked = selectedSet.has(user.id);
                  return (
                    <div
                      key={user.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => toggleUser(user.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          toggleUser(user.id);
                        }
                      }}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-lg border bg-background px-3 py-2 text-left text-sm transition-colors hover:bg-muted/40",
                        checked ? "border-primary/50 bg-primary/5" : "border-border/60",
                      )}
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() => toggleUser(user.id)}
                        onClick={(event) => event.stopPropagation()}
                        aria-label={user.namaLengkap ?? user.email}
                      />
                      <Avatar name={user.namaLengkap} avatarUrl={user.avatarUrl} size="sm" />
                      <div className="min-w-0 flex-1">
                        <span className="block truncate font-medium leading-tight">
                          {user.namaLengkap ?? user.email}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {user.divisiNama ?? "-"} · {user.email}
                        </span>
                      </div>
                      {checked ? <Check className="h-4 w-4 shrink-0 text-primary" /> : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Existing members list */}
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold">Anggota Saat Ini</h3>
            <Badge variant="secondary">{members.length}</Badge>
          </div>
          {members.length > 5 ? (
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={memberSearch}
                onChange={(event) => setMemberSearch(event.target.value)}
                placeholder="Filter anggota..."
                className="h-8 pl-8 pr-7 text-xs"
              />
              {memberSearch ? (
                <button
                  type="button"
                  onClick={() => setMemberSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Hapus filter anggota"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {filteredMembers.map((member) => (
          <div
            key={member.userId}
            className="flex flex-col gap-3 rounded-xl border border-border/60 p-4 transition-colors hover:bg-muted/30 md:flex-row md:items-center md:justify-between"
          >
            <div className="flex items-center gap-3">
              <Avatar name={member.namaLengkap} avatarUrl={member.avatarUrl} />
              <div>
                <p className="font-medium">{member.namaLengkap ?? member.email}</p>
                <p className="text-sm text-muted-foreground">
                  {member.divisiNama ?? "-"} - {member.email}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {canEditRoles ? (
                <Select
                  value={member.role}
                  onValueChange={(value) => changeRole(member.userId, value as ProjectMemberRole)}
                >
                  <SelectTrigger className="w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROJECT_MEMBER_ROLES.map((item) => (
                      <SelectItem key={item} value={item}>
                        {ROLE_LABELS[item]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Badge variant="secondary">{ROLE_LABELS[member.role] ?? member.role}</Badge>
              )}
              {canManage ? (
                <Button
                  type="button"
                  variant="destructive"
                  size="icon-sm"
                  onClick={() => remove(member.userId)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          </div>
        ))}

        {members.length === 0 ? (
          <EmptyText
            icon={Users}
            title="Belum ada anggota"
            text="Tambahkan anggota agar role, assignee task, dan kolaborasi project bisa dikelola."
          />
        ) : filteredMembers.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border/60 py-6 text-center text-sm text-muted-foreground">
            Tidak ada anggota yang cocok dengan pencarian &ldquo;{memberSearch}&rdquo;.
          </p>
        ) : null}
      </div>

      {canManage ? (
        <BulkInviteMembersDialog
          open={bulkDialogOpen}
          onOpenChange={setBulkDialogOpen}
          initialProjectIds={[projectId]}
          initialUserIds={selectedIds}
          initialRole={role}
          onCompleted={() => {
            setSelectedIds([]);
            setQuery("");
            onRefresh();
          }}
        />
      ) : null}
    </section>
  );
}
