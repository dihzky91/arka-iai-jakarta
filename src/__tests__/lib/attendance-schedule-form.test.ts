import { describe, expect, it } from "vitest";
import {
  deriveScheduleForm,
  findMatchingVersionId,
  planWeek,
  toShiftTiming,
  type FixedDay,
  type ScheduleShift,
} from "@/lib/attendance-schedule-form";

const version = (id: string, startTime: string, endTime: string) => ({
  id,
  startTime,
  endTime,
  endDayOffset: 0 as const,
  lateToleranceMinutes: 0,
});

const shifts: ScheduleShift[] = [
  {
    id: "s1",
    code: "REGULER",
    archivedAt: null,
    versions: [
      version("wd", "09:00", "17:00"),
      version("fri", "09:00", "17:30"),
    ],
  },
  {
    id: "s2",
    code: "JDW_LAIN",
    archivedAt: null,
    versions: [version("other", "07:00", "12:00")],
  },
  {
    id: "s3",
    code: "LAMA",
    archivedAt: "2026-01-01",
    versions: [version("old", "06:00", "11:00")],
  },
];

// Senin–Kamis 09:00–17:00, Jumat 09:00–17:30, akhir pekan libur.
const previous: FixedDay[] = [1, 2, 3, 4, 5, 6, 7].map((isoWeekday) => ({
  isoWeekday,
  shiftVersionId: isoWeekday === 5 ? "fri" : isoWeekday < 5 ? "wd" : null,
}));

describe("form jadwal tetap", () => {
  it("mempertahankan jam berbeda per hari pada blok yang tidak diubah", () => {
    const { form, mixed } = deriveScheduleForm(previous, shifts);
    expect(mixed).toBe(true);
    const next = { ...form, weekend: { ...form.weekend, days: [6] } };
    const plan = planWeek(next, form, previous, shifts);
    expect(plan.slice(0, 5)).toEqual(previous.slice(0, 5));
    expect(plan[5]).toEqual({
      isoWeekday: 6,
      timing: toShiftTiming("09:00", "15:00", "0"),
    });
    expect(plan[6]).toEqual({ isoWeekday: 7, shiftVersionId: null });
  });

  it("menyeragamkan hari yang dicentang bila blok diubah", () => {
    const { form } = deriveScheduleForm(previous, shifts);
    const next = { ...form, weekday: { ...form.weekday, endTime: "18:00" } };
    const timing = toShiftTiming("09:00", "18:00", "0");
    expect(planWeek(next, form, previous, shifts).slice(0, 5)).toEqual(
      [1, 2, 3, 4, 5].map((isoWeekday) => ({ isoWeekday, timing })),
    );
  });

  it("memakai jam tiap hari saat versi lama berasal dari shift arsip", () => {
    const archived: ScheduleShift[] = [
      shifts[0]!,
      {
        id: "s4",
        code: "JUMAT",
        archivedAt: "2026-01-01",
        versions: [version("fri-old", "09:00", "16:00")],
      },
    ];
    const days = previous.map((day) =>
      day.isoWeekday === 5 ? { ...day, shiftVersionId: "fri-old" } : day,
    );
    const { form } = deriveScheduleForm(days, archived);

    const plan = planWeek(form, form, days, archived);

    expect(plan.slice(0, 4)).toEqual(days.slice(0, 4));
    expect(plan[4]).toEqual({
      isoWeekday: 5,
      timing: toShiftTiming("09:00", "16:00", "0"),
    });
  });

  it("tidak memakai ulang shift arsip atau shift kelolaan grup lain", () => {
    expect(
      findMatchingVersionId(
        shifts,
        toShiftTiming("06:00", "11:00", "0"),
        "JDW_A",
      ),
    ).toBeNull();
    expect(
      findMatchingVersionId(
        shifts,
        toShiftTiming("07:00", "12:00", "0"),
        "JDW_A",
      ),
    ).toBeNull();
    expect(
      findMatchingVersionId(
        shifts,
        toShiftTiming("07:00", "12:00", "0"),
        "JDW_LAIN",
      ),
    ).toBe("other");
    expect(
      findMatchingVersionId(
        shifts,
        toShiftTiming("09:00", "17:00", "0"),
        "JDW_A",
      ),
    ).toBe("wd");
  });

  it("menganggap jam pulang yang melewati tengah malam sebagai hari berikutnya", () => {
    expect(toShiftTiming("22:00", "06:00", "5")).toMatchObject({
      endDayOffset: 1,
      lateToleranceMinutes: 5,
    });
  });
});
