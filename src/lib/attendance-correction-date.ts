import { isValidIsoDate } from "@/lib/absensi-utils";

/**
 * F3.3-REV-05: pisahkan tanggal awal (dari CTA / work date) dari batas atas.
 * - Nilai awal memakai tanggal CTA bila valid dan tidak melewati hari ini WIB.
 * - Batas atas selalu hari ini WIB agar tanggal sah yang lebih baru tetap bisa
 *   dipilih, sementara tanggal masa depan tetap ditolak.
 */
export function resolveCorrectionDateBounds(
  ctaDate: string | null | undefined,
  todayIso: string,
): { initialDate: string; maxDate: string } {
  const initialDate =
    ctaDate && isValidIsoDate(ctaDate) && ctaDate <= todayIso
      ? ctaDate
      : todayIso;
  return { initialDate, maxDate: todayIso };
}
