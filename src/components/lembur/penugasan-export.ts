import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { formatDurationMinutes } from "@/lib/absensi-utils";
import { APP_TIME_ZONE, parseIsoDateInJakarta } from "@/lib/utils";
import type {
  CombinedRekapDetailItem,
  CombinedRekapUserRow,
  PenugasanOrgMeta,
  PenugasanRow,
} from "@/server/actions/penugasan";

export const JENIS_PENUGASAN_LABELS: Record<PenugasanRow["jenis"], string> = {
  pengawas_ujian: "Pengawas Ujian",
  admin_jaga: "Admin Jaga",
  lainnya: "Penugasan Lainnya",
};

export const KATEGORI_REKAP_LABELS: Record<
  CombinedRekapDetailItem["kategori"],
  string
> = {
  lembur: "Lembur",
  pengawas_ujian: "Pengawas Ujian",
  admin_jaga: "Admin Jaga",
  lainnya: "Penugasan Lainnya",
};

export const STATUS_PENUGASAN_LABELS: Record<PenugasanRow["status"], string> = {
  menunggu_pic: "Menunggu PIC",
  perlu_koreksi: "Perlu Koreksi",
  menunggu_hrd: "Menunggu HRD",
  direkap: "Direkap HRD",
  dibatalkan: "Dibatalkan",
};

function formatTanggalLong(isoDate: string): string {
  try {
    return parseIsoDateInJakarta(isoDate).toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: APP_TIME_ZONE,
    });
  } catch {
    return isoDate;
  }
}

function formatTanggalShort(isoDate: string): string {
  try {
    return parseIsoDateInJakarta(isoDate).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: APP_TIME_ZONE,
    });
  } catch {
    return isoDate;
  }
}

function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: APP_TIME_ZONE,
    });
  } catch {
    return "—";
  }
}

function formatMonthLabel(year: number, month: number): string {
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: APP_TIME_ZONE,
  });
}

// ─── PDF FORMULIR PENUGASAN (SINGLE) ─────────────────────────────────────────

