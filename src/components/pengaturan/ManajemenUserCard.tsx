"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Edit3,
  KeyRound,
  Mail,
  MailPlus,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  ToggleLeft,
  ToggleRight,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { ACCOUNT_KIND_LABELS, CLASSIFIED_ACCOUNT_KINDS, type AccountKind } from "@/lib/account-kind";
import { formatTanggal } from "@/lib/utils";
import {
  inviteUserSchema,
  type InviteDeliveryChannel,
  type InviteUserInput,
} from "@/lib/validators/invitation.schema";
import {
  inviteUser,
  resendInvite,
  resendUserInvitation,
  updateUserEmail,
  updateAccountKind,
  bulkUpdateAccountKind,
  cancelInvite,
  toggleUserStatus,
  adminResetPassword,
  deleteUser,
  type InvitationRow,
  type UserRow,
} from "@/server/actions/invitations";
import {
  CAPABILITIES,
  CAPABILITY_LABELS,
  type Capability,
} from "@/lib/rbac/capabilities";
import { updateUserAccess, type RoleOption } from "@/server/actions/roles";

// ─── Props ────────────────────────────────────────────────────────────────────

interface ManajemenUserCardProps {
  invitations: InvitationRow[];
  users: UserRow[];
  divisiOptions: Array<{ id: number; nama: string }>;
  roleOptions: RoleOption[];
  currentUserId?: string;
  invitationWhatsappTemplate?: string;
}

type ResendTarget =
  | {
      kind: "invitation";
      invitationId: string;
      namaLengkap: string;
      email: string;
      noHp: string | null;
      deliveryChannel: InviteDeliveryChannel;
      roleName: string;
      divisiNama: string | null;
      jabatan: string | null;
    }
  | {
      kind: "user";
      userId: string;
      namaLengkap: string;
      email: string;
      noHp: string | null;
      deliveryChannel: InviteDeliveryChannel;
      roleName: string;
      divisiNama: string | null;
      jabatan: string | null;
    };

// ─── Status Badge helpers ─────────────────────────────────────────────────────

function InviteStatusBadge({ status, expiredAt }: { status: string; expiredAt: Date }) {
  const isExpired = status === "pending" && new Date(expiredAt) < new Date();
  const label = isExpired ? "Kedaluwarsa" : status;
  const variant =
    label === "accepted"
      ? "default"
      : label === "pending"
        ? "secondary"
        : label === "Kedaluwarsa"
          ? "outline"
          : "outline";

  const labelMap: Record<string, string> = {
    pending: "Menunggu",
    accepted: "Diterima",
    expired: "Kedaluwarsa",
    Kedaluwarsa: "Kedaluwarsa",
    cancelled: "Dibatalkan",
  };

  return <Badge variant={variant}>{labelMap[label] ?? label}</Badge>;
}

