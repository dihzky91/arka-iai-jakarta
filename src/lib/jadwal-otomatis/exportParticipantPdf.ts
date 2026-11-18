import type {
  Assignment,
  Instructor,
  KelasDetail,
  Session,
} from "@/components/jadwal-otomatis/jadwal-detail/types";
import { getDayNameId } from "./scheduleSimulator";

const MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function formatDateIndonesian(isoDate: string | null | undefined): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate ?? "-";
  const [y, m, d] = isoDate.split("-").map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) return isoDate;
  const monthName = MONTHS_ID[m - 1] ?? "";
  return `${d} ${monthName} ${y}`;
}

function formatTimeDot(timeStr: string): string {
  return timeStr.replace(":", ".");
}

type LoadedLogo = {
  dataUrl: string;
  width: number;
  height: number;
};

async function loadLogoDataUrl(): Promise<LoadedLogo | null> {
  try {
    const response = await fetch("/iai-logo.png");
    if (!response.ok) return null;
    const blob = await response.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Gagal membaca logo"));
      reader.readAsDataURL(blob);
    });

    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () =>
        resolve({
          width: img.naturalWidth || 100,
          height: img.naturalHeight || 100,
        });
      img.onerror = () => resolve({ width: 100, height: 100 });
      img.src = dataUrl;
    });

    return { dataUrl, width: dims.width, height: dims.height };
  } catch {
    return null;
  }
}

