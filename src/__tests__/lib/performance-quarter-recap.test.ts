import { describe, expect, it } from "vitest";
import { buildQuarterRecap, fallStreak, lastChange, type RecapAssessment, type RecapItem } from "@/lib/performance/quarter-recap";

const periods = [
  { id: 1, tahun: 2026, triwulan: 3 },
  { id: 2, tahun: 2026, triwulan: 4 },
  { id: 3, tahun: 2027, triwulan: 1 },
];
function data(rows: [subject: string, period: number, tugas: number, perilaku: number, bobot?: number][]) {
  const assessments: RecapAssessment[] = [];
  const items: RecapItem[] = [];
  for (const [subject, periodId, tugas, perilaku, bobot = 10000] of rows) {
    const id = `${subject}${periodId}`;
    assessments.push({ id, periodId, subjectUserId: subject, nama: `Pegawai ${subject}`, jabatan: null, totalTugas: tugas.toFixed(2), totalPerilaku: perilaku.toFixed(2) });
    items.push({ assessmentId: id, bagian: "tugas", urutan: 1, uraian: "Tugas utama", bobotBp: bobot, nilai: tugas });
    items.push({ assessmentId: id, bagian: "perilaku", urutan: 1, uraian: periodId === 1 ? "Disiplin " : "Disiplin", bobotBp: 10000, nilai: perilaku });
  }
  return [assessments, items] as const;
}

describe("rekap antar-triwulan", () => {
  it("rata-rata, selisih, dan penurunan beruntun", () => {
    const recap = buildQuarterRecap(periods, ...data([
      ["A", 1, 80, 90], ["A", 2, 85, 90], ["A", 3, 95, 90],
      ["B", 1, 84, 80], ["B", 2, 79, 82], ["B", 3, 68, 81],
    ]));
    expect(recap.averages).toEqual({ tugas: [82, 82, 81.5], perilaku: [85, 86, 85.5] });
    expect(recap.membersChanged).toBe(false);
    expect(recap.lowCount).toBe(1);
    const text = recap.insights.map((item) => item.text);
    expect(text).toContain("Pegawai B: nilai tugas turun 2 kali berturut-turut, dari 84 ke 68");
    expect(text).toContain("Kenaikan tugas terbesar: Pegawai A, 10 poin");
    expect(text).toContain("Penurunan perilaku terbesar: Pegawai B, 1 poin");
    expect(text).toContain("Nilai di bawah 70: Pegawai B (1)");
    // Spasi di akhir uraian tidak memecah kriteria.
    expect(recap.perilaku).toHaveLength(1);
    expect(recap.employees[0]!.changed).toEqual([false, false, false]);
  });

  it("triwulan kosong tidak dianggap nol atau dibandingkan", () => {
    const recap = buildQuarterRecap(periods, ...data([["A", 1, 80, 80], ["A", 3, 90, 90], ["B", 2, 70, 70], ["B", 3, 60, 75]]));
    expect(recap.employees[0]!.total.tugas).toEqual([80, null, 90]);
    expect(lastChange(recap.employees[0]!.total.tugas)).toBeNull();
    expect(recap.averages.tugas).toEqual([80, 70, 75]);
    expect(recap.membersChanged).toBe(true);
  });

  it("menandai perubahan bobot", () => {
    const recap = buildQuarterRecap(periods.slice(0, 2), ...data([["A", 1, 80, 80], ["A", 2, 90, 80, 9000]]));
    expect(recap.employees[0]!.changed).toEqual([false, true]);
    expect(recap.insights[0]!.text).toContain("(kriteria atau bobot berubah)");
  });

  it("triwulan pertama tanpa pembanding", () => {
    const recap = buildQuarterRecap(periods.slice(0, 1), ...data([["A", 1, 80, 90]]));
    expect(recap.insights.map((item) => item.text)).toEqual(["Rata-rata perilaku terendah: Disiplin (90)"]);
    expect(fallStreak([80])).toBe(0);
    expect(lastChange([80])).toBeNull();
  });
});
