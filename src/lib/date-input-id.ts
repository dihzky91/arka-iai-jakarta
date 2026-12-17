import { isValidIsoDate } from "./cuti-utils";

/** Only a complete real date may leave the draft input. */
export function parseIndonesianDate(value: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!m || Number(m[3]) < 1900) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  return isValidIsoDate(iso) ? iso : null;
}
export function formatIndonesianDate(iso: string) {
  return isValidIsoDate(iso) ? iso.split("-").reverse().join("/") : "";
}
export function formatDateDraft(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0,2), digits.slice(2,4), digits.slice(4)].filter(Boolean).join("/");
}
export function validOperationalDate(iso: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && Number(iso.slice(0,4)) >= 1900 && isValidIsoDate(iso);
}
