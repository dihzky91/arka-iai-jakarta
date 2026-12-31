"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { sectionTotal } from "@/lib/performance/calc";
import { angka, BAGIAN_LABEL, persen, type PERAN_LABEL } from "@/lib/performance/labels";
import {
  acknowledgePerformanceAssessments,
  applyLatestPerformanceTemplate,
  approvePerformanceAssessment,
  reopenPerformanceAssessment,
  returnPerformanceAssessment,
  savePerformanceScores,
  submitPerformanceAssessments,
} from "@/server/actions/performance";
import { ConfirmDialog, type ConfirmState } from "./ConfirmDialog";
import { usePerformanceAction } from "./use-performance-action";

type Item = {
  id: number;
  bagian: "tugas" | "perilaku";
  urutan: number;
  uraian: string;
  bobotBp: number;
  nilai: number | null;
  catatan: string | null;
};

export type AssessmentFormProps = {
  id: string;
  revision: number;
  status: "draft" | "submitted" | "reviewed" | "acknowledged";
  peran: keyof typeof PERAN_LABEL;
  catatan: string | null;
  items: Item[];
  /** Nilai saat penilai mengajukan, per id kriteria. */
  nilaiAwal: Record<number, number | null>;
  /** Memberi tahu rekap bahwa ada perubahan yang belum disimpan. */
  onDirtyChange?: (dirty: boolean) => void;
};

const COLUMNS = "gap-2 p-3 lg:grid-cols-[2rem_1fr_6rem_4.5rem_5rem_14rem] lg:gap-3";

const EDITOR = { draft: "penilai", submitted: "reviewer", reviewed: "mengetahui", acknowledged: null } as const;

const toState = (items: Item[]) =>
  Object.fromEntries(items.map((item) => [item.id, { nilai: item.nilai === null ? "" : String(item.nilai), catatan: item.catatan ?? "" }]));