export function downloadPenugasanSinglePdf(
  row: PenugasanRow,
  org: PenugasanOrgMeta,
): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  // Top Header Banner (Modern Slate-Navy)
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 34, "F");
  doc.setFillColor(37, 99, 235); // blue-600 accent line
  doc.rect(0, 34, pageWidth, 1.5, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("FORMULIR PENGAJUAN PENUGASAN", margin, 14);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225); // slate-300
  const orgSubtitle = [org.namaSistem, org.singkatan, org.prefixOrganisasi]
    .filter(Boolean)
    .join(" · ");
  doc.text(orgSubtitle, margin, 21);

  doc.setFontSize(8.5);
  doc.text(`Kode Referensi: ${row.kode}`, margin, 28);

  // Status Pill di kanan atas banner
  const statusLabel = STATUS_PENUGASAN_LABELS[row.status].toUpperCase();
  const pillW = Math.max(38, doc.getTextWidth(statusLabel) + 10);
  const pillX = pageWidth - margin - pillW;
  const statusRgb: [number, number, number] =
    row.status === "direkap"
      ? [16, 185, 129]
      : row.status === "perlu_koreksi"
        ? [239, 68, 68]
        : row.status === "menunggu_hrd"
          ? [37, 99, 235]
          : [245, 158, 11];
  doc.setFillColor(...statusRgb);
  doc.roundedRect(pillX, 11, pillW, 8, 2, 2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text(statusLabel, pillX + pillW / 2, 16.2, { align: "center" });

  let y = 44;

  // Kartu Identitas Pengaju
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, 24, 3, 3, "FD");

  doc.setTextColor(100, 116, 139);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text("IDENTITAS PENGAJU", margin + 5, y + 6.5);

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(row.namaUser, margin + 5, y + 13.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(row.jabatanUser ?? "Pegawai", margin + 5, y + 19.5);

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8.5);
  doc.text(
    `Diajukan: ${formatDateTime(row.createdAt)}`,
    pageWidth - margin - 5,
    y + 13.5,
    { align: "right" },
  );
  doc.text(
    `PIC Ditunjuk: ${row.picNama ?? "—"}`,
    pageWidth - margin - 5,
    y + 19.5,
    { align: "right" },
  );

  y += 31;

  // Detail Penugasan Table
  const detailBody: [string, string][] = [
    ["Jenis Penugasan", JENIS_PENUGASAN_LABELS[row.jenis]],
    ["Kegiatan / Materi", row.judulKegiatan],
    ["Program / Kelas", [row.program, row.namaKelas].filter(Boolean).join(" — ") || "—"],
    ["Hari & Tanggal", formatTanggalLong(row.tanggal)],
    [
      "Waktu & Durasi",
      `${row.jamMulai} – ${row.jamSelesai} WIB (${formatDurationMinutes(row.durasiMenit)})`,
    ],
    ["Lokasi", row.lokasi || "—"],
    [
      "Sumber Jadwal",
      row.sumberJadwal === "manual"
        ? "Input Manual"
        : "Terhubung Jadwal Operasional",
    ],
  ];

  if (row.isTukarJadwal) {
    detailBody.push([
      "Tukar Jadwal",
      row.penggantiDariNama
        ? `Ya — Menggantikan ${row.penggantiDariNama}`
        : "Ya (Penyesuaian / Tukar Jadwal)",
    ]);
  }
  if (row.keterangan) {
    detailBody.push(["Keterangan", row.keterangan]);
  }
  if (row.picCatatan) {
    detailBody.push(["Catatan PIC", row.picCatatan]);
  }
  if (row.hrdCatatan) {
    detailBody.push(["Catatan HRD", row.hrdCatatan]);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    head: [["RINCIAN PENUGASAN", "INFORMASI"]],
    body: detailBody,
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 8.5,
      cellPadding: 3.5,
    },
    columnStyles: {
      0: {
        cellWidth: 46,
        fontStyle: "bold",
        textColor: [71, 85, 105],
        fillColor: [248, 250, 252],
      },
      1: { textColor: [15, 23, 42] },
    },
    styles: {
      fontSize: 9,
      cellPadding: 3.5,
      lineColor: [226, 232, 240],
      lineWidth: 0.25,
    },
  });

  const afterTableY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? y + 60;
  let sigY = afterTableY + 12;

  if (sigY > 235) {
    doc.addPage();
    sigY = 20;
  }

  // Section Title: Persetujuan & Tanda Tangan
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text("JEJAK PERSETUJUAN & PENGESAHAN", margin, sigY);
  sigY += 5;

  const boxGap = 5;
  const boxW = (contentWidth - boxGap * 2) / 3;
  const boxH = 38;

  const signers = [
    {
      role: "PENGAJU",
      nama: row.namaUser,
      status: "Diajukan",
      waktu: formatDateTime(row.createdAt),
    },
    {
      role: "PIC VERIFIKATOR",
      nama: row.picReviewedByNama ?? row.picNama ?? "—",
      status: row.picReviewedAt ? "Diteruskan ke HRD" : "Menunggu Verifikasi",
      waktu: formatDateTime(row.picReviewedAt),
    },
    {
      role: "HRD / REKAP",
      nama: row.hrdApprovedByNama ?? "Bagian HRD",
      status: row.hrdApprovedAt ? "Disetujui & Direkap" : "Menunggu Rekap",
      waktu: formatDateTime(row.hrdApprovedAt),
    },
  ];

  signers.forEach((s, idx) => {
    const x = margin + idx * (boxW + boxGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, sigY, boxW, boxH, 2.5, 2.5, "FD");

    doc.setTextColor(100, 116, 139);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.text(s.role, x + boxW / 2, sigY + 6, { align: "center" });

    doc.setTextColor(37, 99, 235);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.text(s.status, x + boxW / 2, sigY + 11.5, { align: "center" });

    // Garis tanda tangan
    doc.setDrawColor(226, 232, 240);
    doc.line(x + 8, sigY + 25, x + boxW - 8, sigY + 25);

    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.text(s.nama, x + boxW / 2, sigY + 30, {
      align: "center",
      maxWidth: boxW - 6,
    });

    doc.setTextColor(100, 116, 139);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.text(s.waktu, x + boxW / 2, sigY + 35, { align: "center" });
  });

  // Footer
  const pageH = doc.internal.pageSize.getHeight();
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Dicetak melalui ${org.namaSistem} pada ${formatDateTime(new Date())}`,
    margin,
    pageH - 10,
  );
  doc.text(`Dokumen: ${row.kode}`, pageWidth - margin, pageH - 10, {
    align: "right",
  });

  doc.save(`Penugasan-${row.kode}.pdf`);
}

// ─── PDF REKAP BULANAN HRD (LANDSCAPE) ───────────────────────────────────────

export function downloadCombinedRekapPdf(params: {
  year: number;
  month: number;
  perUser: CombinedRekapUserRow[];
  details: CombinedRekapDetailItem[];
  org: PenugasanOrgMeta;
  filterLabel: string;
}): void {
  const { year, month, perUser, details, org, filterLabel } = params;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const periodLabel = formatMonthLabel(year, month);

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 28, "F");
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 28, pageWidth, 1.5, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13.5);
  doc.text("REKAPITULASI PENUGASAN & LEMBUR BULANAN", margin, 12);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${org.namaSistem}${org.singkatan ? ` · ${org.singkatan}` : ""} | Periode: ${periodLabel} | Kategori: ${filterLabel}`,
    margin,
    19.5,
  );

  doc.setFontSize(8);
  doc.text(
    `Dicetak: ${formatDateTime(new Date())}`,
    pageWidth - margin,
    19.5,
    { align: "right" },
  );

  // 4 KPI Summary Cards
  const totalPegawai = perUser.length;
  const totalLembur = details.filter((d) => d.kategori === "lembur").length;
  const totalPenugasan = details.filter((d) => d.kategori !== "lembur").length;
  const totalMenit = details.reduce((acc, d) => acc + d.durasiMenit, 0);

  const kpiY = 34;
  const kpiGap = 4;
  const kpiW = (contentWidth - kpiGap * 3) / 4;
  const kpis = [
    { label: "TOTAL PEGAWAI", value: `${totalPegawai} orang` },
    { label: "TOTAL PENUGASAN", value: `${totalPenugasan} kegiatan` },
    { label: "TOTAL LEMBUR", value: `${totalLembur} pengajuan` },
    { label: "TOTAL DURASI", value: formatDurationMinutes(totalMenit) },
  ];

  kpis.forEach((kpi, idx) => {
    const x = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, kpiY, kpiW, 17, 2.5, 2.5, "FD");

    doc.setTextColor(100, 116, 139);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.text(kpi.label, x + 4.5, kpiY + 6);

    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(kpi.value, x + 4.5, kpiY + 13.5);
  });

  // Table 1: Ringkasan per Pegawai
  let y = 57;
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("1. Ringkasan per Pegawai", margin, y);

  autoTable(doc, {
    startY: y + 3,
    margin: { left: margin, right: margin },
    theme: "striped",
    head: [
      [
        "No",
        "Nama Pegawai",
        "Jabatan",
        "Lembur",
        "Pengawas",
        "Admin Jaga",
        "Lainnya",
        "Durasi Lembur",
        "Durasi Penugasan",
        "Total Durasi",
      ],
    ],
    body:
      perUser.length > 0
        ? perUser.map((u, i) => [
            String(i + 1),
            u.namaUser,
            u.jabatanUser ?? "—",
            `${u.jumlahLembur}x`,
            `${u.jumlahPengawasUjian}x`,
            `${u.jumlahAdminJaga}x`,
            `${u.jumlahLainnya}x`,
            formatDurationMinutes(u.menitLembur),
            formatDurationMinutes(u.menitPenugasan),
            formatDurationMinutes(u.totalMenitGabungan),
          ])
        : [["—", "Tidak ada data pada periode ini", "", "", "", "", "", "", "", ""]],
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 8,
    },
    styles: {
      fontSize: 8,
      cellPadding: 2.5,
    },
    columnStyles: {
      0: { halign: "center", cellWidth: 10 },
      3: { halign: "center" },
      4: { halign: "center" },
      5: { halign: "center" },
      6: { halign: "center" },
      7: { halign: "right" },
      8: { halign: "right" },
      9: { halign: "right", fontStyle: "bold" },
    },
  });

  const afterSummaryY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? 100;

  // Table 2: Rincian Aktivitas
  const detailTitleY = afterSummaryY + 10;
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("2. Rincian Aktivitas Disetujui / Direkap", margin, detailTitleY);

  autoTable(doc, {
    startY: detailTitleY + 3,
    margin: { left: margin, right: margin },
    theme: "striped",
    head: [
      [
        "No",
        "Tanggal",
        "Pegawai",
        "Kategori",
        "Kode",
        "Kegiatan / Kelas",
        "Waktu & Durasi",
        "Keterangan / Tukar Jadwal",
        "PIC / HRD",
      ],
    ],
    body:
      details.length > 0
        ? details.map((d, i) => {
            const kegiatan = [
              d.judulKegiatan,
              [d.program, d.namaKelas].filter(Boolean).join(" - "),
            ]
              .filter(Boolean)
              .join("\n");
            const ketParts: string[] = [];
            if (d.isTukarJadwal) {
              ketParts.push(
                d.penggantiDariNama
                  ? `Tukar jadwal (ganti ${d.penggantiDariNama})`
                  : "Tukar jadwal",
              );
            }
            if (d.keterangan) ketParts.push(d.keterangan);
            const approvers = [
              d.picNama ? `PIC: ${d.picNama}` : null,
              d.hrdNama ? `HRD: ${d.hrdNama}` : null,
            ]
              .filter(Boolean)
              .join("\n");
            return [
              String(i + 1),
              formatTanggalShort(d.tanggal),
              d.namaUser,
              KATEGORI_REKAP_LABELS[d.kategori],
              d.kode,
              kegiatan,
              `${d.jamMulai}–${d.jamSelesai}\n(${formatDurationMinutes(d.durasiMenit)})`,
              ketParts.join(" · ") || "—",
              approvers || "—",
            ];
          })
        : [["—", "Belum ada rincian aktivitas", "", "", "", "", "", "", ""]],
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 7.5,
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 2.3,
      valign: "top",
    },
    columnStyles: {
      0: { halign: "center", cellWidth: 9 },
      1: { cellWidth: 23 },
      4: { cellWidth: 25 },
      6: { cellWidth: 26 },
    },
  });

  // Page numbers on all pages
  const pageCount = doc.getNumberOfPages();
  const pageH = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `${org.namaSistem} · Rekap Penugasan & Lembur ${periodLabel}`,
      margin,
      pageH - 7,
    );
    doc.text(`Halaman ${p} dari ${pageCount}`, pageWidth - margin, pageH - 7, {
      align: "right",
    });
  }

  const ym = `${year}-${String(month).padStart(2, "0")}`;
  doc.save(`Rekap-Penugasan-Lembur-${ym}.pdf`);
}

