"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createManualCalendarEvent,
  updateManualCalendarEvent,
  type CalendarFeedItem,
} from "@/server/actions/calendar";

interface ManualEventDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultDateIso: string;
  editingEvent: CalendarFeedItem | null;
  onSaved: (item: CalendarFeedItem, isEdit: boolean) => void;
}

export function ManualEventDialog({
  open,
  onOpenChange,
  defaultDateIso,
  editingEvent,
  onSaved,
}: ManualEventDialogProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<"rapat" | "reminder" | "other">("rapat");
  const [startDateIso, setStartDateIso] = useState(defaultDateIso);
  const [endDateIso, setEndDateIso] = useState(defaultDateIso);
  const [allDay, setAllDay] = useState(false);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [isPublic, setIsPublic] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingEvent) {
      setTitle(editingEvent.title);
      setDescription(editingEvent.description ?? "");
      setCategory(
        editingEvent.category === "rapat" ||
          editingEvent.category === "reminder" ||
          editingEvent.category === "other"
          ? editingEvent.category
          : "other",
      );
      setStartDateIso(editingEvent.startDateIso);
      setEndDateIso(editingEvent.endDateIso);
      setAllDay(editingEvent.allDay);
      setStartTime(editingEvent.startTime ?? "09:00");
      setEndTime(editingEvent.endTime ?? "10:00");
      setIsPublic(editingEvent.isPublic);
    } else {
      setTitle("");
      setDescription("");
      setCategory("rapat");
      setStartDateIso(defaultDateIso);
      setEndDateIso(defaultDateIso);
      setAllDay(false);
      setStartTime("09:00");
      setEndTime("10:00");
      setIsPublic(false);
    }
  }, [open, editingEvent, defaultDateIso]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Judul agenda wajib diisi");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        category,
        startDateIso,
        endDateIso: endDateIso >= startDateIso ? endDateIso : startDateIso,
        startTime: allDay ? null : startTime,
        endTime: allDay ? null : endTime,
        allDay,
        isPublic,
      };

      if (editingEvent) {
        const updated = await updateManualCalendarEvent(
          editingEvent.sourceId,
          payload,
        );
        toast.success("Agenda berhasil diperbarui");
        onSaved(updated, true);
      } else {
        const created = await createManualCalendarEvent(payload);
        toast.success("Agenda berhasil ditambahkan");
        onSaved(created, false);
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal menyimpan agenda",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] rounded-2xl">
        <DialogHeader>
          <DialogTitle>
            {editingEvent ? "Edit Agenda" : "Tambah Agenda Baru"}
          </DialogTitle>
          <DialogDescription>
            Tambahkan jadwal rapat, pengingat, atau catatan agenda lainnya ke kalender.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cal-title">Judul Agenda</Label>
            <Input
              id="cal-title"
              placeholder="Contoh: Rapat Koordinasi Mingguan"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Kategori</Label>
              <Select
                value={category}
                onValueChange={(v) =>
                  setCategory(v as "rapat" | "reminder" | "other")
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="rapat">Rapat</SelectItem>
                  <SelectItem value="reminder">Pengingat</SelectItem>
                  <SelectItem value="other">Lainnya</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-end pb-2">
              <div className="flex items-center gap-2">
                <Switch
                  id="cal-allday"
                  checked={allDay}
                  onCheckedChange={setAllDay}
                />
                <Label htmlFor="cal-allday" className="cursor-pointer text-sm">
                  Sepanjang hari
                </Label>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="cal-start-date">Tanggal Mulai</Label>
              <Input
                id="cal-start-date"
                type="date"
                value={startDateIso}
                onChange={(e) => {
                  setStartDateIso(e.target.value);
                  if (e.target.value > endDateIso) {
                    setEndDateIso(e.target.value);
                  }
                }}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cal-end-date">Tanggal Selesai</Label>
              <Input
                id="cal-end-date"
                type="date"
                value={endDateIso}
                min={startDateIso}
                onChange={(e) => setEndDateIso(e.target.value)}
                required
              />
            </div>
          </div>

          {!allDay && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="cal-start-time">Jam Mulai</Label>
                <Input
                  id="cal-start-time"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cal-end-time">Jam Selesai</Label>
                <Input
                  id="cal-end-time"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="cal-desc">Catatan / Deskripsi</Label>
            <Textarea
              id="cal-desc"
              placeholder="Opsional: lokasi, tautan meeting, atau catatan singkat..."
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/30 px-3.5 py-2.5">
            <div className="space-y-0.5">
              <Label htmlFor="cal-public" className="cursor-pointer text-sm font-medium">
                Tampilkan ke Semua Pegawai
              </Label>
              <p className="text-xs text-muted-foreground">
                Jika dimatikan, agenda ini hanya terlihat oleh Anda sendiri.
              </p>
            </div>
            <Switch
              id="cal-public"
              checked={isPublic}
              onCheckedChange={setIsPublic}
            />
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Batal
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editingEvent ? "Simpan Perubahan" : "Simpan Agenda"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
