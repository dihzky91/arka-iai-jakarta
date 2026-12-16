import { NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import { getDataSuratCuti } from "@/server/actions/suratCuti";
import { JENIS_CUTI_LABEL } from "@/lib/cuti-utils";

export const dynamic = "force-dynamic";

function formatTanggalIndo(isoDate: string): string {
  const date = new Date(isoDate + (isoDate.includes("T") ? "" : "T00:00:00"));
  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatTanggalWaktuIndo(isoDate: string): string {
  const date = new Date(isoDate);
  return (
    date.toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }) +
    ", " +
    date.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }) +
    " WIB"
  );
}

function formatJenisSurat(jenis: string): string {
  if (jenis === "lainnya") return "Cuti Khusus / Lainnya";
  return JENIS_CUTI_LABEL[jenis] ?? jenis;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  try {
    const res = await getDataSuratCuti(id);
    if (!res.ok || !res.data) {
      return NextResponse.json(
        { error: res.error ?? "Data tidak ditemukan." },
        { status: 404 },
      );
    }

    const data = res.data;

    if (data.status !== "disetujui") {
      return NextResponse.json(
        { error: "Hanya cuti yang sudah disetujui yang bisa dicetak." },
        { status: 400 },
      );
    }

    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const marginLeft = 18;
    const marginRight = 18;
    const contentWidth = pageWidth - marginLeft - marginRight;

    // Top accent bar
    doc.setFillColor(139, 30, 36); // IAI Maroon
    doc.rect(0, 0, pageWidth, 4, "F");

    let y = 16;

    // Header
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(139, 30, 36);
    doc.text("IKATAN AKUNTAN INDONESIA · WILAYAH DKI JAKARTA", marginLeft, y);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(15, 23, 42);
    doc.text("Formulir Pengajuan Cuti", marginLeft, y + 6.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(`Jakarta, ${formatTanggalIndo(data.tanggalPengajuan)}`, marginLeft, y + 11.5);

    // Status pill & ref code on top right
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(167, 243, 208);
    doc.roundedRect(pageWidth - marginRight - 34, y - 3, 34, 7.5, 3, 3, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(4, 120, 87);
    doc.text("DISETUJUI", pageWidth - marginRight - 17, y + 2, { align: "center" });

    if (data.approvalCode) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`No. Ref: ${data.approvalCode}`, pageWidth - marginRight, y + 10.5, {
        align: "right",
      });
    }

    y += 16;
    doc.setDrawColor(226, 232, 240);
    doc.line(marginLeft, y, pageWidth - marginRight, y);
    y += 7;

    // 2-Column Info Cards (Pemohon & Tujuan)
    const colGap = 6;
    const colW = (contentWidth - colGap) / 2;
    const cardH = 34;

    // Left Card: Data Pemohon
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(marginLeft, y, colW, cardH, 2.5, 2.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text("DATA PEMOHON", marginLeft + 4, y + 6);

    const pemohonRows: Array<[string, string]> = [
      ["Nama", data.namaPemohon],
      ...(data.jabatanPemohon ? ([["Jabatan", data.jabatanPemohon]] as Array<[string, string]>) : []),
      ["Divisi", data.divisiPemohon],
      ["Bergabung", data.tahunBergabung],
    ];
    let py = y + 12;
    for (const [label, val] of pemohonRows) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(label, marginLeft + 4, py);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      doc.text(val, marginLeft + colW - 4, py, { align: "right" });
      py += 5.2;
    }

    // Right Card: Kepada Yth.
    const rightX = marginLeft + colW + colGap;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(rightX, y, colW, cardH, 2.5, 2.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text("KEPADA YTH.", rightX + 4, y + 6);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(data.namaApprover ?? "Pimpinan", rightX + 4, y + 13);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(data.jabatanApprover ?? "Direktur Eksekutif", rightX + 4, y + 18);
    doc.text("Ikatan Akuntan Indonesia", rightX + 4, y + 24);
    doc.text("Wilayah DKI Jakarta — Di Tempat", rightX + 4, y + 29);

    y += cardH + 7;

    // Rincian Permohonan Cuti Card
    const alasanLines = doc.splitTextToSize(data.alasan, contentWidth - 8) as string[];
    const rincianH = 26 + alasanLines.length * 4.8 + 6;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(marginLeft, y, contentWidth, rincianH, 2.5, 2.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(139, 30, 36);
    doc.text("RINCIAN PERMOHONAN CUTI", marginLeft + 4, y + 6);

    const thirdW = (contentWidth - 8) / 3;
    const periodeStr =
      data.tanggalMulai === data.tanggalSelesai
        ? formatTanggalIndo(data.tanggalMulai)
        : `${formatTanggalIndo(data.tanggalMulai)} s/d ${formatTanggalIndo(data.tanggalSelesai)}`;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text("Jenis Cuti", marginLeft + 4, y + 12.5);
    doc.text("Periode Cuti", marginLeft + 4 + thirdW, y + 12.5);
    doc.text("Durasi", marginLeft + 4 + thirdW * 2, y + 12.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(formatJenisSurat(data.jenisCuti), marginLeft + 4, y + 18);
    doc.setFontSize(8.5);
    doc.text(periodeStr, marginLeft + 4 + thirdW, y + 18, { maxWidth: thirdW - 3 });
    doc.setFontSize(10);
    doc.setTextColor(139, 30, 36);
    doc.text(`${data.jumlahHari} hari kerja`, marginLeft + 4 + thirdW * 2, y + 18);

    doc.setDrawColor(241, 245, 249);
    doc.line(marginLeft + 4, y + 23.5, pageWidth - marginRight - 4, y + 23.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text("Alasan / Keperluan", marginLeft + 4, y + 28.5);
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.text(alasanLines, marginLeft + 4, y + 33.5);

    y += rincianH + 7;

    // Rangkuman Saldo 5-box strip
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`RANGKUMAN SALDO CUTI TAHUNAN (${data.tahunCuti})`, marginLeft, y);
    y += 3;

    const boxGap = 3;
    const boxW = (contentWidth - boxGap * 4) / 5;
    const boxH = 18;
    const saldoBoxes = [
      { label: "Kuota Awal", val: `${data.kuotaAwal} hr`, bg: [248, 250, 252], border: [226, 232, 240], text: [15, 23, 42] },
      { label: "Cuti Bersama", val: `${data.cutiBersamaTerpakai} hr`, bg: [248, 250, 252], border: [226, 232, 240], text: [15, 23, 42] },
      { label: "Sudah Diambil", val: `${data.cutiSudahDiambil} hr`, bg: [248, 250, 252], border: [226, 232, 240], text: [15, 23, 42] },
      { label: "Potong Tahunan", val: `${data.potonganSaldoTahunan} hr`, bg: [239, 246, 255], border: [191, 219, 254], text: [30, 64, 175] },
      { label: "Sisa Cuti", val: `${data.sisaCuti} hr`, bg: [236, 253, 245], border: [167, 243, 208], text: [6, 95, 70] },
    ] as const;

    saldoBoxes.forEach((b, idx) => {
      const bx = marginLeft + idx * (boxW + boxGap);
      doc.setFillColor(b.bg[0], b.bg[1], b.bg[2]);
      doc.setDrawColor(b.border[0], b.border[1], b.border[2]);
      doc.roundedRect(bx, y, boxW, boxH, 2, 2, "FD");

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(b.label, bx + boxW / 2, y + 6.5, { align: "center" });

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(b.text[0], b.text[1], b.text[2]);
      doc.text(b.val, bx + boxW / 2, y + 13.5, { align: "center" });
    });

    y += boxH + 9;

    // Reserve the signature block and seal together before the fixed notes footer.
    if (y + 4 + 44 + 38 > 250) {
      doc.addPage();
      y = 16;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(139, 30, 36);
      doc.text(`Formulir Pengajuan Cuti - ${data.approvalCode ?? data.id}`, marginLeft, y);
      y += 10;
    }

    // Pengesahan & Persetujuan (2 or 3 signature cards)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text("PENGESAHAN & PERSETUJUAN", marginLeft, y);
    y += 3.5;

    const isTwoSteps = data.approvalSteps.length >= 2;
    const step1 = data.approvalSteps[0] ?? null;
    const step2 = isTwoSteps ? data.approvalSteps[1] ?? null : null;

    const sigCount = isTwoSteps ? 3 : 2;
    const sigGap = 4;
    const sigW = (contentWidth - sigGap * (sigCount - 1)) / sigCount;
    const sigH = 44;

    const sigCards: Array<{
      roleTitle: string;
      subtitle: string;
      stampLine1: string;
      stampLine2?: string;
      stampGreen?: boolean;
      name: string;
      jabatan?: string | null;
    }> = [
      {
        roleTitle: "Diajukan oleh",
        subtitle: "Pemohon",
        stampLine1: "Diajukan digital via ARKA",
        stampLine2: formatTanggalIndo(data.tanggalPengajuan),
        name: data.namaPemohon,
        jabatan: data.jabatanPemohon ?? data.divisiPemohon,
      },
      ...(isTwoSteps && step1
        ? [
            {
              roleTitle: "Mengetahui",
              subtitle: step1.stepLabel,
              stampLine1:
                step1.status === "disetujui" ? "Disetujui Digital" : "Menunggu",
              stampLine2: step1.actedAt
                ? formatTanggalWaktuIndo(step1.actedAt)
                : undefined,
              stampGreen: step1.status === "disetujui",
              name: step1.approverNama,
              jabatan: step1.approverJabatan,
            },
          ]
        : []),
      {
        roleTitle: "Menyetujui",
        subtitle:
          isTwoSteps && step2
            ? step2.stepLabel
            : step1?.stepLabel ?? "Approver",
        stampLine1: "Disetujui Digital via ARKA",
        stampLine2: data.approvedAt
          ? `${formatTanggalWaktuIndo(data.approvedAt)}${data.approvalCode ? ` · ${data.approvalCode}` : ""}`
          : undefined,
        stampGreen: true,
        name: data.namaApprover ?? "________________",
        jabatan: data.jabatanApprover,
      },
    ];

    sigCards.forEach((c, idx) => {
      const sx = marginLeft + idx * (sigW + sigGap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(sx, y, sigW, sigH, 2.5, 2.5, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(c.roleTitle, sx + 4, y + 6.5);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(c.subtitle, sx + 4, y + 11, { maxWidth: sigW - 8 });

      // Digital stamp box
      if (c.stampGreen) {
        doc.setFillColor(236, 253, 245);
        doc.setDrawColor(167, 243, 208);
        doc.roundedRect(sx + 4, y + 15, sigW - 8, 12, 1.5, 1.5, "FD");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        doc.setTextColor(6, 95, 70);
        doc.text(c.stampLine1, sx + 6, y + 19.5);
        if (c.stampLine2) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(6.5);
          doc.setTextColor(4, 120, 87);
          doc.text(c.stampLine2, sx + 6, y + 24, { maxWidth: sigW - 12 });
        }
      } else {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(c.stampLine1, sx + 4, y + 20);
        if (c.stampLine2) {
          doc.setFontSize(7);
          doc.text(c.stampLine2, sx + 4, y + 24.5);
        }
      }

      doc.setDrawColor(226, 232, 240);
      doc.line(sx + 4, y + 31.5, sx + sigW - 4, y + 31.5);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(c.name, sx + 4, y + 36.5, { maxWidth: sigW - 8 });

      if (c.jabatan) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(c.jabatan, sx + 4, y + 41, { maxWidth: sigW - 8 });
      }
    });

    // Single system approval seal, below the entire signatory block.
    // Static PDF; does not represent a certified electronic signature.
    const sealX = pageWidth / 2;
    const sealY = y + sigH + 19;
    doc.setDrawColor(4, 120, 87);
    doc.setFillColor(255, 255, 255);
    doc.setLineWidth(0.65);
    doc.circle(sealX, sealY, 15.5, "FD");
    doc.setLineWidth(0.2);
    doc.circle(sealX, sealY, 14, "S");
    doc.setTextColor(4, 120, 87);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("ARKA", sealX, sealY - 7.7, { align: "center" });
    doc.setFontSize(5.8);
    doc.text("DIGITAL SEAL", sealX, sealY - 4.6, { align: "center" });
    doc.setLineWidth(0.8);
    doc.line(sealX - 2.4, sealY - 0.7, sealX - 0.6, sealY + 1);
    doc.line(sealX - 0.6, sealY + 1, sealX + 2.7, sealY - 2.5);
    doc.setFontSize(8.3);
    doc.text("DISETUJUI", sealX, sealY + 5.0, { align: "center" });
    doc.setFontSize(5.8);
    doc.text("FINAL", sealX, sealY + 8.0, { align: "center" });
    doc.setFontSize(4.6);
    doc.text("IAI DKI JAKARTA", sealX, sealY + 11, { align: "center" });
    doc.setLineWidth(0.2);

    // Footer Catatan
    const catatanY = 254;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(marginLeft, catatanY, contentWidth, 24, 2, 2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text("Catatan:", marginLeft + 4, catatanY + 6);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `No. Telepon yang dapat dihubungi selama cuti: ${data.noHpPemohon}`,
      marginLeft + 4,
      catatanY + 11.5,
    );

    if (data.namaDelegasi) {
      const delegasiLine =
        `PIC Pengganti: ${data.namaDelegasi}` +
        (data.jabatanDelegasi ? ` (${data.jabatanDelegasi})` : "") +
        (data.delegasiCatatan ? ` — ${data.delegasiCatatan}` : "");
      doc.text(delegasiLine, marginLeft + 4, catatanY + 17, {
        maxWidth: contentWidth - 8,
      });
    }

    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      "Dokumen elektronik resmi · Diterbitkan melalui sistem ARKA IAI Wilayah DKI Jakarta",
      pageWidth / 2,
      286,
      { align: "center" },
    );

    const pdfBuffer = doc.output("arraybuffer");

    return new NextResponse(pdfBuffer, {
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "private, no-store",
        "Content-Disposition": `inline; filename="Surat_Cuti_${data.namaPemohon.replace(/\s+/g, "_")}_${data.tanggalMulai}.pdf"`,
      },
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (message === "Unauthorized" || message === "Forbidden") {
      return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 403 });
    }
    console.error("[cuti/pdf]", e);
    return NextResponse.json({ error: "Gagal membuat PDF." }, { status: 500 });
  }
}
