import { angka, NILAI_RENDAH } from "./labels";

type Bagian = "tugas" | "perilaku";
export type RecapPeriod = { id: number; tahun: number; triwulan: number };
export type RecapAssessment = {
  id: string;
  periodId: number;
  subjectUserId: string;
  nama: string;
  jabatan: string | null;
  totalTugas: string | null;
  totalPerilaku: string | null;
};
export type RecapItem = {
  assessmentId: string;
  bagian: Bagian;
  urutan: number;
  uraian: string;
  bobotBp: number;
  nilai: number | null;
};
/** Satu nilai per triwulan, urut lama ke baru. */
export type Series = (number | null)[];
export type Insight = { tone: "up" | "down" | "info"; text: string };

const BAGIAN: Bagian[] = ["tugas", "perilaku"];
const round = (value: number) => Math.round(value * 100) / 100;
const key = (uraian: string) => uraian.trim().replace(/\s+/g, " ").toLowerCase();

export function average(values: Series): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? round(known.reduce((sum, value) => sum + value, 0) / known.length) : null;
}

/** Selisih triwulan terakhir terhadap triwulan tepat sebelumnya di daftar. */
export function lastChange(values: Series): number | null {
  const last = values.at(-1) ?? null;
  const previous = values.length > 1 ? values.at(-2)! : null;
  return last === null || previous === null ? null : round(last - previous);
}

/** Berapa kali turun berturut-turut sampai triwulan terakhir. */
export function fallStreak(values: Series): number {
  let count = 0;
  for (let i = values.length - 1; i > 0; i -= 1) {
    const now = values[i]!;
    const before = values[i - 1]!;
    if (now === null || before === null || now >= before) break;
    count += 1;
  }
  return count;
}

