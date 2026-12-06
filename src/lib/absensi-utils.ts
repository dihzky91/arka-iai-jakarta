export interface ShiftConfigLike {
  weekdayJamMasuk: string;
  weekdayJamPulang: string;
  weekendJamMasuk: string;
  weekendJamPulang: string;
  toleransiTerlambatMenit: number;
}

const EARTH_RADIUS_METERS = 6_371_000;

/**
 * Hitung jarak garis lurus (meter) antara dua koordinat GPS memakai rumus Haversine.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

/**
 * Tentukan shift (Weekday vs Weekend) dari tanggal ISO `YYYY-MM-DD` (zona Asia/Jakarta).
 * Sabtu (6) dan Minggu (0) = Weekend; Senin-Jumat = Weekday.
 */
export function getShiftForJakartaDate(
  isoDate: string,
  config: ShiftConfigLike,
): {
  isWeekend: boolean;
  label: string;
  jamMasuk: string;
  jamPulang: string;
} {
  const parts = isoDate.split("-").map(Number);
  const y = parts[0] ?? 2026;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const isWeekend = utcDay === 0 || utcDay === 6;

  return isWeekend
    ? {
        isWeekend: true,
        label: "Weekend",
        jamMasuk: config.weekendJamMasuk,
        jamPulang: config.weekendJamPulang,
      }
    : {
        isWeekend: false,
        label: "Weekday",
        jamMasuk: config.weekdayJamMasuk,
        jamPulang: config.weekdayJamPulang,
      };
}

/**
 * Hitung keterlambatan dalam menit dari waktu clock-in (UTC Date) terhadap jam shift Jakarta (`HH:mm`).
 */
export function calculateLateMinutes(
  clockInDate: Date,
  isoDate: string,
  shiftJamMasuk: string,
  toleransiMenit = 0,
): number {
  const dateParts = isoDate.split("-").map(Number);
  const timeParts = shiftJamMasuk.split(":").map(Number);
  const y = dateParts[0] ?? 2026;
  const m = dateParts[1] ?? 1;
  const d = dateParts[2] ?? 1;
  const hh = timeParts[0] ?? 9;
  const mm = timeParts[1] ?? 0;
  // Jam Jakarta = UTC+7, jadi konversi ke UTC dengan mengurangi 7 jam
  const scheduledUtcMs = Date.UTC(y, m - 1, d, hh - 7, mm, 0);
  const diffMin = Math.floor((clockInDate.getTime() - scheduledUtcMs) / 60_000);
  if (diffMin <= toleransiMenit) return 0;
  return diffMin;
}

/**
 * Hitung durasi lembur dalam menit dari `HH:mm` mulai ke `HH:mm` selesai.
 * Mengembalikan 0 jika invalid atau selesai <= mulai.
 */
export function calculateOvertimeMinutes(
  jamMulai: string,
  jamSelesai: string,
): number {
  const startMatch = jamMulai.match(/^(\d{2}):(\d{2})$/);
  const endMatch = jamSelesai.match(/^(\d{2}):(\d{2})$/);
  if (!startMatch || !endMatch) return 0;

  const startMin = Number(startMatch[1]) * 60 + Number(startMatch[2]);
  const endMin = Number(endMatch[1]) * 60 + Number(endMatch[2]);
  if (
    Number(startMatch[1]) > 23 ||
    Number(startMatch[2]) > 59 ||
    Number(endMatch[1]) > 23 ||
    Number(endMatch[2]) > 59
  ) {
    return 0;
  }

  return endMin > startMin ? endMin - startMin : 0;
}

export function formatDurationMinutes(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return "0 menit";
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} menit`;
  if (mins === 0) return `${hours} jam`;
  return `${hours} jam ${mins} menit`;
}
