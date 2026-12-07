export const JENIS_CUTI_VALUES = [
  "tahunan",
  "kompensasi",
  "sakit",
  "melahirkan",
  "menikah",
  "kematian",
  "lainnya",
] as const;

export type JenisCutiValue = (typeof JENIS_CUTI_VALUES)[number];

export const JENIS_CUTI_OPTIONS: Array<{
  value: JenisCutiValue;
  label: string;
  potongSaldo: boolean;
  hint?: string;
}> = [
  {
    value: "tahunan",
    label: "Cuti Tahunan",
    potongSaldo: true,
    hint: "Memotong saldo cuti tahunan",
  },
  {
    value: "kompensasi",
    label: "Cuti Kompensasi",
    potongSaldo: true,
    hint: "Memotong saldo cuti kompensasi",
  },
  {
    value: "sakit",
    label: "Cuti Sakit",
    potongSaldo: false,
    hint: "Disarankan melampirkan surat dokter",
  },
  {
    value: "melahirkan",
    label: "Cuti Melahirkan",
    potongSaldo: false,
    hint: "Tidak memotong saldo cuti tahunan",
  },
  {
    value: "menikah",
    label: "Cuti Menikah",
    potongSaldo: false,
    hint: "Tidak memotong saldo cuti tahunan",
  },
  {
    value: "kematian",
    label: "Cuti Kematian",
    potongSaldo: false,
    hint: "Tidak memotong saldo cuti tahunan",
  },
  {
    value: "lainnya",
    label: "Lainnya",
    potongSaldo: false,
    hint: "Cuti/izin khusus sesuai kebijakan",
  },
];

export const JENIS_CUTI_LABEL: Record<string, string> = Object.fromEntries(
  JENIS_CUTI_OPTIONS.map((item) => [item.value, item.label]),
);

export const STATUS_CUTI_LABEL: Record<string, string> = {
  draft: "Draft",
  diajukan: "Menunggu Persetujuan",
  disetujui: "Disetujui",
  ditolak: "Ditolak",
  dibatalkan: "Dibatalkan",
};

export const STATUS_CUTI_BADGE: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  diajukan: "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  disetujui: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  ditolak: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300",
  dibatalkan: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
};

export const STEP_STATUS_LABEL: Record<string, string> = {
  menunggu: "Menunggu",
  disetujui: "Disetujui",
  ditolak: "Ditolak",
  dibatalkan: "Dibatalkan",
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseUtcIsoDate(isoDate: string): Date | null {
  if (!ISO_DATE_RE.test(isoDate)) return null;
  const [yStr, mStr, dStr] = isoDate.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

function formatUtcIsoDate(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isValidIsoDate(isoDate: string): boolean {
  return parseUtcIsoDate(isoDate) !== null;
}

export function isWeekendIso(isoDate: string): boolean {
  const dt = parseUtcIsoDate(isoDate);
  if (!dt) return false;
  const day = dt.getUTCDay(); // 0 = Sun, 6 = Sat
  return day === 0 || day === 6;
}

export function enumerateDates(startIso: string, endIso: string): string[] {
  const start = parseUtcIsoDate(startIso);
  const end = parseUtcIsoDate(endIso);
  if (!start || !end || start.getTime() > end.getTime()) return [];

  const result: string[] = [];
  const cursor = new Date(start.getTime());
  // Guard max 366 days to prevent runaway loops on invalid inputs
  let guard = 0;
  while (cursor.getTime() <= end.getTime() && guard < 366) {
    result.push(formatUtcIsoDate(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard++;
  }
  return result;
}

export interface WorkingDaysCalculation {
  totalCalendarDays: number;
  workingDays: number;
  weekendDays: number;
  holidayDays: number;
  workingDateList: string[];
}

/**
 * Menghitung hari kerja (Senin–Jumat) dalam rentang inklusif [startIso, endIso].
 * Hari Sabtu, Minggu, dan tanggal di `holidayDates` (mis. cuti bersama) tidak dihitung.
 */
export function calculateWorkingDays(
  startIso: string,
  endIso: string,
  holidayDates?: Iterable<string>,
): WorkingDaysCalculation {
  const allDates = enumerateDates(startIso, endIso);
  if (allDates.length === 0) {
    return {
      totalCalendarDays: 0,
      workingDays: 0,
      weekendDays: 0,
      holidayDays: 0,
      workingDateList: [],
    };
  }

  const holidays = new Set<string>(holidayDates ?? []);
  let weekendDays = 0;
  let holidayDays = 0;
  const workingDateList: string[] = [];

  for (const iso of allDates) {
    if (isWeekendIso(iso)) {
      weekendDays++;
      continue;
    }
    if (holidays.has(iso)) {
      holidayDays++;
      continue;
    }
    workingDateList.push(iso);
  }

  return {
    totalCalendarDays: allDates.length,
    workingDays: workingDateList.length,
    weekendDays,
    holidayDays,
    workingDateList,
  };
}

export function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export function formatIsoDateShortId(isoDate: string): string {
  const dt = parseUtcIsoDate(isoDate);
  if (!dt) return isoDate;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}