export function AssessmentForm({ id, revision, status, peran, catatan, items, nilaiAwal, onDirtyChange }: AssessmentFormProps) {
  const { pending, run } = usePerformanceAction();
  const fieldId = useId();
  const [scores, setScores] = useState(() => toState(items));
  const [note, setNote] = useState(catatan ?? "");
  const [alasan, setAlasan] = useState("");
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const editable = EDITOR[status] === peran;

  const current = items.map((item) => {
    const raw = scores[item.id]?.nilai ?? "";
    return { ...item, nilai: raw === "" ? null : Number(raw), catatan: scores[item.id]?.catatan || null };
  });
  const invalid = current.some((item) => item.nilai !== null && !(Number.isInteger(item.nilai) && item.nilai >= 0 && item.nilai <= 100));
  const dirty = useMemo(
    () => note !== (catatan ?? "") || JSON.stringify(scores) !== JSON.stringify(toState(items)),
    [note, catatan, scores, items],
  );
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  const complete = current.every((item) => item.nilai !== null);
  const step = { assessmentId: id, revision };
  const hasAwal = Object.keys(nilaiAwal).length > 0;

  const update = (itemId: number, field: "nilai" | "catatan", value: string) =>
    setScores((state) => ({ ...state, [itemId]: { ...state[itemId]!, [field]: value } }));

  return (
    <div className="space-y-6">
      {(["tugas", "perilaku"] as const).map((bagian) => (
        <section key={bagian} className="space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-base font-semibold">{BAGIAN_LABEL[bagian]}</h2>
            <p className="shrink-0 text-sm font-semibold">
              Jumlah: <span data-testid={`total-${bagian}`}>{angka(invalid ? null : sectionTotal(current, bagian))}</span>
            </p>
          </div>
          {/* Satu DOM untuk semua layar: kartu di ponsel, baris berkolom mulai lg. */}
          <div className="rounded-xl border text-sm">
            <div aria-hidden className={`hidden bg-muted/50 font-medium lg:grid ${COLUMNS}`}>
              <span>No</span><span>Keterangan</span><span>Nilai</span><span>Bobot</span><span>Terbobot</span><span>Catatan</span>
            </div>
            <ul className="divide-y lg:border-t">
              {current.filter((item) => item.bagian === bagian).map((item) => (
                <li key={item.id} className={`grid ${COLUMNS} grid-cols-[1.5rem_1fr_1fr] items-start`}>
                  <span>{item.urutan}</span>
                  <p className="col-span-2 whitespace-pre-line break-words lg:col-span-1">{item.uraian}</p>
                  <div className="col-start-2 lg:col-start-auto">
                    <Input type="number" inputMode="numeric" min={0} max={100} step={1} disabled={!editable || pending}
                      placeholder="Nilai" aria-label={`Nilai ${bagian} ${item.urutan}`}
                      value={scores[item.id]?.nilai ?? ""}
                      onChange={(event) => update(item.id, "nilai", event.target.value)} />
                    {hasAwal && nilaiAwal[item.id] !== undefined && nilaiAwal[item.id] !== item.nilai && (
                      <p className="mt-1 text-xs text-muted-foreground">Nilai awal: {nilaiAwal[item.id] ?? "-"}</p>
                    )}
                  </div>
                  <span className="text-muted-foreground max-lg:hidden">{persen(item.bobotBp)}</span>
                  <span className="max-lg:hidden">{angka(item.nilai === null ? null : (item.nilai * item.bobotBp) / 10000)}</span>
                  <p className="self-center text-muted-foreground lg:hidden">
                    × {persen(item.bobotBp)} = {angka(item.nilai === null ? null : (item.nilai * item.bobotBp) / 10000)}
                  </p>
                  {(editable || item.catatan) && (
                    <div className="col-span-2 col-start-2 lg:col-span-1 lg:col-start-auto">
                      <Input disabled={!editable || pending} placeholder="Catatan (opsional)" aria-label={`Catatan ${bagian} ${item.urutan}`}
                        value={scores[item.id]?.catatan ?? ""}
                        onChange={(event) => update(item.id, "catatan", event.target.value)} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}

      <div className="space-y-1">
        <Label htmlFor={`${fieldId}-catatan`}>Catatan umum</Label>
        <Textarea id={`${fieldId}-catatan`} disabled={!editable || pending} value={note} onChange={(event) => setNote(event.target.value)} />
      </div>

      {invalid && <p className="text-sm text-destructive">Nilai harus bilangan bulat 0 sampai 100.</p>}
      {editable && dirty && <p className="text-sm text-muted-foreground">Simpan perubahan sebelum melanjutkan ke langkah berikutnya.</p>}

      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={pending || invalid || !dirty}
            onClick={() => run(() => savePerformanceScores({
              ...step,
              catatan: note || null,
              scores: current.map((item) => ({ itemId: item.id, nilai: item.nilai, catatan: item.catatan })),
            }), "Tersimpan.")}>
            Simpan
          </Button>
          {status === "draft" && (
            <>
              <Button disabled={pending || dirty || !complete}
                onClick={() => run(() => submitPerformanceAssessments({ steps: [step] }), "Diajukan ke reviewer.")}>
                Ajukan ke reviewer
              </Button>
              <Button variant="ghost" disabled={pending || dirty}
                onClick={() => run(() => applyLatestPerformanceTemplate(step), "Template terbaru diterapkan.")}>
                Terapkan template terbaru
              </Button>
            </>
          )}
          {status === "submitted" && (
            <Button disabled={pending || dirty}
              onClick={() => run(() => approvePerformanceAssessment(step), "Disetujui.")}>
              Setujui
            </Button>
          )}
          {status === "reviewed" && (
            <Button disabled={pending || dirty}
              onClick={() => setConfirmState({
                title: "Sahkan penilaian",
                description: "Tandai sudah mengetahui? Penilaian akan terkunci.",
                confirmLabel: "Mengetahui",
                onConfirm: () => run(() => acknowledgePerformanceAssessments({ steps: [step] }), "Penilaian selesai."),
              })}>
              Mengetahui
            </Button>
          )}
        </div>
      )}

      {peran === "reviewer" && (status === "submitted" || status === "acknowledged") && (
        <div className="space-y-2 rounded-xl border p-4">
          <Label htmlFor={`${fieldId}-alasan`}>{status === "submitted" ? "Alasan mengembalikan ke penilai" : "Alasan membuka kembali"}</Label>
          <Textarea id={`${fieldId}-alasan`} value={alasan} onChange={(event) => setAlasan(event.target.value)} />
          <Button variant="outline" disabled={pending || alasan.trim().length < 5 || (editable && dirty)}
            onClick={() => run<unknown>(
              () => (status === "submitted" ? returnPerformanceAssessment : reopenPerformanceAssessment)({ ...step, alasan }),
              status === "submitted" ? "Dikembalikan ke penilai." : "Dibuka kembali.",
              () => setAlasan(""),
            )}>
            {status === "submitted" ? "Kembalikan" : "Buka kembali"}
          </Button>
        </div>
      )}
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />
    </div>
  );
}
