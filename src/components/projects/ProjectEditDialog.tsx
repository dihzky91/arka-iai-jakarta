"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { HtmlEditor } from "@/components/ui/html-editor";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  PROJECT_STATUSES,
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
  TIPE_PELAKSANAAN,
  type ProjectStatus,
  type ProjectType,
  type TipePelaksanaan,
} from "@/lib/project-constants";
import { statusLabel } from "@/lib/project-display-utils";
import {
  getProjectById,
  updateProject,
  type ProjectDetailRow,
} from "@/server/actions/projects";

export function ProjectEditDialog({
  project,
  open,
  onOpenChange,
  onUpdated,
}: {
  project: ProjectDetailRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: (next: ProjectDetailRow) => void;
}) {
  const [title, setTitle] = useState(project.title);
  const [type, setType] = useState<ProjectType>(project.type);
  const [status, setStatus] = useState<ProjectStatus>(project.status);
  const [description, setDescription] = useState(project.description ?? "");
  const [startDate, setStartDate] = useState(project.startDate ?? "");
  const [endDate, setEndDate] = useState(project.endDate ?? "");
  const [waktuMulai, setWaktuMulai] = useState(project.waktuMulai ?? "");
  const [waktuSelesai, setWaktuSelesai] = useState(project.waktuSelesai ?? "");
  const [tipePelaksanaan, setTipePelaksanaan] = useState<string>(
    project.tipePelaksanaan ?? "__none__",
  );
  const [lokasi, setLokasi] = useState(project.lokasi ?? "");
  const [skpMode, setSkpMode] = useState<"auto" | "manual">(
    project.skpMode === "manual" ? "manual" : "auto",
  );
  const [skp, setSkp] = useState(project.skp ?? "");
  const [halfDaySkp, setHalfDaySkp] = useState<string>(project.halfDaySkp ?? "__none__");
  const [priceMember, setPriceMember] = useState(project.priceMember ?? "");
  const [priceNonMember, setPriceNonMember] = useState(project.priceNonMember ?? "");
  const [maxPeserta, setMaxPeserta] = useState(
    project.maxPeserta != null ? String(project.maxPeserta) : "",
  );
  const [isWaitlistEnabled, setIsWaitlistEnabled] = useState(project.isWaitlistEnabled);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    setTitle(project.title);
    setType(project.type);
    setStatus(project.status);
    setDescription(project.description ?? "");
    setStartDate(project.startDate ?? "");
    setEndDate(project.endDate ?? "");
    setWaktuMulai(project.waktuMulai ?? "");
    setWaktuSelesai(project.waktuSelesai ?? "");
    setTipePelaksanaan(project.tipePelaksanaan ?? "__none__");
    setLokasi(project.lokasi ?? "");
    setSkpMode(project.skpMode === "manual" ? "manual" : "auto");
    setSkp(project.skp ?? "");
    setHalfDaySkp(project.halfDaySkp ?? "__none__");
    setPriceMember(project.priceMember ?? "");
    setPriceNonMember(project.priceNonMember ?? "");
    setMaxPeserta(project.maxPeserta != null ? String(project.maxPeserta) : "");
    setIsWaitlistEnabled(project.isWaitlistEnabled);
  }, [open, project]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Judul project wajib diisi.");
      return;
    }

    startTransition(async () => {
      const payload = {
        title: title.trim(),
        type,
        status,
        description: description || null,
        startDate: startDate || null,
        endDate: endDate || null,
        waktuMulai: waktuMulai || null,
        waktuSelesai: waktuSelesai || null,
        tipePelaksanaan:
          tipePelaksanaan === "__none__" ? null : (tipePelaksanaan as TipePelaksanaan),
        lokasi: lokasi.trim() || null,
        skpMode,
        skp: skpMode === "manual" && skp !== "" ? Number(skp) : null,
        halfDaySkp: halfDaySkp === "__none__" ? null : (halfDaySkp as "2" | "4"),
        priceMember: priceMember !== "" ? Number(priceMember) : null,
        priceNonMember: priceNonMember !== "" ? Number(priceNonMember) : null,
        maxPeserta: maxPeserta !== "" ? Number(maxPeserta) : null,
        isWaitlistEnabled,
        eventId: project.eventId,
        kelasUjianId: project.kelasUjianId,
        labelIds: project.labels.map((l) => l.id),
      };

      const result = await updateProject(project.id, payload);
      if (result.ok) {
        const refreshed = await getProjectById(project.id);
        if (refreshed) {
          onUpdated(refreshed);
        }
        toast.success("Detail project berhasil diperbarui.");
        onOpenChange(false);
      } else {
        toast.error(result.error);
      }
    });
  }

  const isSemnasManaged = project.semnasEventId != null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit Project</DialogTitle>
          <DialogDescription>
            Perbarui informasi utama, jadwal, pelaksanaan, harga, dan deskripsi project.
          </DialogDescription>
        </DialogHeader>

        {isSemnasManaged ? (
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-800 dark:border-indigo-800/60 dark:bg-indigo-950/30 dark:text-indigo-200">
            Project ini tersinkronisasi dari <strong>Semnas JKT</strong> (Event #{project.semnasEventId}).
            Judul, jadwal, lokasi, pelaksanaan, SKP, kapasitas, dan harga tiket otomatis mengikuti perubahan di Semnas.
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="edit-project-title">Judul Project</Label>
            <Input
              id="edit-project-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Judul project"
              disabled={isSemnasManaged}
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Tipe Project</Label>
              <Select value={type} onValueChange={(v) => setType(v as ProjectType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROJECT_TYPES.map((item) => (
                    <SelectItem key={item} value={item}>
                      {PROJECT_TYPE_LABELS[item] ?? item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as ProjectStatus)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROJECT_STATUSES.map((item) => (
                    <SelectItem key={item} value={item}>
                      {statusLabel(item)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="edit-start-date">Tanggal Mulai</Label>
              <Input
                id="edit-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                disabled={isSemnasManaged}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-end-date">Tanggal Selesai</Label>
              <Input
                id="edit-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                disabled={isSemnasManaged}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="edit-waktu-mulai">Waktu Mulai</Label>
              <Input
                id="edit-waktu-mulai"
                type="time"
                value={waktuMulai}
                onChange={(e) => setWaktuMulai(e.target.value)}
                disabled={isSemnasManaged}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-waktu-selesai">Waktu Selesai</Label>
              <Input
                id="edit-waktu-selesai"
                type="time"
                value={waktuSelesai}
                onChange={(e) => setWaktuSelesai(e.target.value)}
                disabled={isSemnasManaged}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Pelaksanaan</Label>
              <Select
                value={tipePelaksanaan}
                onValueChange={setTipePelaksanaan}
                disabled={isSemnasManaged}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Pilih pelaksanaan" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Belum ditentukan</SelectItem>
                  {TIPE_PELAKSANAAN.map((item) => (
                    <SelectItem key={item} value={item}>
                      {item.charAt(0).toUpperCase() + item.slice(1)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-lokasi">Lokasi / Link Meeting</Label>
              <Input
                id="edit-lokasi"
                value={lokasi}
                onChange={(e) => setLokasi(e.target.value)}
                placeholder="Zoom, URL meeting, atau alamat venue"
                disabled={isSemnasManaged}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-2">
              <Label>Mode SKP</Label>
              <Select
                value={skpMode}
                onValueChange={(v) => setSkpMode(v as "auto" | "manual")}
                disabled={isSemnasManaged}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Otomatis</SelectItem>
                  <SelectItem value="manual">Manual</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {skpMode === "manual" ? (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="edit-skp">Jumlah SKP</Label>
                <Input
                  id="edit-skp"
                  type="number"
                  step="0.5"
                  min="0"
                  value={skp}
                  onChange={(e) => setSkp(e.target.value)}
                  placeholder="Contoh: 7"
                  disabled={isSemnasManaged}
                />
              </div>
            ) : (
              <div className="space-y-2 sm:col-span-2">
                <Label>Opsi Half-Day SKP</Label>
                <Select
                  value={halfDaySkp}
                  onValueChange={setHalfDaySkp}
                  disabled={isSemnasManaged}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Default (hitung durasi)</SelectItem>
                    <SelectItem value="2">2 SKP</SelectItem>
                    <SelectItem value="4">4 SKP</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="edit-price-member">Harga Anggota (Rp)</Label>
              <Input
                id="edit-price-member"
                type="number"
                min="0"
                value={priceMember}
                onChange={(e) => setPriceMember(e.target.value)}
                placeholder="700000"
                disabled={isSemnasManaged}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-price-non-member">Non-Anggota (Rp)</Label>
              <Input
                id="edit-price-non-member"
                type="number"
                min="0"
                value={priceNonMember}
                onChange={(e) => setPriceNonMember(e.target.value)}
                placeholder="900000"
                disabled={isSemnasManaged}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-max-peserta">Kapasitas Peserta</Label>
              <Input
                id="edit-max-peserta"
                type="number"
                min="1"
                value={maxPeserta}
                onChange={(e) => setMaxPeserta(e.target.value)}
                placeholder="50"
                disabled={isSemnasManaged}
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border/60 px-3.5 py-2.5">
            <div>
              <Label htmlFor="edit-waitlist" className="text-sm font-medium">
                Aktifkan Waiting List
              </Label>
              <p className="text-xs text-muted-foreground">
                Izinkan pendaftar masuk antrean jika kapasitas penuh.
              </p>
            </div>
            <Switch
              id="edit-waitlist"
              checked={isWaitlistEnabled}
              onCheckedChange={setIsWaitlistEnabled}
            />
          </div>

          <div className="space-y-2">
            <Label>Deskripsi Project</Label>
            <HtmlEditor
              value={description}
              onChange={setDescription}
              placeholder="Tuliskan deskripsi, tujuan, atau silabus singkat project..."
              minHeight={140}
              maxHeight={260}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Batal
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Simpan Perubahan
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
