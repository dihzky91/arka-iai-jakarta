export type ScoredItem = { bagian: "tugas" | "perilaku"; bobotBp: number; nilai: number | null };

export const FULL_WEIGHT_BP = 10_000;

export function sectionWeight(items: readonly { bagian: string; bobotBp: number }[], bagian: string) {
  return items.reduce((sum, item) => (item.bagian === bagian ? sum + item.bobotBp : sum), 0);
}

/**
 * Total satu bagian = Σ(nilai × bobot), dihitung dengan integer lalu dibulatkan dua desimal.
 * `null` selama masih ada kriteria yang belum dinilai. Nilai 0 dihitung 0.
 */
export function sectionTotal(items: readonly ScoredItem[], bagian: ScoredItem["bagian"]): string | null {
  const rows = items.filter((item) => item.bagian === bagian);
  if (rows.length === 0 || rows.some((item) => item.nilai === null)) return null;
  const scaled = rows.reduce((sum, item) => sum + item.nilai! * item.bobotBp, 0);
  return (Math.round(scaled / 100) / 100).toFixed(2);
}

export function quarterRange(tahun: number, triwulan: number) {
  const startMonth = (triwulan - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const endDay = triwulan === 1 || triwulan === 4 ? 31 : 30;
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    tanggalMulai: `${tahun}-${pad(startMonth)}-01`,
    tanggalSelesai: `${tahun}-${pad(endMonth)}-${endDay}`,
  };
}
