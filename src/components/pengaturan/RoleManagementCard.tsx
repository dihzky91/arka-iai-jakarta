"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  Download,
  Pencil,
  Plus,
  Save,
  Search,
  Table2,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { Label } from "@/components/ui/label";
import {
  DEFAULT_ROLE_CAPABILITIES,
  isCapability,
  type Capability,
} from "@/lib/rbac/capabilities";
import {
  createRole,
  deleteRole,
  updateRole,
  type RoleManagementRow,
} from "@/server/actions/roles";

const KODE_REGEX = /^[a-z0-9_-]+$/;

interface RoleManagementCardProps {
  roles: RoleManagementRow[];
  capabilityGroups: Array<{ label: string; capabilities: Capability[] }>;
  capabilityLabels: Record<Capability, string>;
}

type Draft = {
  id?: number;
  nama: string;
  kode: string;
  isSystem?: boolean;
  capabilities: Capability[];
};

type FieldErrors = {
  nama?: string;
  kode?: string;
};

const EMPTY_DRAFT: Draft = {
  nama: "",
  kode: "",
  capabilities: [],
};

export function RoleManagementCard({
  roles,
  capabilityGroups,
  capabilityLabels,
}: RoleManagementCardProps) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [capSearch, setCapSearch] = useState("");
  const [usersPreviewRole, setUsersPreviewRole] =
    useState<RoleManagementRow | null>(null);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [matrixSearch, setMatrixSearch] = useState("");
  const [isPending, startTransition] = useTransition();

  const selectedSet = useMemo(
    () => new Set<Capability>(draft.capabilities),
    [draft.capabilities],
  );

  const totalCapabilities = useMemo(
    () => capabilityGroups.reduce((acc, g) => acc + g.capabilities.length, 0),
    [capabilityGroups],
  );

  const filteredGroups = useMemo(() => {
    const q = capSearch.trim().toLowerCase();
    if (!q) return capabilityGroups;
    return capabilityGroups
      .map((group) => ({
        ...group,
        capabilities: group.capabilities.filter((cap) => {
          const label = (capabilityLabels[cap] ?? cap).toLowerCase();
          return (
            label.includes(q) ||
            cap.toLowerCase().includes(q) ||
            group.label.toLowerCase().includes(q)
          );
        }),
      }))
      .filter((group) => group.capabilities.length > 0);
  }, [capSearch, capabilityGroups, capabilityLabels]);

  function openCreate() {
    setDraft(EMPTY_DRAFT);
    setFieldErrors({});
    setCapSearch("");
    setDialogOpen(true);
  }

  function openEdit(role: RoleManagementRow) {
    setDraft({
      id: role.id,
      nama: role.nama,
      kode: role.kode,
      isSystem: role.isSystem,
      capabilities: role.capabilities,
    });
    setFieldErrors({});
    setCapSearch("");
    setDialogOpen(true);
  }

  function openDuplicate(role: RoleManagementRow) {
    setDraft({
      nama: `${role.nama} (Salinan)`,
      kode: `${role.kode}-copy`,
      capabilities: [...role.capabilities],
    });
    setFieldErrors({});
    setCapSearch("");
    setDialogOpen(true);
  }

  function toggleCapability(capability: Capability, checked: boolean) {
    setDraft((current) => {
      if (!checked) {
        return {
          ...current,
          capabilities: current.capabilities.filter((item) => item !== capability),
        };
      }

      const next = new Set<Capability>(current.capabilities);
      next.add(capability);

      const [prefix, action] = capability.split(":");
      if (prefix && action && action !== "view") {
        const viewCap = `${prefix}:view`;
        if (isCapability(viewCap)) {
          next.add(viewCap);
        }
      }

      return {
        ...current,
        capabilities: Array.from(next),
      };
    });
  }

  function applyPreset(preset: "staff" | "pejabat" | "viewer" | "empty") {
    setDraft((current) => ({
      ...current,
      capabilities:
        preset === "empty" ? [] : [...DEFAULT_ROLE_CAPABILITIES[preset]],
    }));
  }

  function toggleGroupCapabilities(capabilities: Capability[], selectAll: boolean) {
    setDraft((current) => {
      if (selectAll) {
        return {
          ...current,
          capabilities: Array.from(new Set([...current.capabilities, ...capabilities])),
        };
      }
      const removeSet = new Set(capabilities);
      return {
        ...current,
        capabilities: current.capabilities.filter((item) => !removeSet.has(item)),
      };
    });
  }

  function handleSubmit() {
    const errors: FieldErrors = {};
    const trimmedNama = draft.nama.trim();
    const trimmedKode = draft.kode.trim();

    if (trimmedNama.length < 2) {
      errors.nama = "Nama role minimal 2 karakter.";
    }
    if (trimmedKode.length < 2) {
      errors.kode = "Kode role minimal 2 karakter.";
    } else if (!KODE_REGEX.test(trimmedKode)) {
      errors.kode = "Kode hanya boleh huruf kecil, angka, underscore, atau dash.";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    startTransition(async () => {
      const payload = {
        nama: trimmedNama,
        kode: trimmedKode,
        capabilities: draft.capabilities,
      };
      const result = draft.id
        ? await updateRole({ ...payload, id: draft.id })
        : await createRole(payload);

      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(draft.id ? "Role berhasil diperbarui." : "Role berhasil dibuat.");
      setDialogOpen(false);
      router.refresh();
    });
  }

  const roleCapabilitySets = useMemo(
    () =>
      roles.map((role) => ({
        role,
        caps: new Set<Capability>(role.capabilities),
      })),
    [roles],
  );

  const matrixGroups = useMemo(() => {
    const q = matrixSearch.trim().toLowerCase();
    if (!q) return capabilityGroups;
    return capabilityGroups
      .map((group) => ({
        ...group,
        capabilities: group.capabilities.filter((cap) => {
          const label = (capabilityLabels[cap] ?? cap).toLowerCase();
          return (
            label.includes(q) ||
            cap.toLowerCase().includes(q) ||
            group.label.toLowerCase().includes(q)
          );
        }),
      }))
      .filter((group) => group.capabilities.length > 0);
  }, [matrixSearch, capabilityGroups, capabilityLabels]);

  function exportMatrixCsv() {
    const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const header = [
      "Grup",
      "Capability",
      "Label",
      ...roles.map((r) => `${r.nama} (${r.kode})`),
    ]
      .map(escapeCsv)
      .join(",");

    const lines = [header];
    for (const group of capabilityGroups) {
      for (const cap of group.capabilities) {
        const row = [
          group.label,
          cap,
          capabilityLabels[cap] ?? cap,
          ...roleCapabilitySets.map((item) => (item.caps.has(cap) ? "YA" : "-")),
        ]
          .map(escapeCsv)
          .join(",");
        lines.push(row);
      }
    }

    const blob = new Blob(["\uFEFF" + lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rbac-matrix.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleDelete(role: RoleManagementRow) {
    startTransition(async () => {
      const result = await deleteRole({ id: role.id });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Role dihapus.");
      router.refresh();
    });
  }

  return (
    <Card className="rounded-[24px]">
      <CardHeader className="border-b border-border">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Role & Capability</CardTitle>
            <CardDescription>
              Kelola role dinamis dan akses modul untuk user non-super-admin.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setMatrixOpen(true)}>
              <Table2 className="h-4 w-4" />
              Matriks Akses
            </Button>
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Tambah Role
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="divide-y divide-border p-0">
        {roles.map((role) => (
          <div key={role.id} className="flex gap-4 px-6 py-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium text-foreground">{role.nama}</p>
                <Badge variant="outline">{role.kode}</Badge>
                {role.isSystem ? <Badge variant="secondary">Sistem</Badge> : null}
                {role.userCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setUsersPreviewRole(role)}
                    className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                    title="Lihat daftar user dengan role ini"
                  >
                    <Users className="h-3 w-3 text-muted-foreground" />
                    {role.userCount} user
                  </button>
                ) : (
                  <Badge variant="outline">0 user</Badge>
                )}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {role.capabilities.length} capability aktif
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => openDuplicate(role)}
                title="Duplikat role"
              >
                <Copy className="h-4 w-4" />
                Duplikat
              </Button>
              <Button variant="outline" size="sm" onClick={() => openEdit(role)}>
                <Pencil className="h-4 w-4" />
                Ubah
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={role.isSystem || role.userCount > 0 || isPending}
                onClick={() => handleDelete(role)}
              >
                <Trash2 className="h-4 w-4" />
                <span className="sr-only">Hapus role</span>
              </Button>
            </div>
          </div>
        ))}
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{draft.id ? "Ubah Role" : "Tambah Role"}</DialogTitle>
            <DialogDescription>
              Pilih capability yang boleh digunakan role ini.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="role-name">Nama Role</Label>
              <Input
                id="role-name"
                value={draft.nama}
                aria-invalid={!!fieldErrors.nama}
                onChange={(event) => {
                  setDraft((current) => ({ ...current, nama: event.target.value }));
                  if (fieldErrors.nama) setFieldErrors((e) => ({ ...e, nama: undefined }));
                }}
              />
              {fieldErrors.nama && (
                <p className="text-xs text-destructive">{fieldErrors.nama}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="role-code">Kode</Label>
              <Input
                id="role-code"
                value={draft.kode}
                disabled={draft.isSystem}
                aria-invalid={!!fieldErrors.kode}
                placeholder="contoh: staff-kursus"
                onChange={(event) => {
                  setDraft((current) => ({ ...current, kode: event.target.value.toLowerCase().replace(/\s+/g, "-") }));
                  if (fieldErrors.kode) setFieldErrors((e) => ({ ...e, kode: undefined }));
                }}
              />
              {fieldErrors.kode ? (
                <p className="text-xs text-destructive">{fieldErrors.kode}</p>
              ) : (
                <p className="text-xs text-muted-foreground">Huruf kecil, angka, underscore, atau dash.</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
            <span className="text-xs font-medium text-muted-foreground">
              Template cepat:
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => applyPreset("staff")}
              >
                Staff
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => applyPreset("pejabat")}
              >
                Pejabat
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => applyPreset("viewer")}
              >
                Viewer
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2.5 text-xs text-muted-foreground"
                onClick={() => applyPreset("empty")}
              >
                Kosongkan
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={capSearch}
                onChange={(e) => setCapSearch(e.target.value)}
                placeholder="Cari modul atau capability..."
                className="pl-9"
              />
            </div>
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {selectedSet.size} / {totalCapabilities} capability dipilih
            </span>
          </div>

          <div className="space-y-5">
            {filteredGroups.map((group) => {
              const selectedInGroup = group.capabilities.filter((c) =>
                selectedSet.has(c),
              ).length;
              const allGroupSelected =
                group.capabilities.length > 0 &&
                selectedInGroup === group.capabilities.length;

              return (
                <section key={group.label} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-foreground">
                        {group.label}
                      </p>
                      <Badge variant="outline" className="text-xs font-normal">
                        {selectedInGroup}/{group.capabilities.length}
                      </Badge>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() =>
                        toggleGroupCapabilities(
                          group.capabilities,
                          !allGroupSelected,
                        )
                      }
                    >
                      {allGroupSelected ? "Kosongkan" : "Pilih Semua"}
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {group.capabilities.map((capability) => (
                      <label
                        key={capability}
                        className="flex cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/40"
                      >
                        <Checkbox
                          checked={selectedSet.has(capability)}
                          onCheckedChange={(checked) =>
                            toggleCapability(capability, checked === true)
                          }
                        />
                        <span className="leading-5">
                          {capabilityLabels[capability] ?? capability}
                        </span>
                      </label>
                    ))}
                  </div>
                </section>
              );
            })}
            {filteredGroups.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Tidak ada capability yang cocok dengan pencarian.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => setDialogOpen(false)}
            >
              Batal
            </Button>
            <Button type="button" disabled={isPending} onClick={handleSubmit}>
              <Save className="h-4 w-4" />
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!usersPreviewRole}
        onOpenChange={(open) => {
          if (!open) setUsersPreviewRole(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Pengguna Role: {usersPreviewRole?.nama ?? ""}
            </DialogTitle>
            <DialogDescription>
              Daftar akun yang saat ini menggunakan role ini.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {(usersPreviewRole?.users ?? []).map((u) => (
              <div
                key={u.id}
                className="flex flex-col rounded-lg border border-border px-3 py-2 text-sm"
              >
                <span className="font-medium text-foreground">
                  {u.namaLengkap}
                </span>
                <span className="text-xs text-muted-foreground">{u.email}</span>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setUsersPreviewRole(null)}
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={matrixOpen} onOpenChange={setMatrixOpen}>
        <DialogContent className="max-h-[90dvh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Matriks Perbandingan Role & Capability</DialogTitle>
            <DialogDescription>
              Ringkasan hak akses seluruh role untuk keperluan audit.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={matrixSearch}
                onChange={(e) => setMatrixSearch(e.target.value)}
                placeholder="Filter modul atau capability..."
                className="pl-9"
              />
            </div>
            <Button type="button" variant="outline" onClick={exportMatrixCsv}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          </div>

          <div className="max-h-[60dvh] overflow-auto rounded-lg border border-border">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-muted">
                <tr>
                  <th className="border-b border-border px-3 py-2 font-semibold text-foreground">
                    Modul / Capability
                  </th>
                  {roles.map((role) => (
                    <th
                      key={role.id}
                      className="border-b border-l border-border px-3 py-2 text-center font-semibold text-foreground whitespace-nowrap"
                    >
                      {role.nama}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixGroups.map((group) => (
                  <FragmentWithRows
                    key={group.label}
                    group={group}
                    roleCapabilitySets={roleCapabilitySets}
                    capabilityLabels={capabilityLabels}
                  />
                ))}
              </tbody>
            </table>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setMatrixOpen(false)}
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function FragmentWithRows({
  group,
  roleCapabilitySets,
  capabilityLabels,
}: {
  group: { label: string; capabilities: Capability[] };
  roleCapabilitySets: Array<{ role: RoleManagementRow; caps: Set<Capability> }>;
  capabilityLabels: Record<Capability, string>;
}) {
  return (
    <>
      <tr className="bg-muted/40">
        <td
          colSpan={1 + roleCapabilitySets.length}
          className="border-b border-border px-3 py-1.5 font-semibold text-foreground"
        >
          {group.label}
        </td>
      </tr>
      {group.capabilities.map((cap) => (
        <tr key={cap} className="hover:bg-muted/20">
          <td className="border-b border-border px-3 py-1.5 text-foreground">
            <div>{capabilityLabels[cap] ?? cap}</div>
            <div className="text-[11px] text-muted-foreground">{cap}</div>
          </td>
          {roleCapabilitySets.map((item) => (
            <td
              key={`${cap}-${item.role.id}`}
              className="border-b border-l border-border px-3 py-1.5 text-center"
            >
              {item.caps.has(cap) ? (
                <Check className="mx-auto h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <span className="text-muted-foreground/50">—</span>
              )}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
