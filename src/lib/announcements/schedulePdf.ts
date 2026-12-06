"use client";

import { format, parseISO } from "date-fns";
import { id as localeId } from "date-fns/locale";

export type LinkedPengawasScheduleRow = {
  ujianId: string;
  kelasId: string;
  namaKelas: string;
  program: string;
  tanggalUjian: string;
  jamMulai: string;
  jamSelesai: string;
  mataPelajaran: string[];
  pengawasList: Array<{
    pengawasId: string;
    nama: string;
    userId: string | null;
  }>;
};

export type LinkedAdminJagaScheduleRow = {
  id: string;
  kelasId: string;
  namaKelas: string;
  program: string;
  tanggal: string;
  jamMulai: string | null;
  jamSelesai: string | null;
  materi: string;
  pengawasId: string;
  namaPengawas: string;
  userId: string | null;
  catatan: string | null;
};

function formatTanggal(dateStr: string) {
  return format(parseISO(dateStr), "dd MMM yyyy", { locale: localeId });
}

function formatHari(dateStr: string) {
  return format(parseISO(dateStr), "EEEE", { locale: localeId });
}

function formatWaktu(jamMulai: string | null, jamSelesai: string | null) {
  if (!jamMulai || !jamSelesai) return "-";
  return `${jamMulai} - ${jamSelesai}`;
}

async function buildLogoImage(logoUrl: string) {
  const response = await fetch(logoUrl);
  if (!response.ok) throw new Error("Logo tidak dapat dimuat.");
  const blob = await response.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Logo tidak dapat dibaca."));
    reader.onerror = () => reject(new Error("Logo tidak dapat dibaca."));
    reader.readAsDataURL(blob);
  });

  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Logo tidak dapat diproses."));
    img.src = dataUrl;
  });

  return { dataUrl, image };
}

async function drawPdfHeader(
  doc: import("jspdf").jsPDF,
  title: string,
  fallbackLogoUrl: string | null,
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 12;
  let currentY = 10;

  const candidates = ["/iai-logo.png", ...(fallbackLogoUrl ? [fallbackLogoUrl] : [])];
  for (const url of candidates) {
    try {
      const { dataUrl, image } = await buildLogoImage(url);
      const maxWidth = 34;
      const maxHeight = 28;
      const ratio = Math.min(maxWidth / image.width, maxHeight / image.height, 1);
      const width = image.width * ratio;
      const height = image.height * ratio;
      doc.addImage(dataUrl, "PNG", (pageWidth - width) / 2, currentY, width, height);
      currentY += height + 5;
      break;
    } catch {
      // Lanjut ke kandidat logo berikutnya
    }
  }

  doc.setFontSize(17);
  doc.setTextColor(29, 78, 216);
  doc.text(title, pageWidth / 2, currentY, { align: "center" });
  currentY += 7;

  doc.setDrawColor(29, 78, 216);
  doc.setLineWidth(0.5);
  doc.line(marginX, currentY, pageWidth - marginX, currentY);
  currentY += 6;

  return { currentY, marginX, pageWidth, pageHeight: doc.internal.pageSize.getHeight() };
}

export async function exportLinkedPengawasPdf(
  rows: LinkedPengawasScheduleRow[],
  fallbackLogoUrl: string | null = null,
) {
  if (rows.length === 0) return;
  const { default: jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const printDate = format(new Date(), "dd MMMM yyyy, HH:mm", { locale: localeId });
  const { currentY, marginX, pageWidth, pageHeight } = await drawPdfHeader(
    doc,
    "JADWAL MENGAWAS UJIAN",
    fallbackLogoUrl,
  );

  const grouped = new Map<string, LinkedPengawasScheduleRow[]>();
  [...rows]
    .sort((a, b) => {
      const k = a.namaKelas.localeCompare(b.namaKelas, "id");
      if (k !== 0) return k;
      const d = a.tanggalUjian.localeCompare(b.tanggalUjian);
      if (d !== 0) return d;
      return a.jamMulai.localeCompare(b.jamMulai);
    })
    .forEach((row) => {
      const list = grouped.get(row.namaKelas);
      if (list) list.push(row);
      else grouped.set(row.namaKelas, [row]);
    });

  const body: Array<
    Array<string | { content: string; colSpan: number; styles: Record<string, unknown> }>
  > = [];
  let rowNumber = 1;
  grouped.forEach((group, namaKelas) => {
    body.push([
      {
        content: namaKelas,
        colSpan: 6,
        styles: {
          fillColor: [219, 234, 254],
          textColor: [29, 78, 216],
          fontStyle: "bold",
          halign: "left",
        },
      },
    ]);
    group.forEach((row) => {
      const pengawasText =
        row.pengawasList.length > 0
          ? row.pengawasList.map((p) => p.nama).join(", ")
          : "-";
      body.push([
        String(rowNumber++),
        formatTanggal(row.tanggalUjian),
        formatWaktu(row.jamMulai, row.jamSelesai),
        row.namaKelas,
        row.mataPelajaran.join(" & "),
        pengawasText,
      ]);
    });
  });

  autoTable(doc, {
    startY: currentY,
    head: [["No", "Tanggal", "Jam", "Kelas", "Mata Ujian", "Pengawas"]],
    body,
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      textColor: [15, 23, 42],
      cellPadding: { top: 2.5, right: 2, bottom: 2.5, left: 2 },
      lineColor: [203, 213, 225],
      lineWidth: 0.1,
      valign: "middle",
    },
    headStyles: {
      fillColor: [37, 99, 235],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      halign: "center",
      valign: "middle",
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 10, halign: "center" },
      1: { cellWidth: 24 },
      2: { cellWidth: 24, halign: "center" },
      3: { cellWidth: 36 },
      4: { cellWidth: "auto" },
      5: { cellWidth: 38 },
    },
    margin: { top: 14, right: marginX, bottom: 14, left: marginX },
    didDrawPage: (data) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text(printDate, marginX, 7);
      doc.text("Jadwal Mengawas Ujian", pageWidth - marginX, 7, { align: "right" });
      doc.text(`Dicetak: ${printDate} WIB`, marginX, pageHeight - 6);
      doc.text(`Halaman ${data.pageNumber}`, pageWidth - marginX, pageHeight - 6, {
        align: "right",
      });
    },
  });

  doc.save(`jadwal-pengawas-ujian-${format(new Date(), "yyyyMMdd")}.pdf`);
}

