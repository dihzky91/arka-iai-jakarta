import { describe, expect, it } from "vitest";
import { jakartaToday, isIsoDate, resolveLogbookPeriod, logbookDateInPeriod, logbookPage } from "@/lib/jadwal-ujian/logbook-period";
import { getNotificationTargetUrl } from "@/lib/notifications";
import { DEFAULT_ROLE_CAPABILITIES } from "@/lib/rbac/capabilities";

describe("course logbook periods", () => {
  it.each(["2026-12-14", "2026-12-16", "2026-12-18", "2026-12-19", "2026-12-20"])("normalizes %s within its Jakarta calendar week", (date) => {
    expect(resolveLogbookPeriod(date, "weekdays", date)).toMatchObject({ start: "2026-12-14", end: "2026-12-18" });
    expect(resolveLogbookPeriod(date, "weekend", date)).toMatchObject({ start: "2026-12-19", end: "2026-12-20" });
  });
  it("uses Jakarta midnight and handles December / January boundaries", () => {
    expect(jakartaToday(new Date("2026-12-31T17:00:00Z"))).toBe("2027-01-01");
    expect(resolveLogbookPeriod("2027-01-01", "weekdays", "2027-01-01")).toEqual({ start: "2026-12-28", end: "2027-01-01", defaultDate: "2027-01-01" });
    expect(resolveLogbookPeriod("2027-01-01", "weekend", "2027-01-01")).toEqual({ start: "2027-01-02", end: "2027-01-03", defaultDate: "2027-01-02" });
  });
  it("rejects impossible dates and dates outside selected period", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2024-02-29")).toBe(true);
    expect(() => resolveLogbookPeriod("2026-13-01")).toThrow();
    expect(logbookDateInPeriod("2026-12-19", "2026-12-14", "2026-12-18")).toBe(false);
    expect(logbookDateInPeriod("2026-12-18", "2026-12-14", "2026-12-18")).toBe(true);
  });
  it("bounds pagination input", () => {
    for (const invalid of ["-1", "0", "2.5", "Infinity", "10001", "foo"]) expect(logbookPage(invalid)).toBe(1);
    expect(logbookPage("3")).toBe(3);
  });
  it("keeps weekend notification URLs unchanged while routing weekday mentions separately", () => {
    expect(getNotificationTargetUrl({ type: "mention", entitasType: "weekend_briefing", entitasId: "2026-12-19" })).toBe("/jadwal-ujian/catatan-weekend?weekend=2026-12-19");
    expect(getNotificationTargetUrl({ type: "mention", entitasType: "weekday_briefing", entitasId: "2026-12-14" })).toBe("/jadwal-ujian/catatan-weekend?period=weekdays&date=2026-12-14");
  });
  it("gives viewer readonly permissions", () => {
    expect(DEFAULT_ROLE_CAPABILITIES.viewer).toContain("course_logbook:view");
    expect(DEFAULT_ROLE_CAPABILITIES.viewer).not.toContain("course_logbook:write");
    expect(DEFAULT_ROLE_CAPABILITIES.viewer).not.toContain("course_logbook:manage");
  });
});
