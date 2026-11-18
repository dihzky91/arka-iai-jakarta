"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Calendar, Download, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createGlobalHoliday,
  deleteGlobalHoliday,
  importGlobalHolidaysFromExistingClasses,
} from "@/server/actions/jadwal-otomatis/holidays";
import type { GlobalHolidayRow } from "./MasterDataTypes";

interface MasterDataHolidaysTabProps {
  holidays: GlobalHolidayRow[];
  canManage: boolean;
}

const DAY_NAMES_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

function getDayNameId(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) return "";
  const dt = new Date(y, m - 1, d);
  return DAY_NAMES_ID[dt.getDay()] ?? "";
}

export function MasterDataHolidaysTab({ holidays, canManage }: MasterDataHolidaysTabProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [newDate, setNewDate] = useState("");
  const [newEndDate, setNewEndDate] = useState("");
  const [newName, setNewName] = useState("");
  const [selectedYear, setSelectedYear] = useState<string>("all");

  const availableYears = useMemo(() => {
    const years = Array.from(new Set(holidays.map((h) => h.year))).sort((a, b) => a - b);
    return years;
  }, [holidays]);

  const filteredHolidays = useMemo(() => {
    if (selectedYear === "all") return holidays;
    const yr = Number.parseInt(selectedYear, 10);
    return holidays.filter((h) => h.year === yr);
  }, [holidays, selectedYear]);

  function handleAddHoliday() {
    if (!newDate) {
      toast.error("Tanggal wajib diisi.");
      return;
    }
    if (!newName.trim()) {
      toast.error("Keterangan libur wajib diisi.");
      return;
    }

    startTransition(async () => {
      const res = await createGlobalHoliday({
        date: newDate,
        endDate: newEndDate || undefined,
        name: newName.trim(),
      });
      if (!res.ok) {
        toast.error(res.error ?? "Gagal menambahkan tanggal libur global.");
        return;
      }
      if (res.addedCount + res.updatedCount > 1) {
        toast.success(
          `${res.addedCount} tanggal libur global ditambahkan${res.updatedCount > 0 ? `, ${res.updatedCount} diperbarui` : ""}.`,
        );
      } else {
        toast.success(
          res.updated
            ? "Tanggal libur global diperbarui."
            : "Tanggal libur global berhasil ditambahkan.",
        );
      }
      setNewDate("");
      setNewEndDate("");
      setNewName("");
      router.refresh();
    });
  }

  function handleDeleteHoliday(id: string, date: string) {
    startTransition(async () => {
      const res = await deleteGlobalHoliday(id);
      if (!res.ok) {
        toast.error(res.error ?? "Gagal menghapus tanggal libur global.");
        return;
      }
      toast.success(`Tanggal libur ${date} dihapus dari daftar global.`);
      router.refresh();
    });
  }

  function handleImportFromExistingClasses() {
    startTransition(async () => {
      const res = await importGlobalHolidaysFromExistingClasses();
      if (!res.ok) {
        toast.error(res.error ?? "Gagal mengimpor tanggal eksklusi.");
        return;
      }
      if (res.importedCount === 0) {
        toast.info("Semua tanggal eksklusi dari kelas yang ada sudah terdaftar di Libur Global.");
      } else {
        toast.success(`Berhasil mengimpor ${res.importedCount} tanggal eksklusi ke Libur Global.`);
      }
      router.refresh();
    });
  }

  return (
    <Card className="rounded-[24px]">
      <CardHeader className="border-b border-border/60">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Tanggal Libur / Eksklusi Global</CardTitle>
            <CardDescription className="mt-1">
              Daftar tanggal libur ini akan otomatis dimuat ke daftar eksklusi saat membuat kelas baru (dan tetap bisa disesuaikan per kelas).
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {availableYears.length > 0 && (
              <Select value={selectedYear} onValueChange={setSelectedYear}>
                <SelectTrigger className="w-36 h-9">
                  <SelectValue placeholder="Filter Tahun" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Tahun</SelectItem>
                  {availableYears.map((yr) => (
                    <SelectItem key={yr} value={yr.toString()}>
                      Tahun {yr}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {canManage && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleImportFromExistingClasses}
                disabled={isPending}
              >
                <Download className="mr-2 h-4 w-4" />
                Salin dari Kelas yang Ada
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-6 space-y-6">
        {canManage && (
          <div className="rounded-2xl border border-border/60 bg-muted/20 p-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                  Tanggal Mulai Libur
                </label>
                <Input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  disabled={isPending}
                  className="bg-background"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                  Sampai Tanggal <span className="font-normal">(opsional, untuk rentang)</span>
                </label>
                <Input
                  type="date"
                  value={newEndDate}
                  min={newDate || undefined}
                  onChange={(e) => setNewEndDate(e.target.value)}
                  disabled={isPending}
                  className="bg-background"
                />
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Keterangan libur (mis. Imlek 1, Libur Idul Fitri, Hari Buruh)"
                disabled={isPending}
                className="flex-1 bg-background"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddHoliday();
                  }
                }}
              />
              <Button
                type="button"
                onClick={handleAddHoliday}
                disabled={isPending || !newDate || !newName.trim()}
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Tambah Libur Global
              </Button>
            </div>
          </div>
        )}

        {filteredHolidays.length === 0 ? (
          <EmptyState
            icon={Calendar}
            title="Belum ada tanggal libur global"
            description="Tambahkan tanggal libur nasional/eksklusi global di atas, atau klik 'Salin dari Kelas yang Ada' untuk menyalin tanggal eksklusi yang sudah pernah Anda input di kelas."
          />
        ) : (
          <div className="space-y-2">
            {filteredHolidays.map((holiday) => {
              const dayName = getDayNameId(holiday.date);
              const isWeekend = dayName === "Sabtu" || dayName === "Minggu";
              return (
                <div
                  key={holiday.id}
                  className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/15 px-4 py-3 transition-colors hover:bg-muted/30"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Badge variant="outline" className="font-mono text-xs">
                      {holiday.date}
                    </Badge>
                    <Badge variant={isWeekend ? "secondary" : "outline"} className="text-xs">
                      {dayName}
                    </Badge>
                    <span className="text-sm font-medium">{holiday.name}</span>
                  </div>
                  {canManage && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => handleDeleteHoliday(holiday.id, holiday.date)}
                      disabled={isPending}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
