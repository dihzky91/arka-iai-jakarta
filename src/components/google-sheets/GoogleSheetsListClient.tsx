"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Building2,
  Check,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Plus,
  Search,
  Shield,
  Trash2,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { Textarea } from "@/components/ui/textarea";
import {
  createOrLinkGoogleSheet,
  deleteGoogleSheetRecord,
  getGoogleSheetAccessRules,
  listGoogleSheets,
  updateGoogleSheetAccess,
  type GoogleSheetItemDTO,
} from "@/server/actions/googleSheets";

interface PickerOptions {
  divisi: Array<{ id: string; label: string }>;
  users: Array<{ id: string; label: string; email: string }>;
}

interface GoogleSheetsListClientProps {
  initialSheets: GoogleSheetItemDTO[];
  canCreate: boolean;
  isGoogleAuthorized: boolean;
  pickerOptions: PickerOptions;
}

export function GoogleSheetsListClient({
  initialSheets,
  canCreate,
  isGoogleAuthorized,
  pickerOptions,
}: GoogleSheetsListClientProps) {
  const [sheets, setSheets] = useState<GoogleSheetItemDTO[]>(initialSheets);
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);

  const [mode, setMode] = useState<"link" | "create">("link");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [urlOrId, setUrlOrId] = useState("");
  const [isPublicRead, setIsPublicRead] = useState(true);
  const [saving, setSaving] = useState(false);

  // Access modal state
  const [accessSheet, setAccessSheet] = useState<GoogleSheetItemDTO | null>(null);
  const [accessPublicRead, setAccessPublicRead] = useState(true);
  const [accessRules, setAccessRules] = useState<
    Array<{
      targetType: "divisi" | "user";
      targetId: string;
      targetLabel: string;
      permission: "manage" | "view";
    }>
  >([]);
  const [accessSearch, setAccessSearch] = useState("");
  const [savingAccess, setSavingAccess] = useState(false);

  const filteredSheets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sheets;
    return sheets.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.description ?? "").toLowerCase().includes(q) ||
        s.createdByName.toLowerCase().includes(q),
    );
  }, [sheets, search]);

  const refreshList = async () => {
    const res = await listGoogleSheets();
    setSheets(res.sheets);
  };

  const handleCreateOrLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { warning } = await createOrLinkGoogleSheet({
        mode,
        title,
        description,
        urlOrId: mode === "link" ? urlOrId : undefined,
        isPublicRead,
      });
      toast.success(
        mode === "create"
          ? "Google Spreadsheet baru berhasil dibuat."
          : "Google Spreadsheet berhasil ditautkan.",
      );
      if (warning) toast.warning(warning);
      setAddOpen(false);
      setTitle("");
      setDescription("");
      setUrlOrId("");
      await refreshList();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan spreadsheet.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (sheet: GoogleSheetItemDTO) => {
    if (!confirm(`Hapus "${sheet.title}" dari daftar ARKA?`)) return;
    try {
      const { warning } = await deleteGoogleSheetRecord(sheet.id);
      if (warning) toast.warning(`${warning} Cabut akses langsung di Google Sheets.`);
      toast.success("Spreadsheet dihapus dari daftar ARKA.");
      await refreshList();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus.");
    }
  };

  const openAccessModal = async (sheet: GoogleSheetItemDTO) => {
    try {
      const rules = await getGoogleSheetAccessRules(sheet.id);
      setAccessSheet(sheet);
      setAccessPublicRead(sheet.isPublicRead);
      setAccessRules(
        rules.map((r) => ({
          targetType: r.targetType,
          targetId: r.targetId,
          targetLabel: r.targetLabel,
          permission: r.permission,
        })),
      );
      setAccessSearch("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memuat akses.");
    }
  };

  const filteredAccessCandidates = useMemo(() => {
    const q = accessSearch.trim().toLowerCase();
    const divItems = pickerOptions.divisi
      .filter((d) => !q || d.label.toLowerCase().includes(q))
      .map((d) => ({ targetType: "divisi" as const, targetId: d.id, label: d.label }));
    const userItems = pickerOptions.users
      .filter(
        (u) =>
          !q ||
          u.label.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q),
      )
      .map((u) => ({ targetType: "user" as const, targetId: u.id, label: u.label }));
    return [...divItems, ...userItems].slice(0, 20);
  }, [pickerOptions, accessSearch]);

  const toggleAccessCandidate = (
    targetType: "divisi" | "user",
    targetId: string,
    targetLabel: string,
  ) => {
    setAccessRules((prev) => {
      const exists = prev.some(
        (r) => r.targetType === targetType && r.targetId === targetId,
      );
      if (exists) {
        return prev.filter(
          (r) => !(r.targetType === targetType && r.targetId === targetId),
        );
      }
      return [...prev, { targetType, targetId, targetLabel, permission: "view" }];
    });
  };

  const handleSaveAccess = async () => {
    if (!accessSheet) return;
    setSavingAccess(true);
    try {
      const { warning } = await updateGoogleSheetAccess({
        sheetRecordId: accessSheet.id,
        isPublicRead: accessPublicRead,
        rules: accessRules.map((r) => ({
          targetType: r.targetType,
          targetId: r.targetId,
          permission: r.permission,
        })),
      });
      toast.success("Akses spreadsheet berhasil diperbarui.");
      if (warning) toast.warning(warning);
      setAccessSheet(null);
      await refreshList();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan akses.");
    } finally {
      setSavingAccess(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Cari spreadsheet..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>

        {canCreate && (
          <Button onClick={() => setAddOpen(true)} className="min-h-10">
            <Plus className="mr-2 h-4 w-4" />
            Add spreadsheet
          </Button>
        )}
      </div>

      {filteredSheets.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <FileSpreadsheet className="mb-2 h-10 w-10 text-muted-foreground/40" />
            <p className="text-sm font-medium">Belum ada Google Spreadsheet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Tambahkan tautan Google Sheets atau buat baru untuk diakses tim.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Title</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                  <th className="px-4 py-3 font-medium">Created by</th>
                  <th className="px-4 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredSheets.map((sheet) => (
                  <tr key={sheet.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3 font-medium">
                      <Link
                        href={`/google-sheets/${sheet.id}`}
                        className="text-primary hover:underline"
                      >
                        {sheet.title}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {sheet.description || "—"}
                    </td>
                    <td className="px-4 py-3">{sheet.createdByName}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <Button size="icon" variant="ghost" asChild title="Buka di Google Sheets">
                          <a href={sheet.sheetUrl} target="_blank" rel="noreferrer">
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        </Button>
                        {sheet.canManage && (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => openAccessModal(sheet)}
                              title="Atur akses"
                            >
                              <Shield className="h-4 w-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="text-destructive"
                              onClick={() => handleDelete(sheet)}
                              title="Hapus"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="space-y-3 md:hidden">
            {filteredSheets.map((sheet) => (
              <Card key={sheet.id}>
                <CardContent className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      href={`/google-sheets/${sheet.id}`}
                      className="font-semibold text-primary hover:underline"
                    >
                      {sheet.title}
                    </Link>
                    <a
                      href={sheet.sheetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded p-1 text-muted-foreground hover:bg-muted"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </div>
                  {sheet.description && (
                    <p className="text-xs text-muted-foreground">{sheet.description}</p>
                  )}
                  <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                    <span>Oleh {sheet.createdByName}</span>
                    {sheet.canManage && (
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openAccessModal(sheet)}
                        >
                          <Shield className="mr-1 h-3.5 w-3.5" />
                          Akses
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => handleDelete(sheet)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Add Spreadsheet Modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Tambah Google Spreadsheet</DialogTitle>
            <DialogDescription>
              Tautkan spreadsheet yang sudah ada atau buat spreadsheet baru via Google API.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateOrLink} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={mode === "link" ? "default" : "outline"}
                onClick={() => setMode("link")}
              >
                Tautkan URL / ID
              </Button>
              <Button
                type="button"
                variant={mode === "create" ? "default" : "outline"}
                onClick={() => setMode("create")}
                disabled={!isGoogleAuthorized}
                title={
                  !isGoogleAuthorized
                    ? "Hubungkan OAuth Google di Pengaturan terlebih dahulu"
                    : undefined
                }
              >
                Buat Baru via API
              </Button>
            </div>

            <div className="space-y-2">
              <Label htmlFor="sheet-title">Title</Label>
              <Input
                id="sheet-title"
                required
                placeholder="Contoh: Jadwal PPL 2026"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            {mode === "link" && (
              <div className="space-y-2">
                <Label htmlFor="sheet-url">URL atau Spreadsheet ID</Label>
                <Input
                  id="sheet-url"
                  required
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  value={urlOrId}
                  onChange={(e) => setUrlOrId(e.target.value)}
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="sheet-desc">Description (opsional)</Label>
              <Textarea
                id="sheet-desc"
                rows={2}
                placeholder="Keterangan singkat spreadsheet..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <Label className="text-sm font-medium">Terbuka untuk Semua Pegawai</Label>
                <p className="text-xs text-muted-foreground">
                  Jika dimatikan, atur akses divisi/pegawai lewat tombol Manage access.
                </p>
              </div>
              <Switch checked={isPublicRead} onCheckedChange={setIsPublicRead} />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Simpan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Manage Access Sheet Modal */}
      <Dialog
        open={Boolean(accessSheet)}
        onOpenChange={(open) => !open && setAccessSheet(null)}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Akses: {accessSheet?.title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-xs text-muted-foreground">
              {accessSheet?.isManaged
                ? "Izin ini ikut diterapkan di Google. Simpan ulang jika anggota divisi berubah."
                : "Spreadsheet tautan: aturan ini hanya mengatur tampilan di ARKA. Izin buka dan edit diatur di Google Sheets."}
            </p>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <Label className="text-sm font-medium">Terbuka untuk Semua Pegawai</Label>
              <Switch
                checked={accessPublicRead}
                onCheckedChange={setAccessPublicRead}
              />
            </div>

            <div className="space-y-2">
              <Label>Divisi / Pegawai Tertentu</Label>
              {accessRules.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {accessRules.map((r) => (
                    <Badge
                      key={`${r.targetType}-${r.targetId}`}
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
                          setAccessRules((prev) =>
                            prev.map((x) =>
                              x.targetType === r.targetType && x.targetId === r.targetId
                                ? { ...x, permission: x.permission === "view" ? "manage" : "view" }
                                : x,
                            ),
                          )
                        }
                        className="rounded border px-1 text-[10px] hover:bg-muted"
                        title="Klik untuk mengganti izin"
                      >
                        {r.permission === "manage" ? "Edit" : "Lihat"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          toggleAccessCandidate(r.targetType, r.targetId, r.targetLabel)
                        }
                        className="ml-0.5 rounded-full p-0.5 hover:bg-muted"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}

              <Input
                placeholder="Cari divisi atau pegawai..."
                value={accessSearch}
                onChange={(e) => setAccessSearch(e.target.value)}
              />
              <div className="max-h-44 overflow-y-auto rounded-md border p-1">
                {filteredAccessCandidates.map((c) => {
                  const selected = accessRules.some(
                    (r) => r.targetType === c.targetType && r.targetId === c.targetId,
                  );
                  return (
                    <button
                      key={`${c.targetType}-${c.targetId}`}
                      type="button"
                      onClick={() =>
                        toggleAccessCandidate(c.targetType, c.targetId, c.label)
                      }
                      className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
                    >
                      <span className="flex items-center gap-2 truncate">
                        {c.targetType === "divisi" ? (
                          <Building2 className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <User className="h-4 w-4 text-muted-foreground" />
                        )}
                        <span className="truncate">{c.label}</span>
                      </span>
                      {selected && <Check className="h-4 w-4 text-primary" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccessSheet(null)}>
              Batal
            </Button>
            <Button onClick={handleSaveAccess} disabled={savingAccess}>
              {savingAccess && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
