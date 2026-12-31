import type { CSSProperties } from "react";
import { ChevronRight, Info, Lock, Minus, TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { angka, BAGIAN_LABEL, NILAI_RENDAH, periodLabel } from "@/lib/performance/labels";
import { lastChange, type Series } from "@/lib/performance/quarter-recap";
import type { QuarterRecapView } from "@/server/lib/performance/service";
import { Sparkline, TrendChart } from "./TrendChart";

const TONE = {
  up: { Icon: TrendingUp, className: "text-success" },
  down: { Icon: TrendingDown, className: "text-destructive" },
  info: { Icon: Info, className: "text-muted-foreground" },
} as const;

function Change({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">-</span>;
  if (value === 0) return <span className="inline-flex items-center gap-1 text-muted-foreground"><Minus aria-hidden className="size-3.5" />Tetap</span>;
  const { Icon, className } = TONE[value > 0 ? "up" : "down"];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap ${className}`}>
      <Icon aria-hidden className="size-3.5" />{value > 0 ? "+" : "−"}{angka(Math.abs(value))}
    </span>
  );
}

/** Versi ringkas untuk tabel: tanpa ikon, supaya ratusan baris tetap ringan. */
function changeText(value: number | null) {
  if (value === null) return "-";
  return value === 0 ? "Tetap" : `${value > 0 ? "+" : "−"}${angka(Math.abs(value))}`;
}

/** Angka per triwulan. Gaya baris dan sel diatur dari induknya agar HTML tetap kecil. Di ponsel nama berada di atas barisnya, sehingga tidak perlu digeser. */
function QuarterTable({ caption, labels, rows }: { caption: string; labels: string[]; rows: { name: string; values: Series }[] }) {
  const compare = labels.length > 1;
  return (
    <div role="table" aria-label={caption} className="divide-y rounded-xl border bg-background text-sm tabular-nums *:grid *:grid-cols-[repeat(var(--kolom),minmax(0,1fr))] *:gap-x-2 *:px-3 *:py-2 sm:*:grid-cols-[minmax(0,1fr)_repeat(var(--kolom),4.5rem)] sm:*:*:text-right [&>*>:first-child]:whitespace-pre-line [&>*>:first-child]:break-words [&>*>:first-child]:text-left! max-sm:[&>*>:first-child]:col-span-full"
      style={{ "--kolom": labels.length + (compare ? 1 : 0) } as CSSProperties}>
      <div role="row" className="text-xs font-medium text-muted-foreground">
        <span role="columnheader">{caption}</span>
        {labels.map((label) => <span key={label} role="columnheader">{label}</span>)}
        {compare && <span role="columnheader">Selisih</span>}
      </div>
      {rows.map((row, index) => {
        const change = lastChange(row.values);
        return (
        <div key={index} role="row">
          <span role="rowheader">{row.name}</span>
          {row.values.map((value, column) => (
            <span key={labels[column]} role="cell" className={value !== null && value < NILAI_RENDAH ? "font-semibold text-destructive" : undefined}>
              {angka(value)}
            </span>
          ))}
          {compare && <span role="cell" className={change ? TONE[change > 0 ? "up" : "down"].className : "text-muted-foreground"}>{changeText(change)}</span>}
        </div>
        );
      })}
    </div>
  );
}

function Stat({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border p-3">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <div className="text-sm">{children}</div>
    </div>
  );
}

export function QuarterRecap({ options, selected, recap }: QuarterRecapView) {
  if (!selected || !recap) {
    return (
      <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">
        Belum ada penilaian yang disahkan. Rekap terisi otomatis setelah Mengetahui mengesahkan penilaian.
      </p>
    );
  }
  const labels = recap.periods.map((period) => periodLabel(period).replace("Triwulan ", ""));
  const last = labels.length - 1;
  const pending = selected.total - selected.done;
  const previous = last > 0 ? labels[last - 1] : null;

  return (
    <>
      <nav aria-label="Triwulan" className="flex flex-wrap items-center gap-2">
        {options.map((period) => (
          <Button key={period.id} asChild size="sm" className="max-md:min-h-11" variant={period.id === selected.id ? "default" : "outline"}>
            <Link href={`/penilaian/rekap?periode=${period.id}`} prefetch={false} aria-current={period.id === selected.id ? "page" : undefined}>
              {periodLabel(period)}
            </Link>
          </Button>
        ))}
        <Badge variant="destructive"><Lock aria-hidden />Rahasia</Badge>
      </nav>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(["tugas", "perilaku"] as const).map((bagian) => (
          <Stat key={bagian} label={`Rata-rata ${bagian}`} value={angka(recap.averages[bagian][last]!)}>
            {previous ? <><Change value={lastChange(recap.averages[bagian])} /> <span className="text-muted-foreground">dari {previous}</span></>
              : <span className="text-muted-foreground">Triwulan pertama</span>}
          </Stat>
        ))}
        <Stat label="Sudah disahkan" value={`${selected.done} dari ${selected.total}`}>
          <span className="text-muted-foreground">{pending ? `${pending} belum dihitung` : "Semua dihitung"}</span>
        </Stat>
        <Stat label={`Nilai di bawah ${NILAI_RENDAH}`} value={String(recap.lowCount)}>
          <span className="text-muted-foreground">kriteria</span>
        </Stat>
      </div>

      {recap.insights.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-semibold">Perlu diperhatikan</h2>
          <ul className="divide-y rounded-xl border text-sm">
            {recap.insights.map(({ tone, text }) => {
              const { Icon, className } = TONE[tone];
              return <li key={text} className="flex items-start gap-2 p-3"><Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${className}`} />{text}</li>;
            })}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Perbandingan antar-triwulan</h2>
        {previous
          ? <TrendChart title="Rata-rata nilai per triwulan" labels={labels} {...recap.averages} />
          : <p className="text-sm text-muted-foreground">Ini triwulan pertama. Grafik perbandingan muncul setelah triwulan berikutnya disahkan.</p>}
        <QuarterTable caption="Rata-rata" labels={labels}
          rows={[{ name: "Tugas", values: recap.averages.tugas }, { name: "Perilaku", values: recap.averages.perilaku }]} />
        {recap.membersChanged && (
          <p className="text-sm text-muted-foreground">
            Pegawai yang dihitung berbeda dari triwulan lalu ({recap.counts[last - 1]} menjadi {recap.counts[last]} orang), jadi rata-ratanya tidak sepenuhnya sebanding.
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold">Per pegawai</h2>
        <p className="text-sm text-muted-foreground">Buka nama untuk melihat grafik dan nilai tiap kriteria. Tiap orang dibandingkan dengan dirinya sendiri, bukan peringkat.</p>
        <ul className="divide-y rounded-xl border">
          {recap.employees.map((row) => (
            <li key={row.id}>
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md p-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                  <ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{row.nama}</span>
                    <span className="flex flex-wrap gap-x-3 text-sm tabular-nums">
                      {(["tugas", "perilaku"] as const).map((bagian) => (
                        <span key={bagian} className="inline-flex items-center gap-1">
                          {bagian === "tugas" ? "Tugas" : "Perilaku"} {angka(row.total[bagian][last]!)}
                          {lastChange(row.total[bagian]) !== null && <Change value={lastChange(row.total[bagian])} />}
                        </span>
                      ))}
                      {row.total.tugas[last] === null && <span className="text-muted-foreground">Belum disahkan triwulan ini</span>}
                    </span>
                  </span>
                  <Sparkline values={row.total.tugas} />
                </summary>
                <div className="space-y-3 border-t bg-muted/20 p-3">
                  {row.changed.some(Boolean) && (
                    <p className="text-sm text-muted-foreground">
                      Kriteria atau bobot berubah pada {row.changed.flatMap((value, index) => (value ? [labels[index]] : [])).join(", ")}, jadi totalnya tidak sepenuhnya sebanding.
                    </p>
                  )}
                  {previous && <TrendChart title={`Nilai ${row.nama} per triwulan`} labels={labels} {...row.total} />}
                  <QuarterTable caption="Total" labels={labels}
                    rows={[{ name: "Tugas", values: row.total.tugas }, { name: "Perilaku", values: row.total.perilaku }]} />
                  {(["tugas", "perilaku"] as const).map((bagian) => (
                    <QuarterTable key={bagian} caption={BAGIAN_LABEL[bagian]} labels={labels}
                      rows={row.criteria.filter((item) => item.bagian === bagian).map((item) => ({ name: item.uraian, values: item.nilai }))} />
                  ))}
                </div>
              </details>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold">Perilaku per kriteria</h2>
        <QuarterTable caption="Rata-rata semua pegawai" labels={labels}
          rows={recap.perilaku.map((item) => ({ name: item.uraian, values: item.nilai }))} />
      </section>
    </>
  );
}
