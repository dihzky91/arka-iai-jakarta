export type LogbookPeriod = "weekdays" | "weekend";

export function jakartaToday(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function shiftDate(value: string, days: number): string {
  if (!isIsoDate(value)) throw new Error("Tanggal tidak valid.");
  const date = new Date(value + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function resolveLogbookPeriod(input?: string, type: LogbookPeriod = "weekend", today = jakartaToday()) {
  const base = input ?? today;
  if (!isIsoDate(base)) throw new Error("Tanggal periode tidak valid.");
  const day = new Date(base + "T00:00:00Z").getUTCDay();
  const monday = shiftDate(base, -(day + 6) % 7);
  const start = type === "weekdays" ? monday : shiftDate(monday, 5);
  const end = shiftDate(start, type === "weekdays" ? 4 : 1);
  return { start, end, defaultDate: today >= start && today <= end ? today : start };
}

export function logbookDateInPeriod(date: string, start: string, end: string): boolean {
  return isIsoDate(date) && date >= start && date <= end;
}

export function logbookPage(value?: string): number {
  const n = Number(value ?? 1);
  return Number.isSafeInteger(n) && n >= 1 && n <= 10000 ? n : 1;
}
