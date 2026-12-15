export type ImportedHolidayJenis = "national_holiday" | "cuti_bersama";

export interface ParsedIcsHoliday {
  tanggal: string;
  keterangan: string;
  suggestedJenis: ImportedHolidayJenis;
}

const ICS_DATE_RE = /^(\d{4})(\d{2})(\d{2})/;

function parseIcsDateToIso(rawValue: string): { iso: string; isDateOnly: boolean } | null {
  const match = rawValue.trim().match(ICS_DATE_RE);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  return { iso, isDateOnly: !rawValue.includes("T") };
}

function addDaysUtc(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n|\\N/g, " ")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

export function classifyHolidaySummary(summary: string): ImportedHolidayJenis {
  return /cuti\s+bersama/i.test(summary) ? "cuti_bersama" : "national_holiday";
}

/**
 * Parse konten iCalendar (.ics) menjadi daftar hari libur untuk tahun tertentu.
 * Mendukung DTSTART/DTEND berformat DATE maupun DATETIME (RFC 5545).
 */
export function parseIcsHolidays(icsContent: string, tahun: number): ParsedIcsHoliday[] {
  if (!icsContent.trim()) return [];

  // RFC 5545 line unfolding (CRLF/LF followed by space or tab)
  const unfolded = icsContent.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  const byDate = new Map<string, ParsedIcsHoliday>();
  let inEvent = false;
  let dtStartRaw: string | null = null;
  let dtEndRaw: string | null = null;
  let summaryRaw: string | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      dtStartRaw = null;
      dtEndRaw = null;
      summaryRaw = null;
      continue;
    }

    if (line === "END:VEVENT") {
      if (inEvent && dtStartRaw && summaryRaw) {
        const start = parseIcsDateToIso(dtStartRaw);
        const summary = unescapeIcsText(summaryRaw).slice(0, 200);
        if (start && summary) {
          const end = dtEndRaw ? parseIcsDateToIso(dtEndRaw) : null;
          let inclusiveEndIso = start.iso;
          if (end) {
            inclusiveEndIso = end.isDateOnly ? addDaysUtc(end.iso, -1) : end.iso;
            if (inclusiveEndIso < start.iso) {
              inclusiveEndIso = start.iso;
            }
          }

          let cursor = start.iso;
          for (let i = 0; i < 31 && cursor <= inclusiveEndIso; i++) {
            if (Number(cursor.slice(0, 4)) === tahun && !byDate.has(cursor)) {
              byDate.set(cursor, {
                tanggal: cursor,
                keterangan: summary,
                suggestedJenis: classifyHolidaySummary(summary),
              });
            }
            cursor = addDaysUtc(cursor, 1);
          }
        }
      }
      inEvent = false;
      continue;
    }

    if (!inEvent) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx).toUpperCase();
    const valPart = line.slice(colonIdx + 1);
    const baseKey = keyPart.split(";")[0];

    if (baseKey === "DTSTART") {
      dtStartRaw = valPart;
    } else if (baseKey === "DTEND") {
      dtEndRaw = valPart;
    } else if (baseKey === "SUMMARY") {
      summaryRaw = valPart;
    }
  }

  return Array.from(byDate.values()).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
}
