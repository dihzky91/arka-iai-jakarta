import { isValidIsoDate } from "./cuti-utils";

const DAY_MS = 86_400_000;
function daysBetween(start: string, end: string) {
  if (!isValidIsoDate(start) || !isValidIsoDate(end)) throw new Error("Tanggal tidak valid.");
  return (Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / DAY_MS;
}

/** A first report may be submitted today or retrospectively within 30 calendar days. */
export function isAbsenceReportDateAllowed(startDate: string, today: string): boolean {
  const difference = daysBetween(startDate, today);
  return difference >= 0 && difference <= 30;
}

/** Consecutive calendar dates describe sickness duration, separate from affected work dates. */
export function isSickEvidenceRequired(startDate: string, endDate: string): boolean {
  const duration = daysBetween(startDate, endDate) + 1;
  if (duration < 1 || duration > 366) throw new Error("Periode sakit tidak valid.");
  return duration >= 2;
}

/** The third effective work day AFTER actual return. null means insufficient schedule data. */
export function sickEvidenceDeadline(actualReturnDate: string, effectiveWorkDates: readonly string[]): string | null {
  if (!isValidIsoDate(actualReturnDate)) throw new Error("Tanggal kembali tidak valid.");
  const unique = Array.from(new Set(effectiveWorkDates.filter((date) =>
    isValidIsoDate(date) && date > actualReturnDate,
  ))).sort();
  return unique[2] ?? null;
}

export function getSickEvidenceState(input: {
  required: boolean;
  hasEvidence: boolean;
  dueDate: string | null;
  today: string;
}): "optional" | "complete" | "pending" | "review_required" {
  if (input.hasEvidence) return "complete";
  if (!input.required) return "optional";
  if (input.dueDate && input.today > input.dueDate) return "review_required";
  return "pending";
}
