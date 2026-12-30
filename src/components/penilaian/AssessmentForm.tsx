"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { sectionTotal } from "@/lib/performance/calc";
import { BAGIAN_LABEL, persen, type PERAN_LABEL } from "@/lib/performance/labels";
import {
  acknowledgePerformanceAssessment,
  applyLatestPerformanceTemplate,
  approvePerformanceAssessment,
  reopenPerformanceAssessment,
  returnPerformanceAssessment,
  savePerformanceScores,
  submitPerformanceAssessment,
} from "@/server/actions/performance";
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
};

const EDITOR = { draft: "penilai", submitted: "reviewer", reviewed: "mengetahui", acknowledged: null } as const;

const toState = (items: Item[]) =>
  Object.fromEntries(items.map((item) => [item.id, { nilai: item.nilai === null ? "" : String(item.nilai), catatan: item.catatan ?? "" }]));

export function AssessmentForm({ id, revision, status, peran, catatan, items, nilaiAwal }: AssessmentFormProps) {
  const { pending, run } = usePerformanceAction();
  const [scores, setScores] = useState(() => toState(items));
  const [note, setNote] = useState(catatan ?? "");
  const [alasan, setAlasan] = useState("");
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
  const complete = current.every((item) => item.nilai !== null);
  const step = { assessmentId: id, revision };
  const hasAwal = Object.keys(nilaiAwal).length > 0;

  const update = (itemId: number, field: "nilai" | "catatan", value: string) =>
    setScores((state) => ({ ...state, [itemId]: { ...state[itemId]!, [field]: value } }));

  return (
    <div className="space-y-6">
      {(["tugas", "perilaku"] as const).map((bagian) => (
        <section key={bagian} className="space-y-2">
          <h2 className="text-base font-semibold">{BAGIAN_LABEL[bagian]}</h2>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="p-2 w-10">No</th>
                  <th className="p-2">Keterangan</th>
                  <th className="p-2 w-28">Nilai</th>
                  <th className="p-2 w-20">Bobot</th>
                  <th className="p-2 w-24">Terbobot</th>
                  <th className="p-2 w-56">Catatan</th>
                </tr>
              </thead>
              <tbody>
                {current.filter((item) => item.bagian === bagian).map((item) => (
                  <tr key={item.id} className="border-t align-top">
                    <td className="p-2">{item.urutan}</td>
                    <td className="p-2 whitespace-pre-line">{item.uraian}</td>
                    <td className="p-2">
                      <Input type="number" min={0} max={100} step={1} disabled={!editable || pending}
                        aria-label={`Nilai ${bagian} ${item.urutan}`}
                        value={scores[item.id]?.nilai ?? ""}
                        onChange={(event) => update(item.id, "nilai", event.target.value)} />
                      {hasAwal && nilaiAwal[item.id] !== undefined && nilaiAwal[item.id] !== item.nilai && (
                        <p className="mt-1 text-xs text-muted-foreground">Nilai awal: {nilaiAwal[item.id] ?? "-"}</p>
                      )}
                    </td>
                    <td className="p-2">{persen(item.bobotBp)}</td>
                    <td className="p-2">{item.nilai === null ? "-" : (item.nilai * item.bobotBp) / 10000}</td>
                    <td className="p-2">
                      <Input disabled={!editable || pending} aria-label={`Catatan ${bagian} ${item.urutan}`}
                        value={scores[item.id]?.catatan ?? ""}
                        onChange={(event) => update(item.id, "catatan", event.target.value)} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-muted/50 font-semibold">
                  <td className="p-2" colSpan={4}>Jumlah</td>
                  <td className="p-2" data-testid={`total-${bagian}`}>{invalid ? "-" : sectionTotal(current, bagian) ?? "-"}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      ))}

      <div className="space-y-1">
        <Label htmlFor="catatan">Catatan umum</Label>
        <Textarea id="catatan" disabled={!editable || pending} value={note} onChange={(event) => setNote(event.target.value)} />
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
                onClick={() => run(() => submitPerformanceAssessment(step), "Diajukan ke reviewer.")}>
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
              onClick={() => window.confirm("Tandai sudah mengetahui? Penilaian akan terkunci.") &&
                run(() => acknowledgePerformanceAssessment(step), "Penilaian selesai.")}>
              Mengetahui
            </Button>
          )}
        </div>
      )}

      {peran === "reviewer" && (status === "submitted" || status === "acknowledged") && (
        <div className="space-y-2 rounded-xl border p-4">
          <Label htmlFor="alasan">{status === "submitted" ? "Alasan mengembalikan ke penilai" : "Alasan membuka kembali"}</Label>
          <Textarea id="alasan" value={alasan} onChange={(event) => setAlasan(event.target.value)} />
          <Button variant="outline" disabled={pending || alasan.trim().length < 5 || (editable && dirty)}
            onClick={() => run(
              () => (status === "submitted" ? returnPerformanceAssessment : reopenPerformanceAssessment)({ ...step, alasan }),
              status === "submitted" ? "Dikembalikan ke penilai." : "Dibuka kembali.",
              () => setAlasan(""),
            )}>
            {status === "submitted" ? "Kembalikan" : "Buka kembali"}
          </Button>
        </div>
      )}
    </div>
  );
}
