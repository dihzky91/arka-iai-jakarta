import "server-only";
import { jsPDF } from "jspdf";
import * as XLSX from "xlsx";
import { BAGIAN_LABEL, periodLabel, persen, STATUS_LABEL } from "@/lib/performance/labels";
import { signatures } from "@/lib/performance/view";
import type { AssessmentDetail } from "./service";

const weighted = (nilai: number | null, bobotBp: number) => (nilai === null ? null : (nilai * bobotBp) / 10_000);

function identity(data: AssessmentDetail): [string, string][] {
  return [
    ["Nama", data.subjectNama],
    ["Jabatan", data.subjectJabatan ?? "-"],
    ["Divisi", data.subjectDivisi ?? "-"],
    ["Periode", periodLabel(data.period)],
    ["Status", data.status === "acknowledged" ? STATUS_LABEL.acknowledged : `DRAF, belum final (${STATUS_LABEL[data.status]})`],
  ];
}

export function buildAssessmentXlsx(data: AssessmentDetail): Buffer {
  const rows: (string | number | XLSX.CellObject | null)[][] = identity(data).map(([label, value]) => [label, value]);
  for (const bagian of ["tugas", "perilaku"] as const) {
    rows.push([], [BAGIAN_LABEL[bagian].toUpperCase()], ["No", "Keterangan", "Nilai", "Bobot", "Nilai Terbobot", "Catatan"]);
    const first = rows.length + 1;
    for (const item of data.items.filter((row) => row.bagian === bagian)) {
      const line = rows.length + 1;
      const value = weighted(item.nilai, item.bobotBp);
      rows.push([
        item.urutan,
        item.uraian,
        item.nilai,
        { t: "n", v: item.bobotBp / 10_000, z: "0.##%" },
        value === null ? null : { t: "n", v: value, f: `C${line}*D${line}` },
        item.catatan ?? "",
      ]);
    }
    const last = rows.length;
    const total = bagian === "tugas" ? data.totalTugas : data.totalPerilaku;
    rows.push([
      null, "Jumlah", null,
      { t: "n", v: 1, f: `SUM(D${first}:D${last})`, z: "0%" },
      total === null ? "-" : { t: "n", v: Number(total), f: `ROUND(SUM(E${first}:E${last}),2)` },
    ]);
  }
  rows.push([], ["Catatan umum", data.catatan ?? "-"], [], ["Tanda tangan digital"]);
  for (const signature of signatures(data)) rows.push([signature.peran, signature.nama ?? "Belum", signature.waktu ?? ""]);

  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = [{ wch: 16 }, { wch: 80 }, { wch: 10 }, { wch: 10 }, { wch: 16 }, { wch: 30 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Penilaian");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export function buildAssessmentPdf(data: AssessmentDetail): ArrayBuffer {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const left = 12;
  const widths = [9, 93, 14, 16, 20, 34];
  const width = widths.reduce((sum, value) => sum + value, 0);
  let y = 14;

  const ensure = (height: number) => {
    if (y + height <= 285) return;
    doc.addPage();
    y = 14;
  };
  const row = (cells: string[], bold = false, keepWithNext = 0) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(8);
    const lines = cells.map((cell, index) => doc.splitTextToSize(cell, widths[index]! - 2) as string[]);
    const height = Math.max(...lines.map((value) => value.length)) * 3.6 + 2;
    ensure(height + keepWithNext);
    let x = left;
    lines.forEach((value, index) => {
      doc.rect(x, y, widths[index]!, height);
      doc.text(value, x + 1, y + 3.8);
      x += widths[index]!;
    });
    y += height;
  };

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("PENILAIAN KINERJA KARYAWAN", left, y);
  y += 5;
  doc.setFontSize(8);
  doc.text("RAHASIA - IAI Wilayah DKI Jakarta", left, y);
  y += 6;
  doc.setFontSize(9);
  for (const [label, value] of identity(data)) {
    doc.setFont("helvetica", "normal");
    doc.text(`${label}`, left, y);
    doc.text(`: ${value}`, left + 22, y);
    y += 4.6;
  }

  for (const bagian of ["tugas", "perilaku"] as const) {
    y += 7;
    ensure(24);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(BAGIAN_LABEL[bagian].toUpperCase(), left, y);
    y += 2;
    row(["No", "Keterangan", "Nilai", "Bobot", "Terbobot", "Catatan"], true);
    const items = data.items.filter((entry) => entry.bagian === bagian);
    items.forEach((item, index) => {
      const value = weighted(item.nilai, item.bobotBp);
      // Baris terakhir ikut pindah halaman agar "Jumlah" tidak terpisah.
      row(
        [String(item.urutan), item.uraian, String(item.nilai ?? "-"), persen(item.bobotBp), String(value ?? "-"), item.catatan ?? ""],
        false,
        index === items.length - 1 ? 8 : 0,
      );
    });
    row(["", "Jumlah", "", "100%", (bagian === "tugas" ? data.totalTugas : data.totalPerilaku) ?? "-", ""], true);
  }

  if (data.catatan) {
    y += 5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    for (const line of doc.splitTextToSize(`Catatan: ${data.catatan}`, width) as string[]) {
      ensure(4.5);
      doc.text(line, left, y);
      y += 4.5;
    }
  }

  y += 6;
  ensure(32);
  const box = width / 3;
  signatures(data).forEach((signature, index) => {
    const x = left + box * index;
    doc.rect(x, y, box - 3, 28);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(signature.peran, x + 3, y + 6);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(signature.waktu ? "Ditandatangani digital via ARKA" : "Belum ditandatangani", x + 3, y + 12);
    if (signature.waktu) doc.text(signature.waktu, x + 3, y + 16);
    doc.setFont("helvetica", "bold");
    doc.text(doc.splitTextToSize(signature.nama ?? "-", box - 9) as string[], x + 3, y + 23);
  });

  return doc.output("arraybuffer");
}
