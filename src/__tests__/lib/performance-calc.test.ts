import { describe, expect, it } from "vitest";
import { quarterRange, sectionTotal, sectionWeight, type ScoredItem } from "@/lib/performance/calc";

const item = (bobotBp: number, nilai: number | null): ScoredItem => ({ bagian: "tugas", bobotBp, nilai });

describe("perhitungan penilaian", () => {
  it("menjumlahkan semua baris", () => {
    const items = [item(1000, 100), item(500, 90), item(8500, 80)];
    expect(sectionWeight(items, "tugas")).toBe(10000);
    expect(sectionTotal(items, "tugas")).toBe("82.50");
  });

  it("menghitung nilai 0 sebagai 0", () => {
    expect(sectionTotal([item(9500, 100), item(500, 0)], "tugas")).toBe("95.00");
  });

  it("belum memberi total selama ada kriteria kosong atau bagian kosong", () => {
    expect(sectionTotal([item(5000, 100), item(5000, null)], "tugas")).toBeNull();
    expect(sectionTotal([item(10000, 100)], "perilaku")).toBeNull();
  });

  it("membentuk rentang triwulan", () => {
    expect(quarterRange(2026, 4)).toEqual({ tanggalMulai: "2026-10-01", tanggalSelesai: "2026-12-31" });
    expect(quarterRange(2027, 2)).toEqual({ tanggalMulai: "2027-04-01", tanggalSelesai: "2027-06-30" });
  });
});
