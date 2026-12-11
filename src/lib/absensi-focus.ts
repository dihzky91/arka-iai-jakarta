/**
 * F4.2-REV-03: normalisasi tanggal CTA reminder agar halaman Absensi dapat
 * memfokuskan work date yang dituju, termasuk dua tanggal berbeda pada bulan
 * yang sama. Tanggal harus berupa kalender nyata `YYYY-MM-DD`.
 */
export function normalizeWorkDate(
  value: string | null | undefined,
): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, monthNumber, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year!, monthNumber! - 1, day!));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== monthNumber! - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return value;
}

export function getMonthIndexForWorkDate(
  workDate: string,
): { year: number; monthIndex: number } | null {
  const normalized = normalizeWorkDate(workDate);
  if (!normalized) return null;
  const [year, monthNumber] = normalized.split("-").map(Number);
  return { year: year!, monthIndex: monthNumber! - 1 };
}

/**
 * Memilih elemen target yang benar-benar terlihat. Mobile card dan desktop row
 * berbagi `data-focused-work-date`, tetapi salah satunya tersembunyi oleh
 * breakpoint; `getClientRects()` kosong untuk elemen `display:none`.
 */
export function pickVisibleFocusTarget<T extends Element>(
  elements: readonly T[],
): T | null {
  if (elements.length === 0) return null;
  return elements.find((el) => el.getClientRects().length > 0) ?? elements[0]!;
}
