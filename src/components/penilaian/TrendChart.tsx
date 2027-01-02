import { angka } from "@/lib/performance/labels";
import type { Series } from "@/lib/performance/quarter-recap";

const COLOR = {
  tugas: { stroke: "stroke-[#257de0] dark:stroke-[#338ced]", fill: "fill-[#257de0] dark:fill-[#338ced]", bg: "bg-[#257de0] dark:bg-[#338ced]" },
  perilaku: { stroke: "stroke-[#f47230] dark:stroke-[#e76624]", fill: "fill-[#f47230] dark:fill-[#e76624]", bg: "bg-[#f47230] dark:bg-[#e76624]" },
} as const;
const NAMA = { tugas: "Tugas", perilaku: "Perilaku" } as const;
type Bagian = keyof typeof COLOR;

const W = 360;
const H = 170;
const PLOT = { left: 30, right: 306, top: 14, bottom: 138 };

/** Potongan garis tanpa menyambung triwulan yang kosong. */
function segments(points: ({ x: number; y: number } | null)[]) {
  const result: string[] = [];
  let current: string[] = [];
  for (const point of [...points, null]) {
    if (point) current.push(`${point.x},${point.y}`);
    else {
      if (current.length > 1) result.push(current.join(" "));
      current = [];
    }
  }
  return result;
}

function scale(values: Series, top: number, bottom: number, minRange: number) {
  const known = values.filter((value): value is number => value !== null);
  let high = Math.min(100, Math.ceil((Math.max(...known) + 2) / 10) * 10);
  let low = Math.max(0, Math.floor((Math.min(...known) - 2) / 10) * 10);
  if (high - low < minRange) low = Math.max(0, high - minRange);
  if (high - low < minRange) high = low + minRange;
  return { low, high, y: (value: number) => bottom - ((value - low) / (high - low)) * (bottom - top) };
}

/** Garis tugas dan perilaku; SVG dari server, tanpa JavaScript. Angka lengkap selalu ada di tabel di bawahnya. */
export function TrendChart({ labels, tugas, perilaku, title }: { labels: string[]; tugas: Series; perilaku: Series; title: string }) {
  const all = [...tugas, ...perilaku];
  if (all.every((value) => value === null)) return null;
  const { low, high, y } = scale(all, PLOT.top, PLOT.bottom, 20);
  const x = (index: number) =>
    labels.length === 1 ? (PLOT.left + PLOT.right) / 2 : PLOT.left + 22 + (index * (PLOT.right - PLOT.left - 22)) / (labels.length - 1);
  const ticks = Array.from({ length: Math.floor((high - low) / 10) + 1 }, (_, index) => low + index * 10)
    .filter((tick) => high - low <= 40 || (tick - low) % 20 === 0);
  const lines = ([["tugas", tugas], ["perilaku", perilaku]] as [Bagian, Series][]).map(([bagian, values]) => ({
    bagian,
    values,
    points: values.map((value, index) => (value === null ? null : { x: x(index), y: y(value) })),
  }));
  // Label nilai terakhir; digeser bila berimpit.
  const ends = lines.flatMap(({ bagian, values, points }) => {
    const index = values.reduce<number>((found, value, position) => (value === null ? found : position), -1);
    return index < 0 ? [] : [{ bagian, value: values[index]!, x: points[index]!.x, y: points[index]!.y }];
  }).sort((a, b) => a.y - b.y);
  if (ends.length === 2 && ends[0]!.x === ends[1]!.x && ends[1]!.y - ends[0]!.y < 15) {
    const middle = (ends[0]!.y + ends[1]!.y) / 2;
    ends[0]!.y = middle - 7.5;
    ends[1]!.y = middle + 7.5;
  }
  const summary = lines.map(({ bagian, values }) =>
    `${NAMA[bagian]}: ${values.map((value, index) => `${labels[index]} ${angka(value)}`).join(", ")}`).join(". ");

  return (
    <figure className="max-w-md space-y-1">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {lines.map(({ bagian }) => (
          <span key={bagian} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`size-2.5 ${bagian === "tugas" ? "rounded-full" : "rounded-[2px]"} ${COLOR[bagian].bg}`} />{NAMA[bagian]}
          </span>
        ))}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${title}. ${summary}`}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={PLOT.left} x2={PLOT.right + 6} y1={y(tick)} y2={y(tick)} className="stroke-border" strokeWidth={1} />
            <text x={PLOT.left - 6} y={y(tick) + 4} textAnchor="end" className="fill-muted-foreground text-[11px]">{tick}</text>
          </g>
        ))}
        {labels.map((label, index) => (
          <text key={label} x={x(index)} y={H - 10} textAnchor="middle" className="fill-muted-foreground text-[11px]">{label}</text>
        ))}
        {lines.map(({ bagian, values, points }) => (
          <g key={bagian}>
            {segments(points).map((path) => (
              <polyline key={path} points={path} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={COLOR[bagian].stroke} />
            ))}
            {points.map((point, index) => point && (
              <g key={labels[index]}>
                <title>{`${NAMA[bagian]} ${labels[index]}: ${angka(values[index]!)}`}</title>
                <circle cx={point.x} cy={point.y} r={14} fill="transparent" />
                {bagian === "tugas"
                  ? <circle cx={point.x} cy={point.y} r={4.5} strokeWidth={2} className={`stroke-background ${COLOR.tugas.fill}`} />
                  : <rect x={point.x - 4.5} y={point.y - 4.5} width={9} height={9} strokeWidth={2} className={`stroke-background ${COLOR.perilaku.fill}`} />}
              </g>
            ))}
          </g>
        ))}
        {ends.map((end) => (
          <text key={end.bagian} x={end.x + 10} y={end.y + 4} className="fill-foreground text-[12px] font-medium">{angka(end.value)}</text>
        ))}
      </svg>
    </figure>
  );
}

/** Garis kecil di baris pegawai; hiasan, karena angkanya tertulis di sebelahnya. */
export function Sparkline({ values }: { values: Series }) {
  if (values.filter((value) => value !== null).length < 2) return null;
  const { y } = scale(values, 5, 23, 20);
  const points = values.map((value, index) => (value === null ? null : { x: 5 + (index * 70) / (values.length - 1), y: y(value) }));
  const last = points.filter((point) => point !== null).at(-1)!;
  return (
    <svg viewBox="0 0 80 28" className="h-7 w-20 shrink-0" aria-hidden>
      {segments(points).map((path) => (
        <polyline key={path} points={path} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={COLOR.tugas.stroke} />
      ))}
      <circle cx={last.x} cy={last.y} r={3.5} className={COLOR.tugas.fill} />
    </svg>
  );
}
