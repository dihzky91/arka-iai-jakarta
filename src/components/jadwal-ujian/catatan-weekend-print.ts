import { formatTanggal } from "@/lib/utils";
import type {
  LogbookKategori,
  WeekendBriefingWorkspace,
  WeekendCommentRow,
} from "@/server/actions/jadwal-ujian/catatanWeekend";

const KATEGORI_LABELS: Record<LogbookKategori, string> = {
  lancar: "Lancar / Normal",
  teknis: "Kendala Teknis",
  pengajar: "Pengajar",
  peserta: "Peserta",
  fasilitas: "Fasilitas / Venue",
  kelas_pengganti: "Kelas Pengganti",
  lainnya: "Lainnya",
};

function isHtmlContent(value: string): boolean {
  return /<\/?[a-z][\s\S]*>/i.test(value);
}

function esc(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderBody(val: string): string {
  return isHtmlContent(val) ? val : `<p>${esc(val).replace(/\n/g, "<br/>")}</p>`;
}

export function buildWeekendReportHtml(
  data: WeekendBriefingWorkspace,
  displayTitle: string,
): string {
  const printedAt = new Date().toLocaleString("id-ID", {
    dateStyle: "long",
    timeStyle: "short",
  });

  const openFollowups = data.logbookEntries.filter(
    (l) => l.status === "perlu_followup",
  );
  const rootComments = data.comments.filter((c) => !c.parentId);
  const repliesByParent = new Map<string, WeekendCommentRow[]>();
  for (const c of data.comments) {
    if (!c.parentId) continue;
    if (!repliesByParent.has(c.parentId)) repliesByParent.set(c.parentId, []);
    repliesByParent.get(c.parentId)!.push(c);
  }
  for (const list of repliesByParent.values()) {
    list.sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
  }

  const sessionsRows =
    data.autoSessions.length > 0
      ? data.autoSessions
          .map(
            (s, idx) => `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${esc(formatTanggal(s.tanggal))}<br/><span class="muted">${esc(s.jamMulai)} – ${esc(s.jamSelesai)}</span></td>
            <td><strong>${esc(s.namaKelas)}</strong><br/><span class="muted">${esc(s.program)}${s.isExamDay ? " · Ujian" : ""}</span></td>
            <td>${esc(s.materi ?? "-")}</td>
            <td>${esc(s.lokasi || s.mode)}</td>
          </tr>`,
          )
          .join("")
      : `<tr><td colspan="5" class="muted" style="text-align:center;padding:12px;">Tidak ada sesi kelas terjadwal pada akhir pekan ini.</td></tr>`;

  const commentsHtml =
    rootComments.length > 0
      ? rootComments
          .map((c) => {
            const replies = repliesByParent.get(c.id) ?? [];
            const repliesHtml =
              replies.length > 0
                ? `<div class="replies">${replies
                    .map(
                      (r) => `
                    <div class="reply">
                      <div class="meta"><strong>${esc(r.authorName)}</strong> · ${esc(new Date(r.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }))}</div>
                      <div class="rich">${renderBody(r.content)}</div>
                    </div>`,
                    )
                    .join("")}</div>`
                : "";
            return `
          <div class="comment-box">
            <div class="meta"><strong>${esc(c.authorName)}</strong> · ${esc(new Date(c.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }))}</div>
            <div class="rich">${renderBody(c.content)}</div>
            ${c.attachmentName ? `<div class="muted" style="margin-top:4px;">Lampiran: ${esc(c.attachmentName)}</div>` : ""}
            ${repliesHtml}
          </div>`;
          })
          .join("")
      : `<p class="muted">Belum ada catatan koordinasi untuk periode ini.</p>`;

  const logbookRows =
    data.logbookEntries.length > 0
      ? data.logbookEntries
          .map((entry, idx) => {
            const katLabel = KATEGORI_LABELS[entry.kategori] ?? entry.kategori;
            const statusText =
              entry.status === "perlu_followup"
                ? `<span class="badge badge-warn">Perlu Follow-up</span>`
                : `<span class="badge badge-ok">Selesai</span>`;
            const followupNote = entry.followupResolvedAt
              ? `<div class="muted" style="margin-top:4px;">Tindak lanjut (${esc(entry.followupResolvedByName ?? "Admin")}): ${esc(entry.followupResolutionNote ?? "Selesai")}</div>`
              : "";
            return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${esc(formatTanggal(entry.eventDate))}${entry.eventTime ? `<br/><span class="muted">${esc(entry.eventTime)}</span>` : ""}</td>
            <td>${esc(entry.kelasNama ?? "Umum")}${entry.lokasi ? `<br/><span class="muted">${esc(entry.lokasi)}</span>` : ""}</td>
            <td>${esc(katLabel)}</td>
            <td><div class="rich">${renderBody(entry.deskripsi)}</div>${followupNote}</td>
            <td>${statusText}<br/><span class="muted">${esc(entry.createdByName)}</span></td>
          </tr>`;
          })
          .join("")
      : `<tr><td colspan="6" class="muted" style="text-align:center;padding:12px;">Belum ada entri logbook pada akhir pekan ini.</td></tr>`;

  const ackRows =
    data.acks.length > 0
      ? data.acks
          .map(
            (a) =>
              `<li><strong>${esc(a.userName)}</strong>${a.note ? ` — ${esc(a.note)}` : ""} <span class="muted">(${esc(new Date(a.acknowledgedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }))})</span></li>`,
          )
          .join("")
      : `<li class="muted">Belum ada konfirmasi staf.</li>`;

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${esc(displayTitle)} — Laporan & Logbook</title>
  <style>
    @page { size: A4 portrait; margin: 14mm 14mm 16mm 14mm; }
    * { box-sizing: border-box; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #111827; font-size: 11px; line-height: 1.5; margin: 0; }
    .header { border-bottom: 2px solid #1e3a8a; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
    .org { font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #1e3a8a; }
    h1 { font-size: 16px; margin: 2px 0 2px 0; color: #0f172a; }
    .subtitle { font-size: 11px; color: #475569; }
    .printed { text-align: right; font-size: 9.5px; color: #64748b; }
    h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #1e3a8a; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 16px 0 8px 0; page-break-after: avoid; }
    .summary-strip { display: flex; gap: 8px; margin-bottom: 12px; }
    .stat { flex: 1; border: 1px solid #cbd5e1; border-radius: 6px; padding: 7px 10px; background: #f8fafc; }
    .stat-label { font-size: 9.5px; color: #64748b; text-transform: uppercase; }
    .stat-val { font-size: 15px; font-weight: 700; color: #0f172a; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 600; font-size: 10px; text-transform: uppercase; color: #334155; }
    tr { page-break-inside: avoid; }
    .note-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; background: #f8fafc; }
    .comment-box { border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; margin-bottom: 8px; page-break-inside: avoid; }
    .replies { border-left: 2px solid #cbd5e1; margin-top: 6px; padding-left: 10px; }
    .reply { margin-top: 6px; }
    .meta { font-size: 10px; color: #475569; margin-bottom: 3px; }
    .muted { color: #64748b; font-size: 10px; }
    .rich p { margin: 2px 0; }
    .rich ul, .rich ol { margin: 4px 0 4px 18px; padding: 0; }
    .badge { display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 9.5px; font-weight: 600; }
    .badge-ok { background: #dcfce7; color: #166534; }
    .badge-warn { background: #fef3c7; color: #92400e; }
    .signatures { display: flex; justify-content: space-between; gap: 24px; margin-top: 28px; page-break-inside: avoid; }
    .sig-col { flex: 1; text-align: center; }
    .sig-line { margin-top: 48px; border-top: 1px solid #334155; padding-top: 4px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="org">Ikatan Akuntan Indonesia — Wilayah Jakarta (ARKA)</div>
      <h1>${esc(displayTitle)}</h1>
      <div class="subtitle">Periode: ${esc(formatTanggal(data.weekendStartDate))} – ${esc(formatTanggal(data.weekendEndDate))}</div>
    </div>
    <div class="printed">
      Dokumen Briefing &amp; Logbook ${data.periodType === "weekdays" ? "Weekdays" : "Weekend"}<br/>
      Dicetak: ${esc(printedAt)}
    </div>
  </div>

  <div class="summary-strip">
    <div class="stat"><div class="stat-label">Kelas / Sesi</div><div class="stat-val">${data.autoSessions.length}</div></div>
    <div class="stat"><div class="stat-label">Catatan Koordinasi</div><div class="stat-val">${data.comments.length}</div></div>
    <div class="stat"><div class="stat-label">Entri Logbook</div><div class="stat-val">${data.logbookEntries.length}</div></div>
    <div class="stat"><div class="stat-label">Perlu Follow-up</div><div class="stat-val">${openFollowups.length}</div></div>
  </div>

  <h2>1. Catatan Utama Briefing</h2>
  <div class="note-box">
    <div class="rich">${data.briefing?.summaryNote ? renderBody(data.briefing.summaryNote) : '<p class="muted">Tidak ada catatan utama yang disematkan.</p>'}</div>
  </div>

  <h2>2. Jadwal Kelas &amp; Ujian</h2>
  <table>
    <thead>
      <tr>
        <th style="width:28px;text-align:center;">No</th>
        <th style="width:125px;">Tanggal &amp; Jam</th>
        <th style="width:165px;">Kelas / Program</th>
        <th>Materi</th>
        <th style="width:105px;">Lokasi / Mode</th>
      </tr>
    </thead>
    <tbody>${sessionsRows}</tbody>
  </table>

  <h2>3. Buku Logbook Kejadian Lapangan</h2>
  <table>
    <thead>
      <tr>
        <th style="width:28px;text-align:center;">No</th>
        <th style="width:100px;">Waktu</th>
        <th style="width:125px;">Kelas &amp; Lokasi</th>
        <th style="width:80px;">Kategori</th>
        <th>Laporan Kejadian &amp; Tindak Lanjut</th>
        <th style="width:95px;">Status / Pelapor</th>
      </tr>
    </thead>
    <tbody>${logbookRows}</tbody>
  </table>

  <h2>4. Catatan Koordinasi &amp; Diskusi</h2>
  ${commentsHtml}

  ${data.periodType === "weekend" ? `<h2>5. Konfirmasi Staf</h2><ul style="margin:4px 0 0 18px;padding:0;">${ackRows}</ul>` : ""}

  <div class="signatures">
    <div class="sig-col">
      <div class="muted">Dilaporkan oleh,</div>
      <div class="sig-line">${data.periodType === "weekdays" ? "Tim Kursus" : "Staf Admin Weekend"}</div>
    </div>
    <div class="sig-col">
      <div class="muted">Diketahui / Diterima oleh,</div>
      <div class="sig-line">Koordinator Operasional</div>
    </div>
  </div>

  <script>
    window.onload = function () {
      window.focus();
      window.print();
    };
  </script>
</body>
</html>`;
}
