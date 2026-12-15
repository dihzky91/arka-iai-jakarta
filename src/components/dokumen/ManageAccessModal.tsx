"use client";

import { useEffect, useMemo, useState } from "react";
import { Building2, Check, Loader2, Shield, User, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Switch } from "@/components/ui/switch";
import { updateFolderAccess, type AccessRuleDTO } from "@/server/actions/dokumen";
import type { AssignableDokumenPermission } from "@/lib/dokumen-permissions";

type EditablePermission = AssignableDokumenPermission;

const PERMISSION_META: Array<{
  key: EditablePermission;
  label: string;
  hint: string;
}> = [
  {
    key: "full_access",
    label: "Full access",
    hint: "Lihat, download, upload, edit/hapus, buat subfolder & atur akses",
  },
  {
    key: "upload_organize",
    label: "Upload & Organize",
    hint: "Lihat, download, upload, buat subfolder & ubah nama/hapus",
  },
  {
    key: "upload_only",
    label: "Upload only",
    hint: "Hanya dapat mengunggah file ke folder ini",
  },
  {
    key: "read_only",
    label: "Read only",
    hint: "Hanya dapat melihat preview dan mengunduh file",
  },
];

interface PickerOptions {
  divisi: Array<{ id: string; label: string }>;
  users: Array<{ id: string; label: string; email: string }>;
}

interface ManageAccessModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folderId: string;
  folderName: string;
  initialPublicRead: boolean;
  initialRules: AccessRuleDTO[];
  pickerOptions: PickerOptions;
  onSaved: () => void;
}

export function ManageAccessModal({
  open,
  onOpenChange,
  folderId,
  folderName,
  initialPublicRead,
  initialRules,
  pickerOptions,
  onSaved,
}: ManageAccessModalProps) {
  const [isPublicRead, setIsPublicRead] = useState(initialPublicRead);
  const [rules, setRules] = useState<
    Array<{
      targetType: "divisi" | "user";
      targetId: string;
      targetLabel: string;
      permission: EditablePermission;
    }>
  >([]);
  const [activeLevel, setActiveLevel] = useState<EditablePermission | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setIsPublicRead(initialPublicRead);
      setRules(
        initialRules.map((r) => ({
          targetType: r.targetType,
          targetId: r.targetId,
          targetLabel: r.targetLabel,
          permission: r.permission,
        })),
      );
      setActiveLevel(null);
      setSearchTerm("");
    }
  }, [open, initialPublicRead, initialRules]);

  const filteredCandidates = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const divisiItems = pickerOptions.divisi
      .filter((d) => !q || d.label.toLowerCase().includes(q))
      .map((d) => ({
        targetType: "divisi" as const,
        targetId: d.id,
        targetLabel: d.label,
        subLabel: "Divisi",
      }));
    const userItems = pickerOptions.users
      .filter(
        (u) =>
          !q ||
          u.label.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q),
      )
      .map((u) => ({
        targetType: "user" as const,
        targetId: u.id,
        targetLabel: u.label,
        subLabel: u.email,
      }));
    return [...divisiItems, ...userItems].slice(0, 25);
  }, [pickerOptions, searchTerm]);

  const toggleRule = (
    permission: EditablePermission,
    targetType: "divisi" | "user",
    targetId: string,
    targetLabel: string,
  ) => {
    setRules((prev) => {
      const exists = prev.some(
        (r) =>
          r.permission === permission &&
          r.targetType === targetType &&
          r.targetId === targetId,
      );
      if (exists) {
        return prev.filter(
          (r) =>
            !(
              r.permission === permission &&
              r.targetType === targetType &&
              r.targetId === targetId
            ),
        );
      }
      return [...prev, { targetType, targetId, targetLabel, permission }];
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateFolderAccess({
        folderId,
        isPublicRead,
        rules: rules.map((r) => ({
          targetType: r.targetType,
          targetId: r.targetId,
          permission: r.permission,
        })),
      });
      toast.success("Akses folder berhasil diperbarui.");
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan akses folder.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            Manage access: {folderName}
          </DialogTitle>
          <DialogDescription>
            Izin ini otomatis berlaku untuk folder ini dan seluruh subfolder di bawahnya.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3">
            <div className="space-y-0.5">
              <Label className="text-sm font-medium">
                Semua Pegawai (Read only)
              </Label>
              <p className="text-xs text-muted-foreground">
                Cocok untuk dokumen umum seperti Logo atau Legalitas IAI.
              </p>
            </div>
            <Switch checked={isPublicRead} onCheckedChange={setIsPublicRead} />
          </div>

          <div className="space-y-3">
            {PERMISSION_META.map((meta) => {
              const levelRules = rules.filter((r) => r.permission === meta.key);
              const isPicking = activeLevel === meta.key;

              return (
                <div key={meta.key} className="rounded-lg border p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">{meta.label}</p>
                      <p className="text-xs text-muted-foreground">{meta.hint}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={isPicking ? "secondary" : "outline"}
                      onClick={() =>
                        setActiveLevel(isPicking ? null : meta.key)
                      }
                    >
                      {isPicking ? "Tutup Pilihan" : "+ Tambah"}
                    </Button>
                  </div>

                  {levelRules.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {levelRules.map((r) => (
                        <Badge
                          key={`${r.permission}-${r.targetType}-${r.targetId}`}
                          variant="secondary"
                          className="flex items-center gap-1 pr-1"
                        >
                          {r.targetType === "divisi" ? (
                            <Building2 className="h-3 w-3" />
                          ) : (
                            <User className="h-3 w-3" />
                          )}
                          <span>{r.targetLabel}</span>
                          <button
                            type="button"
                            onClick={() =>
                              toggleRule(
                                r.permission,
                                r.targetType,
                                r.targetId,
                                r.targetLabel,
                              )
                            }
                            className="ml-0.5 rounded-full p-0.5 hover:bg-muted"
                            aria-label={`Hapus ${r.targetLabel}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                  )}

                  {isPicking && (
                    <div className="mt-2 space-y-2 rounded-md border bg-background p-2">
                      <Input
                        placeholder="Cari divisi atau nama pegawai..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="h-8 text-sm"
                      />
                      <div className="max-h-44 overflow-y-auto space-y-1">
                        {filteredCandidates.map((c) => {
                          const selected = levelRules.some(
                            (r) =>
                              r.targetType === c.targetType &&
                              r.targetId === c.targetId,
                          );
                          return (
                            <button
                              key={`${c.targetType}-${c.targetId}`}
                              type="button"
                              onClick={() =>
                                toggleRule(
                                  meta.key,
                                  c.targetType,
                                  c.targetId,
                                  c.targetLabel,
                                )
                              }
                              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {c.targetType === "divisi" ? (
                                  <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                                ) : (
                                  <User className="h-4 w-4 shrink-0 text-muted-foreground" />
                                )}
                                <div className="truncate">
                                  <span className="font-medium">{c.targetLabel}</span>
                                  <span className="ml-2 text-xs text-muted-foreground">
                                    {c.subLabel}
                                  </span>
                                </div>
                              </div>
                              {selected && <Check className="h-4 w-4 text-primary shrink-0" />}
                            </button>
                          );
                        })}
                        {filteredCandidates.length === 0 && (
                          <p className="py-3 text-center text-xs text-muted-foreground">
                            Tidak ada hasil yang cocok.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Batal
          </Button>
          <Button type="button" onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Simpan Akses
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
