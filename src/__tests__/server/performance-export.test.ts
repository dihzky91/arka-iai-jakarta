// @vitest-environment node
import { inflateSync } from "node:zlib";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { buildAssessmentPdf, buildAssessmentXlsx } from "@/server/lib/performance/export";
import type { AssessmentDetail } from "@/server/lib/performance/service";

const item = (bagian: "tugas" | "perilaku", urutan: number, bobotBp: number, nilai: number) => ({
  id: urutan, assessmentId: "sintetis", bagian, urutan, uraian: "=HYPERLINK(\"x\")", bobotBp, nilai, catatan: null,
});

const data = {
  id: "sintetis", subjectNama: "Pegawai Sintetis", subjectJabatan: "Staf", subjectDivisi: "Divisi Uji",
  status: "acknowledged", period: { tahun: 2026, triwulan: 4 }, totalTugas: "85.00", totalPerilaku: "90.00", catatan: null,
  evaluatorNama: "Penilai Sintetis", submittedAt: new Date("2027-01-05T02:00:00Z"),
  reviewerNama: "Reviewer Sintetis", reviewedAt: new Date("2027-01-06T02:00:00Z"),
  acknowledgerNama: "Mengetahui Sintetis", acknowledgedAt: new Date("2027-01-07T02:00:00Z"),
  items: [item("tugas", 1, 5000, 80), item("tugas", 2, 5000, 90), item("perilaku", 1, 10000, 90)],
} as unknown as AssessmentDetail;

describe("ekspor penilaian", () => {
  it("XLSX memuat rumus seluruh baris, teks bukan rumus, dan tanda tangan", () => {
    const book = XLSX.read(buildAssessmentXlsx(data), { cellFormula: true });
    const sheet = book.Sheets.Penilaian!;
    const cells = Object.entries(sheet).filter(([key]) => !key.startsWith("!")) as [string, XLSX.CellObject][];
    const formulas = cells.map(([, cell]) => cell.f).filter(Boolean);
    expect(formulas).toContain("ROUND(SUM(E9:E10),2)");
    expect(formulas.some((formula) => formula!.includes("HYPERLINK"))).toBe(false);
    const values = cells.map(([, cell]) => String(cell.v));
    expect(values).toEqual(expect.arrayContaining(["Triwulan IV 2026", "Penilai Sintetis", "Mengetahui Sintetis"]));
  });

  it("PDF memuat identitas dan tanda tangan, serta menandai draf", () => {
    const text = (input: AssessmentDetail) => {
      const raw = Buffer.from(buildAssessmentPdf(input));
      const source = raw.toString("latin1");
      return source.includes("FlateDecode") ? inflateSync(raw).toString("latin1") : source;
    };
    expect(text(data)).toContain("Pegawai Sintetis");
    expect(text(data)).toContain("Ditandatangani digital via ARKA");
    expect(text({ ...data, status: "submitted" })).toContain("DRAF, belum final");
  });
});
