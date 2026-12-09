import { describe, expect, it } from "vitest";
import { haversineDistanceMeters } from "@/lib/absensi-utils";
import {
  INVALID_SHIFT_CASES,
  PHASE2_SCENARIO_MATRIX,
  SYNTHETIC_FIXED_WEEKDAYS,
  SYNTHETIC_GPS_POINTS,
  SYNTHETIC_HOLIDAYS,
  SYNTHETIC_LOCATIONS,
  SYNTHETIC_RAW_ATTENDANCE_ROWS,
  SYNTHETIC_ROSTER_DAYS,
  SYNTHETIC_SHIFTS,
  SYNTHETIC_USERS,
  type Phase2TestId,
} from "@/__tests__/fixtures/attendance-phase2.fixtures";

describe("Fase 2 synthetic fixtures & test scenario matrix integrity", () => {
  it("covers all required Phase 2 test IDs (A-01..A-09 and R-04)", () => {
    const requiredIds: Phase2TestId[] = [
      "A-01",
      "A-02",
      "A-03",
      "A-04",
      "A-05",
      "A-06",
      "A-07",
      "A-08",
      "A-09",
      "R-04",
    ];
    const covered = PHASE2_SCENARIO_MATRIX.map((s) => s.testId);
    expect(covered).toEqual(requiredIds);
  });

  it("provides valid GPS boundary fixtures verified against haversineDistanceMeters", () => {
    const main = SYNTHETIC_LOCATIONS.mainOffice;
    const branch = SYNTHETIC_LOCATIONS.branchSite;

    const dExact = haversineDistanceMeters(
      SYNTHETIC_GPS_POINTS.exactMainOffice.lat,
      SYNTHETIC_GPS_POINTS.exactMainOffice.lng,
      main.lat,
      main.lng,
    );
    const dInside = haversineDistanceMeters(
      SYNTHETIC_GPS_POINTS.nearBoundaryInsideMain.lat,
      SYNTHETIC_GPS_POINTS.nearBoundaryInsideMain.lng,
      main.lat,
      main.lng,
    );
    const dExactBoundary = haversineDistanceMeters(
      SYNTHETIC_GPS_POINTS.exactBoundaryMain.lat,
      SYNTHETIC_GPS_POINTS.exactBoundaryMain.lng,
      main.lat,
      main.lng,
    );
    const dOutside = haversineDistanceMeters(
      SYNTHETIC_GPS_POINTS.outsideBoundaryMain.lat,
      SYNTHETIC_GPS_POINTS.outsideBoundaryMain.lng,
      main.lat,
      main.lng,
    );
    const dBranchToMain = haversineDistanceMeters(
      SYNTHETIC_GPS_POINTS.exactBranchSite.lat,
      SYNTHETIC_GPS_POINTS.exactBranchSite.lng,
      main.lat,
      main.lng,
    );
    const dBranchToBranch = haversineDistanceMeters(
      SYNTHETIC_GPS_POINTS.exactBranchSite.lat,
      SYNTHETIC_GPS_POINTS.exactBranchSite.lng,
      branch.lat,
      branch.lng,
    );

    expect(dExact).toBe(0);
    expect(dInside).toBeLessThanOrEqual(main.radiusMeter);
    expect(dInside).toBeGreaterThan(main.radiusMeter - 10);
    expect(dExactBoundary).toBe(main.radiusMeter);
    expect(dOutside).toBeGreaterThan(main.radiusMeter);
    expect(dBranchToBranch).toBe(0);
    expect(dBranchToMain).toBeGreaterThan(main.radiusMeter);
  });

  it("includes overnight, midnight, archived, and invalid shift edge cases", () => {
    expect(SYNTHETIC_SHIFTS.overnightV1.endDayOffset).toBe(1);
    expect(SYNTHETIC_SHIFTS.midnightStartV1.startTime).toBe("00:00");
    expect(SYNTHETIC_SHIFTS.midnightStartV1.lateToleranceMinutes).toBe(120);
    expect(SYNTHETIC_SHIFTS.archivedLegacyV1.archivedAt).toBeTruthy();
    expect(INVALID_SHIFT_CASES.length).toBeGreaterThanOrEqual(6);
  });

  it("defines complete 7 ISO weekdays, roster states, holiday override, and mixed/DingTalk raw rows", () => {
    expect(SYNTHETIC_FIXED_WEEKDAYS.map((w) => w.isoWeekday)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(SYNTHETIC_ROSTER_DAYS.some((r) => r.state === "published" && r.shiftVersionId === null)).toBe(true);
    expect(SYNTHETIC_ROSTER_DAYS.some((r) => r.state === "draft")).toBe(true);
    expect(SYNTHETIC_HOLIDAYS.workingOverrideOnNationalHoliday.workDate).toBe(
      SYNTHETIC_HOLIDAYS.nationalHoliday.workDate,
    );

    const sources = new Set(SYNTHETIC_RAW_ATTENDANCE_ROWS.map((r) => r.sumber));
    expect(sources.has("arka")).toBe(true);
    expect(sources.has("manual")).toBe(true);
    expect(sources.has("dingtalk")).toBe(true);

    // Fixture historis DingTalk wajib mencakup linked (userId != null) dan unlinked (userId == null)
    const dingtalkRows = SYNTHETIC_RAW_ATTENDANCE_ROWS.filter(
      (r) => r.sumber === "dingtalk",
    );
    expect(dingtalkRows.some((r) => r.userId !== null)).toBe(true);
    expect(dingtalkRows.some((r) => r.userId === null)).toBe(true);

    // Role & auth matrix mencakup inactive, legacy sync-only, manager, dan super admin
    expect(SYNTHETIC_USERS.inactiveUser.isActive).toBe(false);
    expect(SYNTHETIC_USERS.legacySyncOnlyAdmin.capabilities).toContain("absensi:sync");
    expect(SYNTHETIC_USERS.legacySyncOnlyAdmin.capabilities).not.toContain("absensi:manage");
    expect(SYNTHETIC_USERS.managerAttendance.capabilities).toContain("absensi:report_all");
  });
});
