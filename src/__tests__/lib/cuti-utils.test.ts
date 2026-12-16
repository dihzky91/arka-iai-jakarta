import { describe, expect, it } from "vitest";
import { createCutiSchema } from "@/lib/validators/cuti.schema";
import {
  calculateWorkingDays,
  enumerateDates,
  isValidIsoDate,
  isWeekendIso,
  rangesOverlap,
} from "@/lib/cuti-utils";

describe("cuti-utils", () => {
  it("validates ISO dates strictly", () => {
    expect(isValidIsoDate("2026-12-07")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("07-12-2026")).toBe(false);
  });

  it("identifies Saturday and Sunday as weekend", () => {
    // 2026-12-07 is Monday
    expect(isWeekendIso("2026-12-07")).toBe(false);
    expect(isWeekendIso("2026-12-11")).toBe(false); // Friday
    expect(isWeekendIso("2026-12-12")).toBe(true); // Saturday
    expect(isWeekendIso("2026-12-13")).toBe(true); // Sunday
  });

  it("excludes weekends when calculating working days across Friday-Monday", () => {
    const res = calculateWorkingDays("2026-12-11", "2026-12-14");
    expect(res).toEqual({
      totalCalendarDays: 4,
      workingDays: 2,
      weekendDays: 2,
      holidayDays: 0,
      workingDateList: ["2026-12-11", "2026-12-14"],
    });
  });

  it("excludes cuti bersama / holidays from working days without double-counting weekends", () => {
    // Thu Dec 24 (working), Fri Dec 25 (holiday), Sat Dec 26 (weekend), Sun Dec 27 (weekend), Mon Dec 28 (working)
    const res = calculateWorkingDays("2026-12-24", "2026-12-28", [
      "2026-12-25",
      "2026-12-26",
    ]);
    expect(res).toEqual({
      totalCalendarDays: 5,
      workingDays: 2,
      weekendDays: 2,
      holidayDays: 1,
      workingDateList: ["2026-12-24", "2026-12-28"],
    });
  });

  it("returns 0 working days for weekend-only range", () => {
    const res = calculateWorkingDays("2026-12-12", "2026-12-13");
    expect(res.workingDays).toBe(0);
    expect(res.weekendDays).toBe(2);
    expect(res.workingDateList).toEqual([]);
  });

  it("returns empty list when end date precedes start date", () => {
    expect(enumerateDates("2026-12-15", "2026-12-10")).toEqual([]);
  });

  it("detects overlapping date ranges", () => {
    expect(rangesOverlap("2026-12-10", "2026-12-12", "2026-12-12", "2026-12-15")).toBe(true);
    expect(rangesOverlap("2026-12-10", "2026-12-12", "2026-12-13", "2026-12-15")).toBe(false);
    expect(rangesOverlap("2026-12-10", "2026-12-20", "2026-12-12", "2026-12-14")).toBe(true);
  });
});


describe("Kebijakan pengajuan baru", () => {
  const input = { tanggalMulai: "2026-12-21", tanggalSelesai: "2026-12-21", alasan: "Keperluan pribadi", approverStep1Id: "approver" };
  it("menolak kategori lainnya pada server, tanpa menghapus tipe historis", () => {
    expect(createCutiSchema.safeParse({ ...input, jenisCuti: "lainnya" }).success).toBe(false);
    expect(createCutiSchema.safeParse({ ...input, jenisCuti: "tahunan" }).success).toBe(true);
  });
});
