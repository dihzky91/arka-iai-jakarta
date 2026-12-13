import { addDaysToIsoDate, parseIsoDateTimeInJakarta } from "@/lib/utils";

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

// ─── FASE 2: PURE JAKARTA WORK-DATE, SHIFT, WINDOW & GEOFENCE HELPERS ────────

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Memvalidasi format tanggal kalender ISO `YYYY-MM-DD` secara ketat
 * (menolak tanggal tidak valid seperti 2026-02-30 atau 2026-13-01).
 */
export function isValidIsoDate(value: string): boolean {
  const match = value.match(ISO_DATE_PATTERN);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Memvalidasi jam template `HH:mm` (`00:00` sampai `23:59`).
 */
export function isValidHHmm(value: string): boolean {
  return HHMM_PATTERN.test(value);
}

/**
 * Menormalisasi kolom Postgres `time` (`HH:mm:ss` atau `HH:mm`) ke `HH:mm`.
 */
export function normalizeTimeToHHmm(value: string): string {
  const trimmed = value.trim();
  if (HHMM_PATTERN.test(trimmed)) return trimmed;
  const hms = trimmed.match(/^([01]\d|2[0-3]):([0-5]\d):[0-5]\d$/);
  if (hms) return `${hms[1]}:${hms[2]}`;
  return trimmed;
}

/**
 * Mengembalikan ISO weekday (1 = Senin .. 7 = Minggu) untuk tanggal ISO Jakarta,
 * independen terhadap timezone host.
 */
export function getIsoWeekdayForJakartaDate(
  isoDate: string,
): 1 | 2 | 3 | 4 | 5 | 6 | 7 {
  if (!isValidIsoDate(isoDate)) {
    throw new Error(`Tanggal ISO tidak valid: ${isoDate}`);
  }
  const [y, m, d] = isoDate.split("-").map(Number);
  const utcDay = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay(); // 0=Min .. 6=Sab
  return (utcDay === 0 ? 7 : utcDay) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
}

/**
 * Menghitung durasi shift dalam menit (positif dan < 1440 menit).
 * Mengembalikan `null` jika format jam invalid atau durasi <= 0 atau >= 24 jam.
 */
export function calculateShiftDurationMinutes(
  startTime: string,
  endTime: string,
  endDayOffset: 0 | 1,
): number | null {
  const normStart = normalizeTimeToHHmm(startTime);
  const normEnd = normalizeTimeToHHmm(endTime);
  if (!isValidHHmm(normStart) || !isValidHHmm(normEnd)) return null;
  if (endDayOffset !== 0 && endDayOffset !== 1) return null;

  const [sh, sm] = normStart.split(":").map(Number);
  const [eh, em] = normEnd.split(":").map(Number);
  const startMin = sh! * 60 + sm!;
  const endMin = eh! * 60 + em! + endDayOffset * 1440;
  const duration = endMin - startMin;

  if (duration <= 0 || duration >= 1440) return null;
  return duration;
}

export function validateShiftDefinition(input: {
  startTime: string;
  endTime: string;
  endDayOffset: number;
  lateToleranceMinutes: number;
}): { ok: true; durationMinutes: number } | { ok: false; error: string } {
  const normStart = normalizeTimeToHHmm(input.startTime);
  const normEnd = normalizeTimeToHHmm(input.endTime);
  if (!isValidHHmm(normStart) || !isValidHHmm(normEnd)) {
    return { ok: false, error: "Format jam shift harus HH:mm (00:00–23:59)." };
  }
  if (input.endDayOffset !== 0 && input.endDayOffset !== 1) {
    return { ok: false, error: "Offset hari selesai harus 0 atau 1." };
  }
  if (
    !Number.isInteger(input.lateToleranceMinutes) ||
    input.lateToleranceMinutes < 0 ||
    input.lateToleranceMinutes > 120
  ) {
    return {
      ok: false,
      error: "Toleransi keterlambatan harus bilangan bulat 0–120 menit.",
    };
  }
  const durationMinutes = calculateShiftDurationMinutes(
    normStart,
    normEnd,
    input.endDayOffset,
  );
  if (durationMinutes === null) {
    return {
      ok: false,
      error: "Durasi shift harus lebih dari 0 menit dan kurang dari 24 jam.",
    };
  }
  return { ok: true, durationMinutes };
}

export interface ShiftWindowInstants {
  workDate: string;
  endWorkDate: string;
  startsAt: Date;
  endsAt: Date;
  clockInWindowStart: Date;
  clockInWindowEnd: Date;
  clockOutWindowEnd: Date;
  freezeAt: Date;
}

const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
const EIGHT_HOURS_MS = 8 * 60 * 60 * 1000;

export function getShiftCheckoutGraceEnd(endsAt: Date): Date {
  return new Date(endsAt.getTime() + EIGHT_HOURS_MS);
}

export function getShiftClockWindowEnds(
  workDate: string,
  endsAt: Date,
  endDayOffset: 0 | 1,
): Pick<ShiftWindowInstants, "clockInWindowEnd" | "clockOutWindowEnd"> {
  if (endDayOffset === 1) {
    return {
      clockInWindowEnd: endsAt,
      clockOutWindowEnd: getShiftCheckoutGraceEnd(endsAt),
    };
  }
  const midnight = parseIsoDateTimeInJakarta(addDaysToIsoDate(workDate, 1), "00:00");
  return {
    clockInWindowEnd: midnight,
    // Clock-out menggunakan pembanding inklusif, sehingga 00:00 milik hari berikutnya.
    clockOutWindowEnd: new Date(midnight.getTime() - 1),
  };
}

/**
 * Menghitung seluruh instant UTC dari sebuah shift pada `workDate` WIB:
 * - `startsAt`: `workDate` + `startTime` WIB
 * - `endsAt`: (`workDate` + `endDayOffset`) + `endTime` WIB
 * - `clockInWindowStart`: `startsAt - 4 jam`
 * - Shift satu tanggal: batas clock-in dan clock-out sebelum tengah malam WIB.
 * - Shift lintas tanggal: clock-in sebelum akhir shift, clock-out sampai akhir shift + 8 jam.
 * - `freezeAt`: `startsAt - 4 jam`
 */
export function computeShiftInstants(
  workDate: string,
  shift: { startTime: string; endTime: string; endDayOffset: 0 | 1 },
): ShiftWindowInstants {
  if (!isValidIsoDate(workDate)) {
    throw new Error(`workDate tidak valid: ${workDate}`);
  }
  const normStart = normalizeTimeToHHmm(shift.startTime);
  const normEnd = normalizeTimeToHHmm(shift.endTime);
  const duration = calculateShiftDurationMinutes(
    normStart,
    normEnd,
    shift.endDayOffset,
  );
  if (duration === null) {
    throw new Error("Definisi shift tidak valid (durasi harus > 0 dan < 24 jam).");
  }

  const endWorkDate =
    shift.endDayOffset === 1 ? addDaysToIsoDate(workDate, 1) : workDate;
  const startsAt = parseIsoDateTimeInJakarta(workDate, normStart);
  const endsAt = parseIsoDateTimeInJakarta(endWorkDate, normEnd);
  const clockInWindowStart = new Date(startsAt.getTime() - FOUR_HOURS_MS);

  return {
    workDate,
    endWorkDate,
    startsAt,
    endsAt,
    clockInWindowStart,
    ...getShiftClockWindowEnds(workDate, endsAt, shift.endDayOffset),
    freezeAt: clockInWindowStart,
  };
}

/**
 * Memeriksa apakah dua interval shift `[startsAt, endsAt)` bertumpuk (overlap).
 * Batas menyentuh tepat (`a.endsAt === b.startsAt`) tidak dianggap bertumpuk.
 */
export function doShiftIntervalsOverlap(
  a: { startsAt: Date; endsAt: Date },
  b: { startsAt: Date; endsAt: Date },
): boolean {
  return (
    a.startsAt.getTime() < b.endsAt.getTime() &&
    b.startsAt.getTime() < a.endsAt.getTime()
  );
}

export interface MembershipRangeLike {
  id?: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}

/**
 * Invariant overlap keanggotaan grup (F2-REV-02):
 * Dua rentang setengah-terbuka `[aFrom, aTo)` dan `[bFrom, bTo)` tumpang tindih
 * jika dan hanya jika `aFrom < bTo` dan `bFrom < aTo` (dengan `null` = +∞).
 */
export function doMembershipRangesOverlap(
  a: MembershipRangeLike,
  b: MembershipRangeLike,
): boolean {
  const aBeforeBEnd = b.effectiveTo === null || a.effectiveFrom < b.effectiveTo;
  const bBeforeAEnd = a.effectiveTo === null || b.effectiveFrom < a.effectiveTo;
  return aBeforeBEnd && bBeforeAEnd;
}

export function findOverlappingMembership<T extends MembershipRangeLike>(
  existing: readonly T[],
  candidate: MembershipRangeLike,
  ignoreId?: string,
): T | null {
  for (const item of existing) {
    if (ignoreId && item.id === ignoreId) continue;
    if (doMembershipRangesOverlap(item, candidate)) {
      return item;
    }
  }
  return null;
}

/**
 * Menghitung keterlambatan (menit) terhadap instant `startsAt` shift yang sudah ter-resolve.
 */
export function calculateLateMinutesFromInstant(
  clockInAt: Date,
  startsAt: Date,
  toleransiMenit = 0,
): number {
  const diffMin = Math.floor((clockInAt.getTime() - startsAt.getTime()) / 60_000);
  if (diffMin <= toleransiMenit) return 0;
  return diffMin;
}

export interface GeofencePoint {
  locationId?: number;
  namaLokasi: string;
  lat: number;
  lng: number;
  radiusMeter: number;
}

export interface EvaluatedGeofencePoint extends GeofencePoint {
  distance: number;
  withinRadius: boolean;
}

/**
 * Evaluasi koordinat terhadap daftar lokasi geofence (inklusif pada batas tepat `distance <= radiusMeter`).
 */
export function evaluateGeofencePoints(
  latitude: number,
  longitude: number,
  points: readonly GeofencePoint[],
): {
  matched: EvaluatedGeofencePoint | null;
  nearest: EvaluatedGeofencePoint | null;
} {
  if (points.length === 0) return { matched: null, nearest: null };

  const evaluated: EvaluatedGeofencePoint[] = points.map((pt) => {
    const distance = haversineDistanceMeters(latitude, longitude, pt.lat, pt.lng);
    return {
      ...pt,
      distance,
      withinRadius: distance <= pt.radiusMeter,
    };
  });

  evaluated.sort((a, b) => a.distance - b.distance);
  const matched = evaluated.find((e) => e.withinRadius) ?? null;
  return { matched, nearest: evaluated[0] ?? null };
}
