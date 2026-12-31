"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useCallback, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { angka, NILAI_RENDAH, STATUS_LABEL, type PERAN_LABEL } from "@/lib/performance/labels";
import {
  acknowledgePerformanceAssessments,
  approvePerformanceAssessment,
  approvePerformanceAssessments,
  submitPerformanceAssessments,
} from "@/server/actions/performance";
import type { Overview } from "@/server/lib/performance/service";
import { AssessmentForm } from "./AssessmentForm";
import { ConfirmDialog, type ConfirmState } from "./ConfirmDialog";
import { usePerformanceAction } from "./use-performance-action";

type Row = Overview["rows"][number];
type Peran = keyof typeof PERAN_LABEL;

const TURN: Partial<Record<Peran, Row["status"]>> = { penilai: "draft", reviewer: "submitted", mengetahui: "reviewed" };
const TURN_TITLE: Partial<Record<Peran, string>> = {
  penilai: "Perlu Anda isi atau ajukan",
  reviewer: "Perlu Anda periksa",
  mengetahui: "Perlu Anda sahkan",
};

/** Hal yang patut dilihat tanpa membuka rincian. */
export function recapFlags({ items, nilaiAwal, catatan }: Pick<Row, "items" | "nilaiAwal" | "catatan">) {
  const empty = items.filter((item) => item.nilai === null).length;
  const low = items.filter((item) => item.nilai !== null && item.nilai < NILAI_RENDAH).length;
  const changed = items.filter((item) => nilaiAwal[item.id] !== undefined && nilaiAwal[item.id] !== item.nilai).length;
  const notes = items.filter((item) => item.catatan).length + (catatan ? 1 : 0);
  return [
    empty && `${empty} belum dinilai`,
    low && `${low} nilai di bawah ${NILAI_RENDAH}`,
    changed && `${changed} nilai diubah`,
    notes && `${notes} catatan`,
  ].filter((flag): flag is string => Boolean(flag));
}

