const BULAN_ID = [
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

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Tambah sejumlah hari ke tanggal ISO YYYY-MM-DD tanpa terpengaruh timezone lokal.
 */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatTanggalIndonesiaPanjang(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const bulan = BULAN_ID[monthIdx] ?? "";
  return `${day} ${bulan} ${year}`.trim();
}

export function joinNamaKelas(kelasNames: string[]): string {
  const clean = kelasNames.map((name) => name.trim()).filter(Boolean);
  if (clean.length === 0) return "";
  if (clean.length === 1) return clean[0] ?? "";
  if (clean.length === 2) return `${clean[0] ?? ""} dan ${clean[1] ?? ""}`;
  return `${clean.slice(0, -1).join(", ")}, dan ${clean[clean.length - 1] ?? ""}`;
}

export function buildScheduleAnnouncementTitle(params: {
  kelasNames: string[];
  includePengawas: boolean;
  includeAdminJaga: boolean;
}): string {
  const { kelasNames, includePengawas, includeAdminJaga } = params;
  const kelasLabel = joinNamaKelas(kelasNames);

  let prefix = "Jadwal Pengawas Ujian";
  if (includePengawas && includeAdminJaga) {
    prefix = "Jadwal Pengawas Ujian dan Lembur Admin";
  } else if (!includePengawas && includeAdminJaga) {
    prefix = "Jadwal Lembur Admin";
  }

  return kelasLabel ? `${prefix} ${kelasLabel}` : prefix;
}

/**
 * Menghasilkan HTML kartu memo resmi bergaya INTRA untuk pengumuman jadwal pengawas / lembur admin.
 */
export function buildScheduleMemoHtml(params: {
  title: string;
  dateIso: string;
  includePengawas: boolean;
  includeAdminJaga: boolean;
  signature?: string;
}): string {
  const {
    title,
    dateIso,
    includePengawas,
    includeAdminJaga,
    signature = "ME",
  } = params;

  const heading =
    !includePengawas && includeAdminJaga
      ? "Jadwal Lembur Admin Terbaru"
      : "Jadwal Ujian Terbaru";
  const formattedDate = formatTanggalIndonesiaPanjang(dateIso);
  const safeTitle = escapeHtml(title.trim());
  const safeSignature = escapeHtml(signature.trim() || "ME");

  return [
    `<div style="max-width:680px;margin:0 auto;padding:28px 32px;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 4px 16px rgba(15,23,42,0.05);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1e293b;">`,
    `  <h2 style="margin:0 0 6px;text-align:center;font-size:22px;font-weight:700;color:#1e3a8a;letter-spacing:-0.01em;">${heading}</h2>`,
    `  <p style="margin:0 0 18px;text-align:center;font-size:13px;color:#64748b;">Jakarta, ${formattedDate}</p>`,
    `  <hr style="border:none;border-top:2px solid #1e3a8a;margin:0 0 22px;" />`,
    `  <p style="margin:0 0 14px;font-size:14px;color:#334155;">Dear All,</p>`,
    `  <div style="margin:0 0 18px;padding:14px 16px;background:#eff6ff;border-left:4px solid #1d4ed8;border-radius:8px;font-size:14px;font-weight:600;color:#1e3a8a;">`,
    `    ${safeTitle}`,
    `  </div>`,
    `  <p style="margin:0 0 24px;font-size:14px;color:#334155;">Terima kasih atas perhatian dan kerja samanya.</p>`,
    `  <hr style="border:none;border-top:1px solid #e2e8f0;margin:0 0 16px;" />`,
    `  <p style="margin:0;text-align:center;font-size:13px;color:#64748b;">Salam,</p>`,
    `  <p style="margin:4px 0 0;text-align:center;font-size:14px;font-weight:700;color:#334155;">${safeSignature}</p>`,
    `</div>`,
  ].join("\n");
}