export async function exportLinkedAdminJagaPdf(
  rows: LinkedAdminJagaScheduleRow[],
  fallbackLogoUrl: string | null = null,
) {
  if (rows.length === 0) return;
  const { default: jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const printDate = format(new Date(), "dd MMMM yyyy, HH:mm", { locale: localeId });
  const { currentY, marginX, pageWidth, pageHeight } = await drawPdfHeader(
    doc,
    "JADWAL ADMIN JAGA",
    fallbackLogoUrl,
  );

  const grouped = new Map<string, LinkedAdminJagaScheduleRow[]>();
  [...rows]
    .sort((a, b) => {
      const k = a.namaKelas.localeCompare(b.namaKelas, "id");
      if (k !== 0) return k;
      return a.tanggal.localeCompare(b.tanggal);
    })
    .forEach((row) => {
      const list = grouped.get(row.namaKelas);
      if (list) list.push(row);
      else grouped.set(row.namaKelas, [row]);
    });

  const body: Array<
    Array<string | { content: string; colSpan: number; styles: Record<string, unknown> }>
  > = [];
  let rowNumber = 1;
  grouped.forEach((group, namaKelas) => {
    body.push([
      {
        content: namaKelas,
        colSpan: 6,
        styles: {
          fillColor: [219, 234, 254],
          textColor: [29, 78, 216],
          fontStyle: "bold",
          halign: "left",
        },
      },
    ]);
    group.forEach((row) => {
      body.push([
        String(rowNumber++),
        formatHari(row.tanggal),
        formatTanggal(row.tanggal),
        formatWaktu(row.jamMulai, row.jamSelesai),
        row.materi,
        row.namaPengawas,
      ]);
    });
  });

  autoTable(doc, {
    startY: currentY,
    head: [["No", "Hari", "Tanggal", "Waktu", "Materi", "Admin Jaga"]],
    body,
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      textColor: [15, 23, 42],
      cellPadding: { top: 2.5, right: 2, bottom: 2.5, left: 2 },
      lineColor: [203, 213, 225],
      lineWidth: 0.1,
      valign: "middle",
    },
    headStyles: {
      fillColor: [37, 99, 235],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      halign: "center",
      valign: "middle",
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 10, halign: "center" },
      1: { cellWidth: 18 },
      2: { cellWidth: 24 },
      3: { cellWidth: 24, halign: "center" },
      4: { cellWidth: "auto" },
      5: { cellWidth: 28 },
    },
    margin: { top: 14, right: marginX, bottom: 14, left: marginX },
    didDrawPage: (data) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text(printDate, marginX, 7);
      doc.text("Jadwal Admin Jaga", pageWidth - marginX, 7, { align: "right" });
      doc.text(`Dicetak: ${printDate} WIB`, marginX, pageHeight - 6);
      doc.text(`Halaman ${data.pageNumber}`, pageWidth - marginX, pageHeight - 6, {
        align: "right",
      });
    },
  });

  const finalY =
    (doc as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? currentY;
  let summaryBoxY = finalY + 4;
  if (summaryBoxY + 8 > pageHeight - 18) {
    doc.addPage();
    summaryBoxY = 18;
  }
  doc.setDrawColor(186, 230, 253);
  doc.setFillColor(239, 246, 255);
  doc.setLineWidth(0.4);
  doc.roundedRect(marginX, summaryBoxY, 42, 8, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(30, 41, 59);
  doc.text(`Total: ${rows.length} penugasan`, marginX + 2, summaryBoxY + 5.4);

  doc.save(`jadwal-admin-jaga-${format(new Date(), "yyyyMMdd")}.pdf`);
}
