/**
 * Logika murni form Kelola Absensi: admin mengisi jam kerja weekday/weekend,
 * versi shift dipilih atau dibuat di balik layar.
 */

export const WEEKDAY_DAYS = [1, 2, 3, 4, 5];
export const WEEKEND_DAYS = [6, 7];

export interface ShiftTiming {
  startTime: string;
  endTime: string;
  endDayOffset: 0 | 1;
  lateToleranceMinutes: number;
}

export interface ScheduleShift {
  id: string;
  code: string;
  archivedAt: string | null;
  versions: Array<ShiftTiming & { id: string }>;
}

export interface ScheduleBlock {
  /** Hari ISO (1 = Senin) yang masuk kerja dalam blok ini. */
  days: number[];
  startTime: string;
  endTime: string;
  tolerance: string;
}

export interface ScheduleForm {
  weekday: ScheduleBlock;
  weekend: ScheduleBlock;
}

export interface FixedDay {
  isoWeekday: number;
  shiftVersionId: string | null;
}

/** Jam selesai yang tidak melewati jam mulai berarti selesai keesokan hari. */
export function toShiftTiming(
  startTime: string,
  endTime: string,
  tolerance: string,
): ShiftTiming {
  return {
    startTime,
    endTime,
    endDayOffset: endTime <= startTime ? 1 : 0,
    lateToleranceMinutes: Number(tolerance) || 0,
  };
}

function isSameTiming(a: ShiftTiming, b: ShiftTiming) {
  return (
    a.startTime === b.startTime &&
    a.endTime === b.endTime &&
    a.endDayOffset === b.endDayOffset &&
    a.lateToleranceMinutes === b.lateToleranceMinutes
  );
}

export function findShiftVersion(shifts: ScheduleShift[], versionId: string) {
  for (const shift of shifts) {
    const version = shift.versions.find((item) => item.id === versionId);
    if (version) return { shift, version };
  }
  return null;
}

/**
 * Cari versi shift aktif dengan jam yang sama. Shift kelolaan milik konteks ini
 * diutamakan; shift kelolaan konteks lain dilewati agar namanya tidak tertukar.
 */
export function findMatchingVersionId(
  shifts: ScheduleShift[],
  timing: ShiftTiming,
  ownCode: string,
): string | null {
  const active = shifts.filter((shift) => !shift.archivedAt);
  const ordered = [
    ...active.filter((shift) => shift.code === ownCode),
    ...active.filter(
      (shift) =>
        shift.code !== ownCode && !shift.code.startsWith(MANAGED_PREFIX),
    ),
  ];
  for (const shift of ordered) {
    const match = shift.versions.find((version) =>
      isSameTiming(version, timing),
    );
    if (match) return match.id;
  }
  return null;
}

export const MANAGED_PREFIX = "JDW_";

export function managedShiftCode(key: string) {
  return `${MANAGED_PREFIX}${key}`.toUpperCase().slice(0, 64);
}

function blockFromDays(
  isoDays: number[],
  fixed: FixedDay[],
  shifts: ScheduleShift[],
  fallback: ScheduleBlock,
): { block: ScheduleBlock; mixed: boolean } {
  const working = isoDays.flatMap((day) => {
    const id = fixed.find((item) => item.isoWeekday === day)?.shiftVersionId;
    const found = id ? findShiftVersion(shifts, id) : null;
    return found ? [{ day, version: found.version }] : [];
  });
  const first = working[0]?.version;
  if (!first) return { block: { ...fallback, days: [] }, mixed: false };
  return {
    block: {
      days: working.map((item) => item.day),
      startTime: first.startTime,
      endTime: first.endTime,
      tolerance: String(first.lateToleranceMinutes),
    },
    mixed: working.some((item) => !isSameTiming(item.version, first)),
  };
}

export const DEFAULT_SCHEDULE_FORM: ScheduleForm = {
  weekday: {
    days: WEEKDAY_DAYS,
    startTime: "09:00",
    endTime: "18:00",
    tolerance: "0",
  },
  weekend: { days: [], startTime: "09:00", endTime: "15:00", tolerance: "0" },
};

export function deriveScheduleForm(
  fixed: FixedDay[] | null,
  shifts: ScheduleShift[],
): { form: ScheduleForm; mixed: boolean } {
  if (!fixed || fixed.length === 0) {
    return { form: DEFAULT_SCHEDULE_FORM, mixed: false };
  }
  const weekday = blockFromDays(
    WEEKDAY_DAYS,
    fixed,
    shifts,
    DEFAULT_SCHEDULE_FORM.weekday,
  );
  const weekend = blockFromDays(
    WEEKEND_DAYS,
    fixed,
    shifts,
    DEFAULT_SCHEDULE_FORM.weekend,
  );
  return {
    form: { weekday: weekday.block, weekend: weekend.block },
    mixed: weekday.mixed || weekend.mixed,
  };
}

export type DayPlan =
  | { isoWeekday: number; shiftVersionId: string | null }
  | { isoWeekday: number; timing: ShiftTiming };

/**
 * Susun tujuh hari. Blok yang tidak diubah admin mempertahankan versi shift
 * lama per hari, termasuk bila jam antarhari berbeda.
 */
export function planWeek(
  form: ScheduleForm,
  initial: ScheduleForm,
  previous: FixedDay[] | null,
  shifts: ScheduleShift[],
): DayPlan[] {
  return [...WEEKDAY_DAYS, ...WEEKEND_DAYS].map((isoWeekday): DayPlan => {
    const key = isoWeekday <= 5 ? "weekday" : "weekend";
    const block = form[key];
    const kept = previous?.find((item) => item.isoWeekday === isoWeekday);
    const unchanged = JSON.stringify(block) === JSON.stringify(initial[key]);
    if (unchanged && kept) {
      if (!kept.shiftVersionId) return { isoWeekday, shiftVersionId: null };
      const found = findShiftVersion(shifts, kept.shiftVersionId);
      if (found) {
        if (!found.shift.archivedAt)
          return { isoWeekday, shiftVersionId: kept.shiftVersionId };
        // Versi dari shift arsip ditolak saat simpan draf, jadi cari padanan
        // dengan jam hari itu sendiri, bukan jam blok.
        const { startTime, endTime, endDayOffset, lateToleranceMinutes } =
          found.version;
        return {
          isoWeekday,
          timing: { startTime, endTime, endDayOffset, lateToleranceMinutes },
        };
      }
    }
    if (!block.days.includes(isoWeekday))
      return { isoWeekday, shiftVersionId: null };
    return {
      isoWeekday,
      timing: toShiftTiming(block.startTime, block.endTime, block.tolerance),
    };
  });
}