export async function exportParticipantSchedulePdf(params: {
  kelas: KelasDetail;
  sessions: Session[];
  assignments: Assignment[];
  instructors: Instructor[];
}) {
  const { kelas, sessions, assignments, instructors } = params;

  const activeSessions = [...sessions]
    .filter((s) => s.status !== "cancelled")
    .sort((a, b) => {
      if (a.scheduledDate !== b.scheduledDate) {
        return a.scheduledDate.localeCompare(b.scheduledDate);
      }
      return a.timeSlotStart.localeCompare(b.timeSlotStart);
    });

  if (activeSessions.length === 0) {
    throw new Error("Belum ada sesi aktif untuk diekspor.");
  }

  const assignBySession = new Map(assignments.map((a) => [a.sessionId, a]));
  const instructorMap = new Map(instructors.map((i) => [i.id, i.name]));

  const resolveInstructorName = (sessionId: string): string | null => {
    const assignment = assignBySession.get(sessionId);
    if (!assignment) return null;
    if (assignment.actualInstructorId) {
      return instructorMap.get(assignment.actualInstructorId) ?? assignment.plannedInstructorName;
    }
    return assignment.plannedInstructorName;
  };

  // Group sessions by scheduledDate
  const byDate = new Map<string, Session[]>();
  for (const s of activeSessions) {
    const list = byDate.get(s.scheduledDate) ?? [];
    list.push(s);
    byDate.set(s.scheduledDate, list);
  }

  type PdfRow = {
    isExamHighlight: boolean;
    cells: [string, string, string, string, string, string, string];
  };

  const rows: PdfRow[] = [];

  for (const [dateStr, daySessions] of byDate.entries()) {
    const dayName = getDayNameId(dateStr);
    const formattedDate = formatDateIndonesian(dateStr);
    const allExam = daySessions.every((s) => s.isExamDay);

    if (allExam) {
      const subjects = Array.from(
        new Set(
          daySessions.flatMap((s) =>
            s.examSubjects && s.examSubjects.length > 0 ? s.examSubjects : ["UJIAN EVALUASI"],
          ),
        ),
      );
      const timeRange = daySessions
        .map((s) => `${formatTimeDot(s.timeSlotStart)}-${formatTimeDot(s.timeSlotEnd)}`)
        .join("\n");
      const assignedInstructors = Array.from(
        new Set(
          daySessions
            .map((s) => resolveInstructorName(s.id))
            .filter((n): n is string => Boolean(n)),
        ),
      );

      rows.push({
        isExamHighlight: true,
        cells: [
          "",
          formattedDate,
          dayName,
          "",
          timeRange,
          subjects.join(" & ").toUpperCase(),
          assignedInstructors.length > 0 ? assignedInstructors.join("\n") : "TIM UJIAN",
        ],
      });
      continue;
    }

    const noText = daySessions
      .map((s) => (s.isExamDay ? "Ujian" : String(s.sessionNumber ?? "")))
      .join("\n");
    const sesiCount = String(daySessions.length);
    const waktuText = daySessions
      .map((s) => `${formatTimeDot(s.timeSlotStart)}-${formatTimeDot(s.timeSlotEnd)}`)
      .join("\n");

    const materiParts: string[] = [];
    for (const s of daySessions) {
      const text = s.isExamDay
        ? `UJIAN: ${(s.examSubjects ?? []).join(", ") || "Evaluasi"}`
        : s.materiName ?? `Sesi ${s.sessionNumber ?? ""}`;
      if (!materiParts.includes(text)) {
        materiParts.push(text);
      }
    }

    const instructorParts = Array.from(
      new Set(
        daySessions
          .map((s) => resolveInstructorName(s.id))
          .filter((n): n is string => Boolean(n)),
      ),
    );

    rows.push({
      isExamHighlight: false,
      cells: [
        noText,
        formattedDate,
        dayName,
        sesiCount,
        waktuText,
        materiParts.join("\n"),
        instructorParts.length > 0 ? instructorParts.join("\n") : "-",
      ],
    });
  }

  const [{ default: jsPDF }, { default: autoTable }, loadedLogo] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    loadLogoDataUrl(),
  ]);

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const centerX = pageWidth / 2;

  let cursorY = 8;
  if (loadedLogo) {
    const logoHeight = 19;
    const logoWidth = Math.min(36, (loadedLogo.width / loadedLogo.height) * logoHeight);
    doc.addImage(loadedLogo.dataUrl, "PNG", centerX - logoWidth / 2, cursorY, logoWidth, logoHeight);
    cursorY += logoHeight + 3;
  }

  // Kotak kode kelas ringkas di kanan atas (pas dengan isi teks)
  const modeLabel = kelas.mode === "online" ? "VIRTUAL" : "TATAP MUKA";
  const compactClassLabel = kelas.namaKelas
    .replace(/\bReguler\b/gi, "R.")
    .replace(/\bVirtual\b/gi, "")
    .replace(/\bTatap Muka\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(6);
  const maxBoxTextWidth = 30;
  const wrappedTitle = doc.splitTextToSize(compactClassLabel || kelas.namaKelas.toUpperCase(), maxBoxTextWidth) as string[];
  const boxLines = [...wrappedTitle, modeLabel];
  const longestLineWidth = Math.max(...boxLines.map((line) => doc.getTextWidth(line)));
  const boxWidth = Math.max(22, longestLineWidth + 5);
  const lineHeight = 2.9;
  const boxHeight = boxLines.length * lineHeight + 2.8;
  const boxX = pageWidth - 12 - boxWidth;
  const boxY = 9;

  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.3);
  doc.rect(boxX, boxY, boxWidth, boxHeight);
  boxLines.forEach((line, index) => {
    doc.text(line, boxX + boxWidth / 2, boxY + 3.4 + index * lineHeight, { align: "center" });
  });

  // Kop & Judul Tengah
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("IKATAN AKUNTAN INDONESIA", centerX, cursorY, { align: "center" });
  cursorY += 4;
  doc.setFontSize(8);
  doc.text("WILAYAH DKI JAKARTA", centerX, cursorY, { align: "center" });
  cursorY += 4.5;

  doc.setFontSize(8.5);
  doc.text(
    `PELATIHAN ${kelas.programName.toUpperCase()} - ${kelas.namaKelas.toUpperCase()}`,
    centerX,
    cursorY,
    { align: "center" },
  );
  cursorY += 4;

  doc.setFontSize(8);
  doc.text(
    `JADWAL ${kelas.classTypeName.toUpperCase()} (${modeLabel})`,
    centerX,
    cursorY,
    { align: "center" },
  );
  cursorY += 4;

  const startId = formatDateIndonesian(kelas.startDate).toUpperCase();
  const endId = formatDateIndonesian(
    kelas.endDate ?? activeSessions[activeSessions.length - 1]?.scheduledDate,
  ).toUpperCase();
  doc.text(`PERIODE ${startId} s/d ${endId}`, centerX, cursorY, { align: "center" });
  cursorY += 4;

  const compactMode = rows.length > 26;

  autoTable(doc, {
    startY: cursorY,
    margin: { top: 10, left: 12, right: 12, bottom: 10 },
    showHead: "everyPage",
    head: [["No", "TANGGAL", "HARI", "SESI", "WAKTU", "MATERI", "INSTRUKTUR"]],
    body: rows.map((r) => r.cells),
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: compactMode ? 6.5 : 7,
      cellPadding: compactMode ? 1.1 : 1.4,
      textColor: [20, 20, 20],
      lineColor: [140, 140, 140],
      lineWidth: 0.2,
      valign: "middle",
    },
    headStyles: {
      fillColor: [23, 55, 110],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      halign: "center",
      fontSize: 7,
    },
    columnStyles: {
      0: { cellWidth: 10, halign: "center" },
      1: { cellWidth: 28, halign: "center" },
      2: { cellWidth: 15, halign: "center" },
      3: { cellWidth: 10, halign: "center" },
      4: { cellWidth: 22, halign: "center" },
      5: { cellWidth: 65, halign: "left" },
      6: { cellWidth: 36, halign: "center" },
    },
    didParseCell: (hookData) => {
      if (hookData.section !== "body") return;
      const rowMeta = rows[hookData.row.index];
      if (rowMeta?.isExamHighlight) {
        hookData.cell.styles.fillColor = [23, 55, 110];
        hookData.cell.styles.textColor = [255, 255, 255];
        hookData.cell.styles.fontStyle = "bold";
      }
    },
  });

  const safeName = kelas.namaKelas.replace(/[\\/:*?"<>|]/g, "-").toLowerCase();
  doc.save(`jadwal-peserta-${safeName}.pdf`);
}
