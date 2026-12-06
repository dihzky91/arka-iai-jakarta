import { describe, expect, it } from "vitest";
import {
  calculateLateMinutes,
  calculateOvertimeMinutes,
  formatDurationMinutes,
  getShiftForJakartaDate,
  haversineDistanceMeters,
} from "../absensi-utils";

const CONFIG = {
  weekdayJamMasuk: "09:00",
  weekdayJamPulang: "18:00",
  weekendJamMasuk: "09:00",
  weekendJamPulang: "17:00",
  toleransiTerlambatMenit: 0,
};

describe("absensi-utils", () => {
  it("calculates Haversine distance accurately", () => {
    // Same point -> 0m
    expect(haversineDistanceMeters(-6.2088, 106.8456, -6.2088, 106.8456)).toBe(0);
    // ~111m per 0.001 deg latitude
    const dist = haversineDistanceMeters(-6.2088, 106.8456, -6.2098, 106.8456);
    expect(dist).toBeGreaterThan(100);
    expect(dist).toBeLessThan(125);
  });

  it("detects Weekday vs Weekend shift correctly", () => {
    // 2026-12-07 is Monday (Weekday)
    const wd = getShiftForJakartaDate("2026-12-07", CONFIG);
    expect(wd.isWeekend).toBe(false);
    expect(wd.jamMasuk).toBe("09:00");
    expect(wd.jamPulang).toBe("18:00");

    // 2026-12-05 is Saturday (Weekend)
    const we = getShiftForJakartaDate("2026-12-05", CONFIG);
    expect(we.isWeekend).toBe(true);
    expect(we.jamMasuk).toBe("09:00");
    expect(we.jamPulang).toBe("17:00");
  });

  it("calculates late minutes in Asia/Jakarta timezone", () => {
    // 08:55 WIB = 01:55 UTC -> on time
    expect(
      calculateLateMinutes(new Date("2026-12-07T01:55:00Z"), "2026-12-07", "09:00", 0),
    ).toBe(0);

    // 09:15 WIB = 02:15 UTC -> 15 minutes late
    expect(
      calculateLateMinutes(new Date("2026-12-07T02:15:00Z"), "2026-12-07", "09:00", 0),
    ).toBe(15);

    // Within tolerance (15 min late with 15 min tolerance -> 0)
    expect(
      calculateLateMinutes(new Date("2026-12-07T02:15:00Z"), "2026-12-07", "09:00", 15),
    ).toBe(0);
  });

  it("calculates overtime duration and formats text", () => {
    expect(calculateOvertimeMinutes("18:00", "20:30")).toBe(150);
    expect(calculateOvertimeMinutes("20:00", "18:00")).toBe(0);
    expect(formatDurationMinutes(150)).toBe("2 jam 30 menit");
    expect(formatDurationMinutes(120)).toBe("2 jam");
    expect(formatDurationMinutes(45)).toBe("45 menit");
  });
});