function UserStatusBadge({ isActive }: { isActive: boolean | null }) {
  return (
    <Badge variant={isActive === false ? "outline" : "secondary"}>
      {isActive === false ? "Nonaktif" : "Aktif"}
    </Badge>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ManajemenUserCard({
  invitations,
  users: userRows,
  divisiOptions,
  roleOptions,
  currentUserId,
  invitationWhatsappTemplate,
}: ManajemenUserCardProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState("users");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkKind, setBulkKind] = useState<AccountKind>("unclassified");
  const [kindTarget, setKindTarget] = useState<UserRow | null>(null);
  const [kindValue, setKindValue] = useState<AccountKind>("unclassified");
  const [accessTarget, setAccessTarget] = useState<UserRow | null>(null);
  const [emailTarget, setEmailTarget] = useState<UserRow | null>(null);
  const [resendTarget, setResendTarget] = useState<ResendTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);
  const [query, setQuery] = useState("");
  const [isPending, startTransition] = useTransition();

  // ─── Filtered data ──────────────────────────────────────────────────────

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return userRows;
    return userRows.filter((u) =>
      [
        u.namaLengkap,
        u.email,
        u.divisiNama ?? "",
        u.roleName ?? u.role ?? "",
        u.jabatan ?? "",
        ACCOUNT_KIND_LABELS[u.accountKind],
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [userRows, query]);

  const selectedUsers = filteredUsers.filter((user) => selectedIds.includes(user.id));
  const allSelected = filteredUsers.length > 0 && selectedUsers.length === filteredUsers.length;

  const filteredInvitations = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return invitations;
    return invitations.filter((inv) =>
      [
        inv.namaLengkap,
        inv.email,
        inv.noHp ?? "",
        inv.roleName ?? inv.role,
        inv.divisiNama ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [invitations, query]);

  // ─── Handlers ───────────────────────────────────────────────────────────

  function handleToggleStatus(userId: string, currentActive: boolean | null) {
    startTransition(async () => {
      const result = await toggleUserStatus({
        userId,
        isActive: !(currentActive ?? true),
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(
        currentActive ? "User dinonaktifkan." : "User diaktifkan kembali.",
      );
      router.refresh();
    });
  }

  function openResendForInvitation(inv: InvitationRow) {
    setResendTarget({
      kind: "invitation",
      invitationId: inv.id,
      namaLengkap: inv.namaLengkap,
      email: inv.email,
      noHp: inv.noHp,
      deliveryChannel: inv.deliveryChannel === "email" ? "whatsapp" : inv.deliveryChannel,
      roleName: inv.roleName ?? inv.role,
      divisiNama: inv.divisiNama,
      jabatan: inv.jabatan,
    });
  }

  function openResendForUser(user: UserRow) {
    setResendTarget({
      kind: "user",
      userId: user.id,
      namaLengkap: user.namaLengkap,
      email: user.email,
      noHp: user.noHp,
      deliveryChannel: "whatsapp",
      roleName: user.isSuperAdmin
        ? "Super Admin"
        : user.roleName ?? user.role ?? "Staff",
      divisiNama: user.divisiNama,
      jabatan: user.jabatan,
    });
  }

  function handleCancelInvite(invitationId: string) {
    startTransition(async () => {
      const result = await cancelInvite({ invitationId });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Undangan dibatalkan.");
      router.refresh();
    });
  }

  function handleResetPassword(userId: string) {
    startTransition(async () => {
      const result = await adminResetPassword(userId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      if (result.emailSent) {
        toast.success("Email reset password berhasil dikirim.");
      } else {
        toast.warning("Permintaan reset dibuat, tetapi email gagal terkirim.");
      }
      router.refresh();
    });
  }

  function handleConfirmDeleteUser() {
    if (!deleteTarget) return;
    startTransition(async () => {
      const result = await deleteUser({ userId: deleteTarget.id });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`User "${deleteTarget.namaLengkap}" berhasil dihapus.`);
      setDeleteTarget(null);
      router.refresh();
    });
  }

  // ─── Summary counts ────────────────────────────────────────────────────

  const totalUsers = userRows.length;
  const activeUsers = userRows.filter((u) => u.isActive !== false).length;
  const pendingInvites = invitations.filter(
    (inv) => inv.status === "pending" && new Date(inv.expiredAt) >= new Date(),
  ).length;

  return (
    <div className="space-y-6">
      {/* Summary */}
      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard label="Total User" value={String(totalUsers)} />
        <SummaryCard label="User Aktif" value={String(activeUsers)} />
        <SummaryCard label="Undangan Pending" value={String(pendingInvites)} />
      </div>

      {/* Main card */}
      <Card className="rounded-[24px]">
        <CardHeader className="border-b border-border/60">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Manajemen User</CardTitle>
              <CardDescription>
                Kelola akun user dan undangan aktivasi untuk anggota baru.
              </CardDescription>
            </div>
            <Button onClick={() => setInviteOpen(true)}>
              <Plus className="h-4 w-4" />
              Undang User
            </Button>
          </div>
          <div className="relative mt-2 max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setSelectedIds([]); }}
              placeholder="Cari nama, email, role..."
              className="pl-9"
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Tabs value={activeTab} onValueChange={(value) => { setActiveTab(value); setSelectedIds([]); }} className="w-full">
            <div className="border-b border-border/60 px-6">
              <TabsList variant="line" className="h-auto w-max gap-4 rounded-none p-0">
                <TabsTrigger value="users" className="rounded-none border-b-2 border-transparent px-1 py-3 data-[state=active]:border-primary">
                  User ({filteredUsers.length})
                </TabsTrigger>
                <TabsTrigger value="invitations" className="rounded-none border-b-2 border-transparent px-1 py-3 data-[state=active]:border-primary">
                  Undangan ({filteredInvitations.length})
                </TabsTrigger>
              </TabsList>
            </div>

            {/* Users tab */}
            <TabsContent value="users" className="m-0">
              {filteredUsers.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-6 py-3">
                  <label className="flex items-center gap-3 text-sm">
                    <Checkbox
                      aria-label="Pilih semua hasil pencarian"
                      checked={allSelected ? true : selectedUsers.length > 0 ? "indeterminate" : false}
                      disabled={isPending || filteredUsers.length > 200}
                      onCheckedChange={(checked) => setSelectedIds(checked === true ? filteredUsers.map((user) => user.id) : [])}
                    />
                    Pilih semua ({selectedUsers.length}/{filteredUsers.length})
                  </label>
                  <Button size="sm" variant="outline" disabled={!selectedUsers.length || selectedUsers.length > 200 || isPending}
                    onClick={() => { setBulkKind("unclassified"); setBulkOpen(true); }}>
                    Klasifikasi massal
                  </Button>
                </div>
              )}
              <div className="divide-y divide-border/60">
                {filteredUsers.length > 0 ? (
                  filteredUsers.map((user) => (
                    <div
                      key={user.id}
                      className="flex items-center gap-4 px-6 py-4 transition-colors hover:bg-muted/35"
                    >
                      <Checkbox aria-label={`Pilih ${user.namaLengkap}`}
                        checked={selectedIds.includes(user.id)}
                        disabled={isPending || (!selectedIds.includes(user.id) && selectedUsers.length >= 200)}
                        onCheckedChange={(checked) => setSelectedIds((prev) => checked === true ? [...new Set([...prev, user.id])] : prev.filter((id) => id !== user.id))}
                      />
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-sm font-semibold text-primary">
                        {getInitials(user.namaLengkap)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-medium text-foreground">
                            {user.namaLengkap}
                          </p>
                          <UserStatusBadge isActive={user.isActive} />
                          <Badge variant={user.accountKind === "unclassified" ? "secondary" : "outline"}>{ACCOUNT_KIND_LABELS[user.accountKind]}</Badge>
                          {user.isPendingActivation && (
                            <Badge
                              variant="outline"
                              className="border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300"
                            >
                              Belum Aktivasi
                            </Badge>
                          )}
                          <Badge variant="outline">
                            {user.isSuperAdmin
                              ? "Super Admin"
                              : user.roleName ?? user.role ?? "staff"}
                          </Badge>
                          {!user.isSuperAdmin &&
                            user.extraRoles.map((er) => (
                              <Badge key={er.id} variant="secondary">
                                +{er.nama}
                              </Badge>
                            ))}
                          {!user.isSuperAdmin &&
                            user.capabilityOverrides.length > 0 && (
                              <Badge variant="outline" className="text-xs">
                                {user.capabilityOverrides.length} override
                              </Badge>
                            )}
                        </div>
                        <p className="mt-0.5 truncate text-sm text-muted-foreground">
                          {user.email}
                          {user.divisiNama ? ` · ${user.divisiNama}` : ""}
                          {user.jabatan ? ` · ${user.jabatan}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {user.isPendingActivation && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isPending}
                            onClick={() => openResendForUser(user)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Kirim Ulang WA
                          </Button>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" disabled={isPending}>
                              <MoreHorizontal className="h-4 w-4" />
                              <span className="sr-only">Aksi</span>
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => { setKindTarget(user); setKindValue(user.accountKind); }}>
                              <Edit3 className="mr-2 h-4 w-4" /> Klasifikasi Akun
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setAccessTarget(user)}>
                              <Edit3 className="mr-2 h-4 w-4" />
                              Ubah Akses
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setEmailTarget(user)}>
                              <Mail className="mr-2 h-4 w-4" />
                              Ubah Email
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => openResendForUser(user)}>
                              <RefreshCw className="mr-2 h-4 w-4" />
                              Kirim Ulang Undangan
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() =>
                                handleToggleStatus(user.id, user.isActive)
                              }
                            >
                              {user.isActive !== false ? (
                                <>
                                  <ToggleLeft className="mr-2 h-4 w-4" />
                                  Nonaktifkan
                                </>
                              ) : (
                                <>
                                  <ToggleRight className="mr-2 h-4 w-4" />
                                  Aktifkan
                                </>
                              )}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => handleResetPassword(user.id)}
                            >
                              <KeyRound className="mr-2 h-4 w-4" />
                              Reset Password
                            </DropdownMenuItem>
                            {!user.isSuperAdmin && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  variant="destructive"
                                  onClick={() => setDeleteTarget(user)}
                                >
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  Hapus User
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="px-6 py-8">
                    <EmptyState
                      icon={Search}
                      title="Tidak ada user yang cocok"
                      description="Coba ubah kata kunci pencarian atau undang user baru jika datanya belum tersedia."
                    />
                  </div>
                )}
              </div>
            </TabsContent>

            {/* Invitations tab */}
            <TabsContent value="invitations" className="m-0">
              <div className="divide-y divide-border/60">
                {filteredInvitations.length > 0 ? (
                  filteredInvitations.map((inv) => {
                    const isExpired =
                      inv.status === "pending" &&
                      new Date(inv.expiredAt) < new Date();
                    const canResend = inv.status !== "accepted";
                    const canCancel = inv.status === "pending" && !isExpired;

                    return (
                      <div
                        key={inv.id}
                        className="flex items-center gap-4 px-6 py-4 transition-colors hover:bg-muted/35"
                      >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-muted text-sm font-semibold text-muted-foreground">
                          <MailPlus className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate font-medium text-foreground">
                              {inv.namaLengkap}
                            </p>
                            <InviteStatusBadge
                              status={inv.status}
                              expiredAt={inv.expiredAt}
                            />
                            <Badge variant="outline">
                              {inv.roleName ?? inv.role}
                            </Badge>
                            <Badge variant="secondary">
                              {inv.deliveryChannel === "both"
                                ? "WA & Email"
                                : inv.deliveryChannel === "email"
                                  ? "Email"
                                  : "WhatsApp"}
                            </Badge>
                          </div>
                          <p className="mt-0.5 truncate text-sm text-muted-foreground">
                            {inv.email}
                            {inv.noHp ? ` · ${inv.noHp}` : ""}
                            {inv.divisiNama ? ` · ${inv.divisiNama}` : ""}
                            {" · "}
                            Oleh {inv.invitedByName}
                            {" · "}
                            {formatTanggal(inv.createdAt)}
                          </p>
                        </div>
                        {(canResend || canCancel) && (
                          <div className="flex shrink-0 items-center gap-2">
                            {canResend && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={isPending}
                                onClick={() => openResendForInvitation(inv)}
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                Kirim Ulang
                              </Button>
                            )}
                            {canCancel && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    disabled={isPending}
                                  >
                                    <MoreHorizontal className="h-4 w-4" />
                                    <span className="sr-only">Aksi</span>
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    onClick={() => openResendForInvitation(inv)}
                                  >
                                    <RefreshCw className="mr-2 h-4 w-4" />
                                    Kirim Ulang
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    variant="destructive"
                                    onClick={() => handleCancelInvite(inv.id)}
                                  >
                                    <XCircle className="mr-2 h-4 w-4" />
                                    Batalkan
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="px-6 py-8">
                    <EmptyState
                      icon={MailPlus}
                      title="Belum ada undangan"
                      description="Undangan aktivasi user akan tampil setelah dikirim."
                    />
                  </div>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <Dialog open={Boolean(kindTarget)} onOpenChange={(open) => { if (!open) setKindTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Klasifikasi Akun</DialogTitle>
            <DialogDescription>{kindTarget?.namaLengkap} — mengubah status kepegawaian, bukan role atau akses login. Histori tetap disimpan.</DialogDescription>
          </DialogHeader>
          <Label htmlFor="account-kind">Jenis akun</Label>
          <Select value={kindValue === "unclassified" ? "" : kindValue} onValueChange={(value) => setKindValue(value as AccountKind)}>
            <SelectTrigger id="account-kind" className="w-full"><SelectValue placeholder="Pilih klasifikasi" /></SelectTrigger>
            <SelectContent>{CLASSIFIED_ACCOUNT_KINDS.map((kind) => <SelectItem key={kind} value={kind}>{ACCOUNT_KIND_LABELS[kind]}</SelectItem>)}</SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" onClick={() => setKindTarget(null)}>Batal</Button>
            <Button disabled={isPending || kindValue === "unclassified" || !kindTarget || kindValue === kindTarget.accountKind} onClick={() => {
              if (!kindTarget) return;
              startTransition(async () => {
                try {
                  const result = await updateAccountKind({ userId: kindTarget.id, accountKind: kindValue });
                  if (!result.ok) { toast.error(result.error); return; }
                  toast.success("Klasifikasi akun diperbarui.");
                  setKindTarget(null); router.refresh();
                } catch { toast.error("Klasifikasi gagal diperbarui."); }
              });
            }}>Simpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={bulkOpen} onOpenChange={(open) => { if (!isPending) setBulkOpen(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Klasifikasi Massal</DialogTitle>
            <DialogDescription>{selectedUsers.length} akun terpilih. Perubahan hanya berlaku pada jenis akun, bukan role, akses login, atau histori.</DialogDescription>
          </DialogHeader>
          <ul className="max-h-40 overflow-y-auto rounded-md border p-3 text-sm">
            {selectedUsers.map((user) => <li key={user.id} className="flex flex-wrap items-center justify-between gap-1 py-1"><span>{user.namaLengkap}</span><span className="text-muted-foreground">{ACCOUNT_KIND_LABELS[user.accountKind]}</span></li>)}
          </ul>
          <Label htmlFor="bulk-account-kind">Jenis akun</Label>
          <Select value={bulkKind === "unclassified" ? "" : bulkKind} onValueChange={(value) => setBulkKind(value as AccountKind)} disabled={isPending}>
            <SelectTrigger id="bulk-account-kind" className="w-full"><SelectValue placeholder="Pilih klasifikasi" /></SelectTrigger>
            <SelectContent>{CLASSIFIED_ACCOUNT_KINDS.map((kind) => <SelectItem key={kind} value={kind}>{ACCOUNT_KIND_LABELS[kind]}</SelectItem>)}</SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" disabled={isPending} onClick={() => setBulkOpen(false)}>Batal</Button>
            <Button disabled={isPending || bulkKind === "unclassified" || !selectedUsers.length || selectedUsers.length > 200} onClick={() => {
              startTransition(async () => {
                try {
                  const result = await bulkUpdateAccountKind({ userIds: selectedUsers.map((user) => user.id), accountKind: bulkKind });
                  if (!result.ok) { toast.error(result.error); return; }
                  toast.success(`${result.changedCount} akun diperbarui, ${result.unchangedCount} tidak berubah.`);
                  setSelectedIds([]); setBulkOpen(false); router.refresh();
                } catch { toast.error("Klasifikasi massal gagal. Coba lagi."); }
              });
            }}>Simpan klasifikasi</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Invite dialog */}
      <InviteDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        divisiOptions={divisiOptions}
        roleOptions={roleOptions}
        invitationWhatsappTemplate={invitationWhatsappTemplate}
      />
      <AccessDialog
        user={accessTarget}
        onOpenChange={(open) => {
          if (!open) setAccessTarget(null);
        }}
        divisiOptions={divisiOptions}
        roleOptions={roleOptions}
      />
      <EditEmailDialog
        user={emailTarget}
        currentUserId={currentUserId}
        onOpenChange={(open) => {
          if (!open) setEmailTarget(null);
        }}
      />
      <ResendInviteDialog
        target={resendTarget}
        invitationWhatsappTemplate={invitationWhatsappTemplate}
        onOpenChange={(open) => {
          if (!open) setResendTarget(null);
        }}
      />
      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Permanen User?</DialogTitle>
            <DialogDescription>
              Akun <strong>{deleteTarget?.namaLengkap}</strong> ({deleteTarget?.email}) beserta
              undangan terkait akan dihapus permanen. Untuk staff yang resign atau sudah punya
              riwayat pekerjaan, gunakan fitur <strong>Nonaktifkan</strong>.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDeleteUser}
              disabled={isPending}
            >
              {isPending ? "Menghapus..." : "Hapus Permanen"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Invite Dialog ────────────────────────────────────────────────────────────

const DEFAULT_INVITE_WA_PREVIEW_TEMPLATE = [
  "Halo {{nama}},",
  "",
  "Anda diundang oleh {{pengundang}} untuk bergabung ke sistem ARKA IAI Jakarta sebagai *{{role}}*{{divisi_info}}.",
  "",
  "Silakan aktivasi akun dan atur kata sandi Anda melalui tautan berikut:",
  "{{link_aktivasi}}",
  "",
  "Tautan ini berlaku selama {{masa_berlaku}}. Terima kasih.",
].join("\n");

function InviteDialog({
  open,
  onOpenChange,
  divisiOptions,
  roleOptions,
  invitationWhatsappTemplate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  divisiOptions: Array<{ id: number; nama: string }>;
  roleOptions: RoleOption[];
  invitationWhatsappTemplate?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const form = useForm<InviteUserInput>({
    resolver: zodResolver(inviteUserSchema) as never,
    defaultValues: {
      namaLengkap: "",
      email: "",
      noHp: "",
      deliveryChannel: "whatsapp",
      accountKind: "unclassified",
      roleId: roleOptions[0]?.id ?? 0,
      divisiId: undefined,
      jabatan: "",
    },
  });

  const deliveryChannel = form.watch("deliveryChannel");
  const watchedNama = form.watch("namaLengkap");
  const watchedEmail = form.watch("email");
  const watchedRoleId = form.watch("roleId");
  const watchedDivisiId = form.watch("divisiId");
  const watchedJabatan = form.watch("jabatan");

  const whatsappPreview = useMemo(() => {
    if (deliveryChannel !== "whatsapp" && deliveryChannel !== "both") return "";
    const template =
      invitationWhatsappTemplate?.trim() || DEFAULT_INVITE_WA_PREVIEW_TEMPLATE;
    const selectedRole =
      roleOptions.find((r) => r.id === watchedRoleId)?.nama ?? "[Role]";
    const selectedDivisi =
      divisiOptions.find((d) => d.id === watchedDivisiId)?.nama ?? "";
    const divisiInfo = selectedDivisi ? ` (Divisi ${selectedDivisi})` : "";

    const replacements: Record<string, string> = {
      "{{nama}}": watchedNama.trim() || "[Nama Lengkap]",
      "{{email}}": watchedEmail.trim() || "[email]",
      "{{role}}": selectedRole,
      "{{divisi}}": selectedDivisi || "-",
      "{{divisi_info}}": divisiInfo,
      "{{jabatan}}": watchedJabatan?.trim() || "-",
      "{{pengundang}}": "Admin",
      "{{link_aktivasi}}": "https://domain-anda/reset-password?token=...&invite=1",
      "{{masa_berlaku}}": "1 jam",
    };

    let text = template;
    for (const [token, val] of Object.entries(replacements)) {
      text = text.replaceAll(token, val);
    }
    return text;
  }, [
    deliveryChannel,
    invitationWhatsappTemplate,
    roleOptions,
    divisiOptions,
    watchedRoleId,
    watchedDivisiId,
    watchedNama,
    watchedEmail,
    watchedJabatan,
  ]);

  function onSubmit(values: InviteUserInput) {
    startTransition(async () => {
      const payload = {
        ...values,
        noHp: values.noHp?.trim() || undefined,
        jabatan: values.jabatan || undefined,
        divisiId: values.divisiId || undefined,
      };

      const result = await inviteUser(payload);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      if (result.inviteSent) {
        const targetText =
          values.deliveryChannel === "both"
            ? `${values.noHp} & ${values.email}`
            : values.deliveryChannel === "email"
              ? values.email
              : values.noHp;
        toast.success(`Undangan berhasil dikirim ke ${targetText}`);
      } else {
        toast.warning(
          result.whatsappError
            ? `User dibuat, namun gagal kirim WA: ${result.whatsappError}`
            : "User dibuat, namun undangan gagal terkirim. Gunakan 'Kirim Ulang' dari daftar undangan.",
        );
      }

      if (result.pendingExists) {
        toast.info("Email ini sudah memiliki undangan sebelumnya.");
      }

      form.reset();
      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Undang User Baru</DialogTitle>
          <DialogDescription>
            User akan menerima tautan aktivasi untuk membuat kata sandi melalui metode pengiriman yang dipilih.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            id="invite-user-form"
            className="grid gap-4"
            onSubmit={form.handleSubmit(onSubmit)}
          >
            <FormField
              control={form.control}
              name="namaLengkap"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nama Lengkap</FormLabel>
                  <FormControl>
                    <Input autoFocus placeholder="Nama lengkap" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email (untuk login)</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      placeholder="nama@email.com"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField control={form.control} name="accountKind" render={({ field }) => (
              <FormItem>
                <FormLabel>Jenis akun</FormLabel>
                <Select value={field.value ?? "unclassified"} onValueChange={field.onChange}>
                  <FormControl><SelectTrigger className="w-full"><SelectValue /></SelectTrigger></FormControl>
                  <SelectContent>{(["unclassified", ...CLASSIFIED_ACCOUNT_KINDS] as const).map((kind) => <SelectItem key={kind} value={kind}>{ACCOUNT_KIND_LABELS[kind]}</SelectItem>)}</SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="deliveryChannel"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Kirim Undangan Via</FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      value={field.value}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Pilih metode" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="whatsapp">WhatsApp</SelectItem>
                        <SelectItem value="email">Email (saat SMTP siap)</SelectItem>
                        <SelectItem value="both">WhatsApp &amp; Email</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="noHp"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Nomor WhatsApp
                      {deliveryChannel === "email" ? " (opsional)" : ""}
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="tel"
                        placeholder="081234567890"
                        {...field}
                        value={field.value ?? ""}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="roleId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Role</FormLabel>
                    <Select
                      onValueChange={(value) => field.onChange(Number(value))}
                      value={field.value ? String(field.value) : ""}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Pilih role" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {roleOptions.map((role) => (
                          <SelectItem key={role.id} value={String(role.id)}>
                            {role.nama}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="divisiId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Divisi</FormLabel>
                    <Select
                      onValueChange={(v) =>
                        field.onChange(v === "0" ? undefined : Number(v))
                      }
                      value={field.value ? String(field.value) : "0"}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Pilih divisi" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="0">Tanpa divisi</SelectItem>
                        {divisiOptions.map((d) => (
                          <SelectItem key={d.id} value={String(d.id)}>
                            {d.nama}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="jabatan"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Jabatan (opsional)</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Mis. Staf Administrasi"
                      {...field}
                      value={field.value ?? ""}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {(deliveryChannel === "whatsapp" || deliveryChannel === "both") && (
              <div className="rounded-xl border border-border/70 bg-muted/40 p-3">
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Preview Pesan WhatsApp
                </p>
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                  {whatsappPreview}
                </pre>
              </div>
            )}
          </form>
        </Form>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            Batal
          </Button>
          <Button type="submit" form="invite-user-form" disabled={isPending}>
            {isPending ? "Mengirim..." : "Kirim Undangan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function AccessDialog({
  user,
  onOpenChange,
  divisiOptions,
  roleOptions,
}: {
  user: UserRow | null;
  onOpenChange: (open: boolean) => void;
  divisiOptions: Array<{ id: number; nama: string }>;
  roleOptions: RoleOption[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [roleId, setRoleId] = useState<number | null>(null);
  const [divisiId, setDivisiId] = useState<number | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [extraRoleIds, setExtraRoleIds] = useState<number[]>([]);
  const [overrides, setOverrides] = useState<
    Array<{ capability: Capability; effect: "grant" | "revoke" }>
  >([]);
  const [selectedCap, setSelectedCap] = useState<Capability>(CAPABILITIES[0]);
  const [selectedEffect, setSelectedEffect] = useState<"grant" | "revoke">(
    "grant",
  );

  useEffect(() => {
    if (!user) return;
    setRoleId(user.roleId);
    setDivisiId(user.divisiId);
    setIsSuperAdmin(user.isSuperAdmin);
    setExtraRoleIds(user.extraRoles.map((r) => r.id));
    setOverrides(user.capabilityOverrides);
  }, [user]);

  function toggleExtraRole(id: number, checked: boolean) {
    setExtraRoleIds((prev) =>
      checked ? Array.from(new Set([...prev, id])) : prev.filter((x) => x !== id),
    );
  }

  function addOverride() {
    setOverrides((prev) => {
      const filtered = prev.filter((item) => item.capability !== selectedCap);
      return [...filtered, { capability: selectedCap, effect: selectedEffect }];
    });
  }

  function removeOverride(capability: Capability) {
    setOverrides((prev) => prev.filter((item) => item.capability !== capability));
  }

  function handleSubmit() {
    if (!user) return;

    startTransition(async () => {
      const result = await updateUserAccess({
        userId: user.id,
        roleId: isSuperAdmin ? null : roleId,
        divisiId,
        isSuperAdmin,
        extraRoleIds: isSuperAdmin
          ? []
          : extraRoleIds.filter((id) => id !== roleId),
        capabilityOverrides: isSuperAdmin ? [] : overrides,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Akses user diperbarui.");
      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={!!user} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-x-hidden overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Ubah Akses User</DialogTitle>
          <DialogDescription>{user?.namaLengkap ?? ""}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <label className="flex items-center gap-3 rounded-lg border border-border px-3 py-3 text-sm">
            <input
              type="checkbox"
              checked={isSuperAdmin}
              onChange={(event) => setIsSuperAdmin(event.target.checked)}
              className="h-4 w-4"
            />
            <span>Super admin</span>
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Role</Label>
              <Select
                disabled={isSuperAdmin}
                value={roleId ? String(roleId) : ""}
                onValueChange={(value) => setRoleId(Number(value))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pilih role" />
                </SelectTrigger>
                <SelectContent>
                  {roleOptions.map((role) => (
                    <SelectItem key={role.id} value={String(role.id)}>
                      {role.nama}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Divisi</Label>
              <Select
                value={divisiId ? String(divisiId) : "0"}
                onValueChange={(value) =>
                  setDivisiId(value === "0" ? null : Number(value))
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pilih divisi" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Tanpa divisi</SelectItem>
                  {divisiOptions.map((divisi) => (
                    <SelectItem key={divisi.id} value={String(divisi.id)}>
                      {divisi.nama}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {!isSuperAdmin && (
            <>
              <div className="space-y-2">
                <Label>Role Tambahan (Multi-Role)</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {roleOptions
                    .filter((role) => role.id !== roleId)
                    .map((role) => (
                      <label
                        key={role.id}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/40"
                      >
                        <input
                          type="checkbox"
                          checked={extraRoleIds.includes(role.id)}
                          onChange={(e) =>
                            toggleExtraRole(role.id, e.target.checked)
                          }
                          className="h-4 w-4"
                        />
                        <span className="truncate">{role.nama}</span>
                      </label>
                    ))}
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-border p-3">
                <Label>Override Capability Khusus User</Label>
                <p className="text-xs text-muted-foreground">
                  Tambahkan (+) atau cabut (-) capability tertentu khusus untuk
                  user ini di luar role-nya.
                </p>
                <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
                  <Select
                    value={selectedCap}
                    onValueChange={(value) =>
                      setSelectedCap(value as Capability)
                    }
                  >
                    <SelectTrigger className="min-w-0 flex-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CAPABILITIES.map((cap) => (
                        <SelectItem key={cap} value={cap}>
                          {CAPABILITY_LABELS[cap]} ({cap})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={selectedEffect}
                    onValueChange={(value) =>
                      setSelectedEffect(value as "grant" | "revoke")
                    }
                  >
                    <SelectTrigger className="w-full sm:w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="grant">+ Tambah</SelectItem>
                      <SelectItem value="revoke">- Cabut</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" onClick={addOverride}>
                    Terapkan
                  </Button>
                </div>
                {overrides.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {overrides.map((item) => (
                      <Badge
                        key={item.capability}
                        variant={
                          item.effect === "grant" ? "secondary" : "destructive"
                        }
                        className="gap-1.5 pr-1"
                      >
                        <span>
                          {item.effect === "grant" ? "+" : "-"}{" "}
                          {CAPABILITY_LABELS[item.capability] ?? item.capability}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeOverride(item.capability)}
                          className="rounded px-1 hover:bg-black/10"
                          aria-label={`Hapus override ${item.capability}`}
                        >
                          ×
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button type="button" disabled={isPending} onClick={handleSubmit}>
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditEmailDialog({
  user,
  currentUserId,
  onOpenChange,
}: {
  user: UserRow | null;
  currentUserId?: string;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [email, setEmail] = useState("");
  const [revokeSessions, setRevokeSessions] = useState(false);

  useEffect(() => {
    if (!user) return;
    setEmail(user.email);
    setRevokeSessions(false);
  }, [user]);

  const isOwnAccount = Boolean(user && currentUserId && user.id === currentUserId);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!user) return;
    const normalized = email.trim().toLowerCase();
    if (!normalized) {
      toast.error("Email wajib diisi.");
      return;
    }

    startTransition(async () => {
      const result = await updateUserEmail({
        userId: user.id,
        email: normalized,
        revokeSessions: isOwnAccount ? false : revokeSessions,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`Email ${user.namaLengkap} berhasil diubah ke ${result.email}.`);
      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={!!user} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Ubah Email Login</DialogTitle>
          <DialogDescription>
            Perbarui alamat email terdaftar untuk{" "}
            <strong>{user?.namaLengkap ?? ""}</strong>. Password dan seluruh
            riwayat data user tetap aman.
          </DialogDescription>
        </DialogHeader>

        <form id="edit-user-email-form" onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label>Email Saat Ini</Label>
            <Input value={user?.email ?? ""} disabled readOnly />
          </div>

          <div className="space-y-2">
            <Label htmlFor="new-user-email">Email Baru</Label>
            <Input
              id="new-user-email"
              type="email"
              autoFocus
              required
              placeholder="nama@iaijkt.or.id"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Email otomatis disimpan dalam huruf kecil. Setelah disimpan, user
              login menggunakan email baru dengan kata sandi yang sama.
            </p>
          </div>

          {!isOwnAccount && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2.5 text-sm">
              <input
                type="checkbox"
                checked={revokeSessions}
                onChange={(e) => setRevokeSessions(e.target.checked)}
                className="mt-0.5 h-4 w-4"
              />
              <span className="leading-snug">
                Keluarkan sesi aktif user
                <span className="block text-xs text-muted-foreground">
                  Paksa user login ulang menggunakan email baru.
                </span>
              </span>
            </label>
          )}
        </form>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button type="submit" form="edit-user-email-form" disabled={isPending}>
            {isPending ? "Menyimpan..." : "Simpan Email"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResendInviteDialog({
  target,
  invitationWhatsappTemplate,
  onOpenChange,
}: {
  target: ResendTarget | null;
  invitationWhatsappTemplate?: string;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [deliveryChannel, setDeliveryChannel] =
    useState<InviteDeliveryChannel>("whatsapp");
  const [noHp, setNoHp] = useState("");

  useEffect(() => {
    if (!target) return;
    setDeliveryChannel(target.deliveryChannel);
    setNoHp(target.noHp ?? "");
  }, [target]);

  const whatsappPreview = useMemo(() => {
    if (!target) return "";
    if (deliveryChannel !== "whatsapp" && deliveryChannel !== "both") return "";
    const template =
      invitationWhatsappTemplate?.trim() || DEFAULT_INVITE_WA_PREVIEW_TEMPLATE;
    const divisiInfo = target.divisiNama ? ` (Divisi ${target.divisiNama})` : "";
    const replacements: Record<string, string> = {
      "{{nama}}": target.namaLengkap,
      "{{email}}": target.email,
      "{{role}}": target.roleName,
      "{{divisi}}": target.divisiNama || "-",
      "{{divisi_info}}": divisiInfo,
      "{{jabatan}}": target.jabatan || "-",
      "{{pengundang}}": "Admin",
      "{{link_aktivasi}}": "https://domain-anda/reset-password?token=...&invite=1",
      "{{masa_berlaku}}": "1 jam",
    };
    let text = template;
    for (const [token, val] of Object.entries(replacements)) {
      text = text.replaceAll(token, val);
    }
    return text;
  }, [target, deliveryChannel, invitationWhatsappTemplate]);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!target) return;
    const trimmedNoHp = noHp.trim();
    if (
      (deliveryChannel === "whatsapp" || deliveryChannel === "both") &&
      !trimmedNoHp
    ) {
      toast.error("Nomor WhatsApp wajib diisi untuk pengiriman via WhatsApp.");
      return;
    }

    startTransition(async () => {
      const result =
        target.kind === "invitation"
          ? await resendInvite({
              invitationId: target.invitationId,
              deliveryChannel,
              noHp: trimmedNoHp || undefined,
            })
          : await resendUserInvitation({
              userId: target.userId,
              deliveryChannel,
              noHp: trimmedNoHp || undefined,
            });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      if (result.inviteSent) {
        const channelLabel =
          result.deliveryChannel === "both"
            ? "WhatsApp & Email"
            : result.deliveryChannel === "email"
              ? "Email"
              : "WhatsApp";
        toast.success(
          `Undangan untuk ${target.namaLengkap} berhasil dikirim ulang via ${channelLabel}.`,
        );
      } else {
        toast.warning(
          result.whatsappError
            ? `Undangan diperbarui, tetapi gagal kirim WA: ${result.whatsappError}`
            : "Undangan diperbarui, tetapi pengiriman gagal.",
        );
      }

      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={!!target} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Kirim Ulang Undangan</DialogTitle>
          <DialogDescription>
            Kirim tautan aktivasi baru untuk{" "}
            <strong>{target?.namaLengkap ?? ""}</strong> ({target?.email ?? ""}).
          </DialogDescription>
        </DialogHeader>

        <form id="resend-invite-form" onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Kirim Undangan Via</Label>
              <Select
                value={deliveryChannel}
                onValueChange={(value) =>
                  setDeliveryChannel(value as InviteDeliveryChannel)
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pilih metode" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="email">Email (saat SMTP siap)</SelectItem>
                  <SelectItem value="both">WhatsApp &amp; Email</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="resend-no-hp">
                Nomor WhatsApp
                {deliveryChannel === "email" ? " (opsional)" : ""}
              </Label>
              <Input
                id="resend-no-hp"
                type="tel"
                placeholder="081234567890"
                value={noHp}
                onChange={(e) => setNoHp(e.target.value)}
                required={
                  deliveryChannel === "whatsapp" || deliveryChannel === "both"
                }
              />
            </div>
          </div>

          {(deliveryChannel === "whatsapp" || deliveryChannel === "both") && (
            <div className="rounded-xl border border-border/70 bg-muted/40 p-3">
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                Preview Pesan WhatsApp
              </p>
              <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                {whatsappPreview}
              </pre>
            </div>
          )}
        </form>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button type="submit" form="resend-invite-form" disabled={isPending}>
            {isPending ? "Mengirim..." : "Kirim Ulang Undangan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <Card className="rounded-[24px] py-5">
      <CardContent className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          {label}
        </p>
        <p className="text-3xl font-semibold text-foreground">{value}</p>
      </CardContent>
    </Card>
  );
}

function getInitials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}
