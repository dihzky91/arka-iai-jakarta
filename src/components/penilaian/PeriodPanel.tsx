"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { periodLabel } from "@/lib/performance/labels";
import {
  closePerformancePeriod,
  createPerformanceAssessment,
  createPerformancePeriod,
} from "@/server/actions/performance";
import { ConfirmDialog, type ConfirmState } from "./ConfirmDialog";
import { usePerformanceAction } from "./use-performance-action";

type Period = { id: number; tahun: number; triwulan: number; status: "open" | "closed" };

export function PeriodPanel({
  periods,
  selected,
  subjects,
  canCreateAssessment,
  canManagePeriod,
}: {
  periods: Period[];
  selected: Period | null;
  subjects: { id: string; nama: string }[];
  canCreateAssessment: boolean;
  canManagePeriod: boolean;
}) {
  const router = useRouter();
  const { pending, run } = usePerformanceAction();
  const [tahun, setTahun] = useState("2026");
  const [triwulan, setTriwulan] = useState("4");
  const [subjectId, setSubjectId] = useState("");
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);

  return (
    <div className="space-y-4 rounded-xl border p-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label>Periode</Label>
          <Select value={selected ? String(selected.id) : ""} onValueChange={(id) => router.push(`/penilaian?periode=${id}`)}>
            <SelectTrigger className="w-60"><SelectValue placeholder="Belum ada periode" /></SelectTrigger>
            <SelectContent>
              {periods.map((period) => (
                <SelectItem key={period.id} value={String(period.id)}>
                  {periodLabel(period)}{period.status === "closed" ? " (ditutup)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {canManagePeriod && selected?.status === "open" && (
          <Button variant="outline" disabled={pending}
            onClick={() => setConfirmState({
              title: "Tutup periode",
              description: "Tutup periode? Penilaian baru tidak bisa dibuat lagi.",
              confirmLabel: "Tutup periode",
              destructive: true,
              onConfirm: () => run(() => closePerformancePeriod({ periodId: selected.id }), "Periode ditutup."),
            })}>
            Tutup periode
          </Button>
        )}
      </div>

      {canManagePeriod && <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="tahun">Tahun</Label>
          <Input id="tahun" type="number" className="w-28" value={tahun} onChange={(event) => setTahun(event.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>Triwulan</Label>
          <Select value={triwulan} onValueChange={setTriwulan}>
            <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
            <SelectContent>
              {["1", "2", "3", "4"].map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button variant="outline" disabled={pending}
          onClick={() => run(
            () => createPerformancePeriod({ tahun: Number(tahun), triwulan: Number(triwulan) }),
            "Periode dibuat.",
            ({ id }) => `/penilaian?periode=${id}`,
          )}>
          Buat periode
        </Button>
      </div>}

      {canCreateAssessment && selected?.status === "open" && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label>Pegawai</Label>
            <Select value={subjectId} onValueChange={setSubjectId}>
              <SelectTrigger className="w-72">
                <SelectValue placeholder={subjects.length ? "Pilih pegawai" : "Tidak ada yang belum dinilai"} />
              </SelectTrigger>
              <SelectContent>
                {subjects.map((subject) => <SelectItem key={subject.id} value={subject.id}>{subject.nama}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button disabled={pending || !subjectId}
            onClick={() => run(
              () => createPerformanceAssessment({ periodId: selected.id, subjectUserId: subjectId }),
              "Penilaian dibuat.",
              ({ id }) => `/penilaian/${id}`,
            )}>
            Mulai penilaian
          </Button>
        </div>
      )}
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />
    </div>
  );
}