export function AssessmentRecap({ rows, peran }: { rows: Row[]; peran: Peran }) {
  const { pending, run } = usePerformanceAction();
  // Rincian yang pernah dibuka tetap terpasang agar isian yang belum disimpan tidak hilang saat ditutup.
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const markDirty = useCallback((id: string, value: boolean) =>
    setDirty((state) => (Boolean(state[id]) === value ? state : { ...state, [id]: value })), []);

  const mine = rows.filter((row) => row.status === TURN[peran]);
  const others = rows.filter((row) => row.status !== TURN[peran]);
  const ready = peran === "penilai" ? mine.filter((row) => row.items.every((item) => item.nilai !== null)) : mine;
  const unsaved = ready.some((row) => dirty[row.id]);
  const steps = ready.map((row) => ({ assessmentId: row.id, revision: row.revision }));
  const names = ready.map((row) => row.nama).join(", ");
  // Hanya peringatan: reviewer tetap boleh melanjutkan.
  const unseen = ready.flatMap((row) => {
    const flags = recapFlags(row);
    return opened[row.id] === undefined && flags.length > 0 ? [`${row.nama} (${flags.join(", ")})`] : [];
  });
  const unseenWarning = unseen.length > 0
    ? `\n\nPerhatian: ${unseen.length} penilaian bertanda belum dibuka di halaman ini:\n${unseen.join("\n")}`
    : "";

  const list = (group: Row[]) => (
    <ul className="divide-y rounded-xl border">
      {group.map((row) => {
        const flags = recapFlags(row);
        const open = opened[row.id] === true;
        return (
          <li key={row.id}>
            <div className="flex flex-col gap-2 p-3 md:flex-row md:items-center">
              <button type="button" aria-expanded={open} aria-controls={`rincian-${row.id}`}
                className="flex min-h-11 min-w-0 flex-1 items-start gap-2 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                onClick={() => setOpened((state) => ({ ...state, [row.id]: !open }))}>
                <ChevronRight aria-hidden className={`mt-0.5 size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`} />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">{row.nama}</span>
                    <Badge variant="outline">{STATUS_LABEL[row.status]}</Badge>
                    {dirty[row.id] && <Badge variant="destructive">Belum disimpan</Badge>}
                  </span>
                  <span className="block text-sm">Tugas {angka(row.totalTugas)} · Perilaku {angka(row.totalPerilaku)}</span>
                  {flags.length > 0 && <span className="block text-sm text-muted-foreground">{flags.join(" · ")}</span>}
                </span>
              </button>
              <div className="flex gap-2 max-md:pl-6">
                {peran === "reviewer" && row.status === "submitted" && (
                  <Button size="sm" className="max-md:min-h-11 max-md:flex-1" disabled={pending || dirty[row.id]} aria-label={`Setujui ${row.nama}`}
                    onClick={() => setConfirmState({
                      title: "Setujui penilaian",
                      description: `Setujui penilaian ${row.nama}?`,
                      confirmLabel: "Setujui",
                      onConfirm: () => run(() => approvePerformanceAssessment({ assessmentId: row.id, revision: row.revision }), "Disetujui."),
                    })}>
                    Setujui
                  </Button>
                )}
                <Button asChild size="sm" variant="outline" className="max-md:min-h-11 max-md:flex-1">
                  <Link href={`/penilaian/${row.id}`} prefetch={false} aria-label={`Riwayat ${row.nama}`}>
                    {peran === "pemantau" ? "Riwayat" : "Riwayat dan unduh"}
                  </Link>
                </Button>
              </div>
            </div>
            {opened[row.id] !== undefined && (
              <div id={`rincian-${row.id}`} hidden={!open} className="space-y-4 border-t bg-muted/20 p-3">
                {row.alasanKembali && row.status === "draft" && (
                  <p className="rounded-xl border border-destructive/40 p-3 text-sm">Dikembalikan reviewer: {row.alasanKembali}</p>
                )}
                <RecapForm key={row.revision} row={row} peran={peran} markDirty={markDirty} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );

  if (rows.length === 0) {
    return <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">Belum ada penilaian pada periode ini.</p>;
  }

  return (
    <>
      {TURN[peran] && (
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{TURN_TITLE[peran]} ({mine.length})</h2>
            {ready.length > 0 && (
              <Button className="max-md:min-h-11 max-md:w-full" disabled={pending || unsaved}
                onClick={() => {
                  if (peran === "penilai") {
                    setConfirmState({
                      title: "Ajukan penilaian ke reviewer",
                      description: `Ajukan ${ready.length} penilaian yang sudah lengkap ke reviewer?\n\n${names}`,
                      confirmLabel: `Ajukan (${ready.length})`,
                      onConfirm: () => run(() => submitPerformanceAssessments({ steps }), `${ready.length} penilaian diajukan.`),
                    });
                  } else if (peran === "reviewer") {
                    setConfirmState({
                      title: "Setujui semua penilaian",
                      description: `Setujui ${ready.length} penilaian? Semuanya akan diteruskan ke pihak mengetahui.\n\n${names}${unseenWarning}`,
                      confirmLabel: `Setujui (${ready.length})`,
                      onConfirm: () => run(() => approvePerformanceAssessments({ steps }), `${ready.length} penilaian disetujui.`),
                    });
                  } else {
                    setConfirmState({
                      title: "Sahkan penilaian",
                      description: `Sahkan ${ready.length} penilaian? Semuanya akan terkunci.\n\n${names}`,
                      confirmLabel: `Sahkan (${ready.length})`,
                      onConfirm: () => run(() => acknowledgePerformanceAssessments({ steps }), `${ready.length} penilaian disahkan.`),
                    });
                  }
                }}>
                {peran === "penilai"
                  ? `Ajukan semua yang lengkap (${ready.length})`
                  : peran === "reviewer"
                    ? `Setujui semua (${ready.length})`
                    : `Sahkan semua (${ready.length})`}
              </Button>
            )}
          </div>
          {unsaved && <p className="text-sm text-muted-foreground">Simpan dulu perubahan yang belum disimpan.</p>}
          {mine.length > 0 ? list(mine) : <p className="rounded-xl border p-4 text-sm text-muted-foreground">Tidak ada yang menunggu Anda.</p>}
        </section>
      )}
      {others.length > 0 && (
        <section className="space-y-2">
          {TURN[peran] && <h2 className="text-base font-semibold">Lainnya ({others.length})</h2>}
          {list(others)}
        </section>
      )}
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />
    </>
  );
}

function RecapForm({ row, peran, markDirty }: { row: Row; peran: Peran; markDirty: (id: string, dirty: boolean) => void }) {
  const { id } = row;
  const onDirtyChange = useCallback((dirty: boolean) => markDirty(id, dirty), [id, markDirty]);
  return (
    <AssessmentForm id={id} revision={row.revision} status={row.status} peran={peran} catatan={row.catatan}
      items={row.items} nilaiAwal={row.nilaiAwal} onDirtyChange={onDirtyChange} />
  );
}
