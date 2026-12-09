import { APP_TIME_ZONE } from "@/lib/utils";

export interface CorrectionPrefillRow {
  checkInAt: string | null;
  checkOutAt: string | null;
}

export interface CorrectionPrefillFields {
  inDate: string;
  inTime: string;
  outDate: string;
  outTime: string;
}

export function toWibParts(
  iso: string | null,
): { date: string; time: string } | null {
  if (!iso) return null;
  const formatted = new Date(iso).toLocaleString("sv-SE", {
    timeZone: APP_TIME_ZONE,
    hour12: false,
  });
  const [date, time] = formatted.split(" ");
  if (!date || !time) return null;
  return { date, time: time.slice(0, 5) };
}

/**
 * Membangun nilai field form koreksi untuk tanggal aktif. Sisi tanpa jam
 * efektif dikosongkan (bukan mempertahankan nilai tanggal sebelumnya).
 */
export function buildCorrectionPrefill(
  workDate: string,
  row: CorrectionPrefillRow | null,
): CorrectionPrefillFields {
  const inParts = row ? toWibParts(row.checkInAt) : null;
  const outParts = row ? toWibParts(row.checkOutAt) : null;
  return {
    inDate: inParts?.date ?? workDate,
    inTime: inParts?.time ?? "",
    outDate: outParts?.date ?? workDate,
    outTime: outParts?.time ?? "",
  };
}
