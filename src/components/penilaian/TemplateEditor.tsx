"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { BAGIAN_LABEL, persen } from "@/lib/performance/labels";
import { activatePerformanceTemplate, savePerformanceTemplateDraft } from "@/server/actions/performance";
import { usePerformanceAction } from "./use-performance-action";

type Bagian = "tugas" | "perilaku";
type Row = { key: string; bagian: Bagian; uraian: string; bobot: string };

const toBp = (bobot: string) => Math.round(Number(bobot.replace(",", ".")) * 100);

export function TemplateEditor({
  subjectUserId,
  draftId,
  initialItems,
}: {
  subjectUserId: string;
  draftId: number | null;
  initialItems: { bagian: Bagian; uraian: string; bobotBp: number }[];
}) {
  const { pending, run } = usePerformanceAction();
  const [rows, setRows] = useState<Row[]>(() =>
    initialItems.map((item) => ({ key: crypto.randomUUID(), bagian: item.bagian, uraian: item.uraian, bobot: String(item.bobotBp / 100) })),
  );
  const [dirty, setDirty] = useState(false);

  const change = (next: Row[]) => {
    setRows(next);
    setDirty(true);
  };
  const patch = (key: string, values: Partial<Row>) => change(rows.map((row) => (row.key === key ? { ...row, ...values } : row)));
  const total = (bagian: Bagian) => rows.filter((row) => row.bagian === bagian).reduce((sum, row) => sum + (toBp(row.bobot) || 0), 0);
  const valid = rows.length > 0 && rows.every((row) => row.uraian.trim() && toBp(row.bobot) >= 1 && toBp(row.bobot) <= 10000);
  const complete = total("tugas") === 10000 && total("perilaku") === 10000;

  return (
    <div className="space-y-6">
      {(["tugas", "perilaku"] as const).map((bagian) => (
        <section key={bagian} className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{BAGIAN_LABEL[bagian]}</h2>
            <span className={total(bagian) === 10000 ? "text-sm" : "text-sm font-semibold text-destructive"}>
              Total bobot: {persen(total(bagian))}
            </span>
          </div>
          {rows.filter((row) => row.bagian === bagian).map((row, index) => (
            <div key={row.key} className="flex items-start gap-2">
              <span className="w-6 pt-2 text-sm">{index + 1}</span>
              <Textarea className="min-h-10 flex-1" aria-label={`Uraian ${bagian} ${index + 1}`} value={row.uraian}
                onChange={(event) => patch(row.key, { uraian: event.target.value })} />
              <Input className="w-20" inputMode="decimal" aria-label={`Bobot persen ${bagian} ${index + 1}`} value={row.bobot}
                onChange={(event) => patch(row.key, { bobot: event.target.value })} />
              <span className="pt-2 text-sm">%</span>
              <Button variant="ghost" size="icon" aria-label={`Hapus ${bagian} ${index + 1}`}
                onClick={() => change(rows.filter((other) => other.key !== row.key))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button variant="outline" size="sm"
            onClick={() => change([...rows, { key: crypto.randomUUID(), bagian, uraian: "", bobot: "" }])}>
            <Plus className="h-4 w-4" /> Tambah kriteria
          </Button>
        </section>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={pending || !valid}
          onClick={() => run(
            () => savePerformanceTemplateDraft({
              subjectUserId,
              items: rows.map((row) => ({ bagian: row.bagian, uraian: row.uraian, bobotBp: toBp(row.bobot) })),
            }),
            "Draf tersimpan.",
            () => setDirty(false),
          )}>
          Simpan draf
        </Button>
        <Button disabled={pending || dirty || !draftId || !complete}
          onClick={() => run(() => activatePerformanceTemplate({ templateId: draftId }), "Template aktif.")}>
          Aktifkan
        </Button>
        {!complete && <span className="text-sm text-muted-foreground">Total tiap bagian harus 100% untuk diaktifkan.</span>}
      </div>
    </div>
  );
}