/** `periods` urut lama ke baru; yang terakhir adalah triwulan yang direkap. */
export function buildQuarterRecap(periods: RecapPeriod[], assessments: RecapAssessment[], items: RecapItem[]) {
  const column = new Map(periods.map((period, index) => [period.id, index]));
  const empty = (): Series => periods.map(() => null);
  const itemsOf = new Map<string, RecapItem[]>();
  for (const item of items) itemsOf.set(item.assessmentId, [...(itemsOf.get(item.assessmentId) ?? []), item]);

  const bySubject = new Map<string, RecapAssessment[]>();
  for (const row of assessments) {
    if (column.has(row.periodId)) bySubject.set(row.subjectUserId, [...(bySubject.get(row.subjectUserId) ?? []), row]);
  }

  const employees = [...bySubject].map(([id, unordered]) => {
    const rows = [...unordered].sort((a, b) => column.get(a.periodId)! - column.get(b.periodId)!);
    const latest = rows.at(-1)!;
    const total: Record<Bagian, Series> = { tugas: empty(), perilaku: empty() };
    const shape: (string | null)[] = periods.map(() => null);
    const criteria = new Map<string, { bagian: Bagian; urutan: number; uraian: string; nilai: Series }>();
    for (const row of rows) {
      const index = column.get(row.periodId)!;
      total.tugas[index] = row.totalTugas === null ? null : Number(row.totalTugas);
      total.perilaku[index] = row.totalPerilaku === null ? null : Number(row.totalPerilaku);
      const own = itemsOf.get(row.id) ?? [];
      shape[index] = own.map((item) => `${item.bagian}|${key(item.uraian)}|${item.bobotBp}`).sort().join("\n");
      for (const item of own) {
        const id = `${item.bagian}|${key(item.uraian)}`;
        const entry = criteria.get(id) ?? { bagian: item.bagian, urutan: item.urutan, uraian: item.uraian, nilai: empty() };
        entry.urutan = item.urutan;
        entry.nilai[index] = item.nilai;
        criteria.set(id, entry);
      }
    }
    return {
      id,
      nama: latest.nama,
      jabatan: latest.jabatan,
      total,
      /** Kriteria atau bobot berbeda dari triwulan sebelumnya, sehingga totalnya tidak sepenuhnya sebanding. */
      changed: shape.map((value, index) => index > 0 && value !== null && shape[index - 1] !== null && value !== shape[index - 1]),
      criteria: [...criteria.values()].sort((a, b) => b.bagian.localeCompare(a.bagian) || a.urutan - b.urutan),
    };
  }).sort((a, b) => a.nama.localeCompare(b.nama, "id"));

  const averages = Object.fromEntries(BAGIAN.map((bagian) =>
    [bagian, periods.map((_, index) => average(employees.map((row) => row.total[bagian][index]!)))])) as Record<Bagian, Series>;
  const counts = periods.map((_, index) => employees.filter((row) => row.total.tugas[index] !== null).length);
  const present = (index: number) => employees.filter((row) => row.total.tugas[index] !== null).map((row) => row.id).join();
  const last = periods.length - 1;

  const behaviour = new Map<string, { uraian: string; urutan: number; nilai: Series[] }>();
  for (const { criteria } of employees) {
    for (const item of criteria.filter((entry) => entry.bagian === "perilaku")) {
      const entry = behaviour.get(key(item.uraian)) ?? { uraian: item.uraian, urutan: item.urutan, nilai: periods.map(() => []) };
      item.nilai.forEach((value, index) => entry.nilai[index]!.push(value));
      behaviour.set(key(item.uraian), entry);
    }
  }
  const perilaku = [...behaviour.values()]
    .map((entry) => ({ uraian: entry.uraian, urutan: entry.urutan, nilai: entry.nilai.map(average) }))
    .sort((a, b) => a.urutan - b.urutan);

  const low = employees
    .map((row) => ({ nama: row.nama, count: row.criteria.filter((item) => (item.nilai[last] ?? NILAI_RENDAH) < NILAI_RENDAH).length }))
    .filter((row) => row.count > 0);

  return {
    periods,
    employees,
    averages,
    counts,
    /** Orang yang dinilai berbeda dari triwulan sebelumnya, sehingga rata-ratanya tidak sepenuhnya sebanding. */
    membersChanged: last > 0 && counts[last]! > 0 && counts[last - 1]! > 0 && present(last) !== present(last - 1),
    perilaku,
    lowCount: low.reduce((sum, row) => sum + row.count, 0),
    insights: insights(),
  };

  function insights(): Insight[] {
    const result: Insight[] = [];
    for (const bagian of BAGIAN) {
      const moves = employees.flatMap((row) => {
        const change = lastChange(row.total[bagian]);
        return change === null ? [] : [{ row, change, streak: fallStreak(row.total[bagian]) }];
      });
      const falling = moves.filter((move) => move.streak >= 2);
      for (const { row, streak } of falling) {
        const values = row.total[bagian];
        result.push({
          tone: "down",
          text: `${row.nama}: nilai ${bagian} turun ${streak} kali berturut-turut, dari ${angka(values[last - streak]!)} ke ${angka(values[last]!)}`,
        });
      }
      const drop = moves.filter((move) => move.change < 0 && move.streak < 2).sort((a, b) => a.change - b.change)[0];
      if (drop) result.push({ tone: "down", text: `Penurunan ${bagian} terbesar: ${drop.row.nama}, ${angka(-drop.change)} poin${note(drop.row)}` });
      const rise = moves.filter((move) => move.change > 0).sort((a, b) => b.change - a.change)[0];
      if (rise) result.push({ tone: "up", text: `Kenaikan ${bagian} terbesar: ${rise.row.nama}, ${angka(rise.change)} poin${note(rise.row)}` });
    }
    const weakest = perilaku.filter((item) => item.nilai[last] !== null).sort((a, b) => a.nilai[last]! - b.nilai[last]!)[0];
    if (weakest) result.push({ tone: "info", text: `Rata-rata perilaku terendah: ${weakest.uraian.trim()} (${angka(weakest.nilai[last]!)})` });
    if (low.length) {
      result.push({ tone: "info", text: `Nilai di bawah ${NILAI_RENDAH}: ${low.map((row) => `${row.nama} (${row.count})`).join(", ")}` });
    }
    return result;
  }

  function note(row: (typeof employees)[number]) {
    return row.changed[last] ? " (kriteria atau bobot berubah)" : "";
  }
}

export type QuarterRecapData = ReturnType<typeof buildQuarterRecap>;