// ─── EXCEL REKAP BULANAN HRD ─────────────────────────────────────────────────

export function downloadCombinedRekapExcel(params: {
  year: number;
  month: number;
  perUser: CombinedRekapUserRow[];
  details: CombinedRekapDetailItem[];
}): void {
  const { year, month, perUser, details } = params;
  const wb = XLSX.utils.book_new();

  const summarySheetRows = perUser.map((u, idx) => ({
    No: idx + 1,
    "Nama Pegawai": u.namaUser,
    Jabatan: u.jabatanUser ?? "-",
    "Jml Lembur": u.jumlahLembur,
    "Durasi Lembur (Menit)": u.menitLembur,
    "Jml Pengawas Ujian": u.jumlahPengawasUjian,
    "Jml Admin Jaga": u.jumlahAdminJaga,
    "Jml Penugasan Lainnya": u.jumlahLainnya,
    "Total Penugasan": u.totalPenugasan,
    "Durasi Penugasan (Menit)": u.menitPenugasan,
    "Total Durasi Gabungan (Menit)": u.totalMenitGabungan,
    "Total Durasi Gabungan": formatDurationMinutes(u.totalMenitGabungan),
  }));

  const detailSheetRows = details.map((d, idx) => ({
    No: idx + 1,
    Kode: d.kode,
    Tanggal: d.tanggal,
    "Nama Pegawai": d.namaUser,
    Jabatan: d.jabatanUser ?? "-",
    Kategori: KATEGORI_REKAP_LABELS[d.kategori],
    Program: d.program ?? "-",
    Kelas: d.namaKelas ?? "-",
    "Kegiatan / Materi": d.judulKegiatan,
    "Jam Mulai": d.jamMulai,
    "Jam Selesai": d.jamSelesai,
    "Durasi (Menit)": d.durasiMenit,
    Durasi: formatDurationMinutes(d.durasiMenit),
    "Tukar Jadwal": d.isTukarJadwal ? "Ya" : "Tidak",
    "Menggantikan": d.penggantiDariNama ?? "-",
    Keterangan: d.keterangan ?? "-",
    "PIC Verifikator": d.picNama ?? "-",
    "HRD Rekap": d.hrdNama ?? "-",
  }));

  const wsSummary = XLSX.utils.json_to_sheet(
    summarySheetRows.length > 0
      ? summarySheetRows
      : [{ Info: "Tidak ada data pada periode ini" }],
  );
  wsSummary["!cols"] = [
    { wch: 5 },
    { wch: 26 },
    { wch: 22 },
    { wch: 12 },
    { wch: 20 },
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
    { wch: 16 },
    { wch: 22 },
    { wch: 24 },
    { wch: 20 },
  ];

  const wsDetail = XLSX.utils.json_to_sheet(
    detailSheetRows.length > 0
      ? detailSheetRows
      : [{ Info: "Tidak ada rincian aktivitas pada periode ini" }],
  );
  wsDetail["!cols"] = [
    { wch: 5 },
    { wch: 18 },
    { wch: 12 },
    { wch: 24 },
    { wch: 20 },
    { wch: 18 },
    { wch: 14 },
    { wch: 22 },
    { wch: 32 },
    { wch: 10 },
    { wch: 11 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 22 },
    { wch: 30 },
    { wch: 22 },
    { wch: 22 },
  ];

  XLSX.utils.book_append_sheet(wb, wsSummary, "Ringkasan Pegawai");
  XLSX.utils.book_append_sheet(wb, wsDetail, "Rincian Aktivitas");

  const ym = `${year}-${String(month).padStart(2, "0")}`;
  XLSX.writeFile(wb, `Rekap-Penugasan-Lembur-${ym}.xlsx`);
}
