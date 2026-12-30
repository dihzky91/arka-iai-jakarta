import { describe, expect, it } from "vitest";
import { isCoveredByLeaveSnapshot, leaveRangeDates, summarizeLeaveWorkdays, type LeaveWorkdayFact } from "@/lib/leave-workdays";
import { isAbsenceReportDateAllowed, isSickEvidenceRequired, sickEvidenceDeadline, getSickEvidenceState } from "@/lib/absence-policy";

const dates = ["2026-12-18", "2026-12-19", "2026-12-20"] as const;
const fact = (workDate: string, state: string, obligation: LeaveWorkdayFact["obligation"]): LeaveWorkdayFact =>
  ({ workDate, state, obligation, leave: "none", sessionState: "none" });

describe("effective leave dates", () => {
  it("counts weekend staff's actual schedule", () => {
    expect(summarizeLeaveWorkdays(dates, [
      fact(dates[0], "off", "none"),
      fact(dates[1], "scheduled", "required"),
      fact(dates[2], "scheduled", "required"),
    ]).workingDateList).toEqual(dates.slice(1));
  });
  it("counts weekday and working overrides without day-name assumptions", () => {
    expect(summarizeLeaveWorkdays(dates, [
      fact(dates[0], "scheduled", "required"),
      fact(dates[1], "holiday", "none"),
      fact(dates[2], "scheduled", "required"),
    ]).workingDateList).toEqual([dates[0], dates[2]]);
  });
  it("surfaces unresolved schedules and existing absences/session conflicts", () => {
    const result = summarizeLeaveWorkdays(dates, [
      { ...fact(dates[0], "scheduled", "required"), sessionState: "completed" },
      { ...fact(dates[1], "scheduled", "none"), leave: "full" },
    ]);
    expect(result.conflictDates).toEqual(dates.slice(0, 2));
    expect(result.unresolvedDates).toEqual(dates.slice(2));
  });
  it("rejects invalid and truncated ranges", () => {
    expect(() => leaveRangeDates("2026-02-30", "2026-03-01")).toThrow();
    expect(() => leaveRangeDates("2026-01-01", "2027-02-01")).toThrow();
    expect(leaveRangeDates(dates[0], dates[2])).toEqual(dates);
  });
});

describe("sick report/evidence policy", () => {
  it("allows H, H+1 and 30 calendar days but not future or day 31", () => {
    expect(isAbsenceReportDateAllowed("2026-12-16", "2026-12-16")).toBe(true);
    expect(isAbsenceReportDateAllowed("2026-12-15", "2026-12-16")).toBe(true);
    expect(isAbsenceReportDateAllowed("2026-11-16", "2026-12-16")).toBe(true);
    expect(isAbsenceReportDateAllowed("2026-11-15", "2026-12-16")).toBe(false);
    expect(isAbsenceReportDateAllowed("2026-12-17", "2026-12-16")).toBe(false);
  });
  it("requires evidence after two consecutive calendar dates", () => {
    expect(isSickEvidenceRequired("2026-12-18", "2026-12-18")).toBe(false);
    expect(isSickEvidenceRequired("2026-12-18", "2026-12-19")).toBe(true);
  });
  it("uses working days after actual return and flags missing evidence for review", () => {
    expect(sickEvidenceDeadline("2026-12-18", ["2026-12-21", "2026-12-22", "2026-12-23"])).toBe("2026-12-23");
    expect(sickEvidenceDeadline("2026-12-18", ["2026-12-19", "2026-12-20"])).toBeNull();
    expect(getSickEvidenceState({ required: true, hasEvidence: false, dueDate: "2026-12-23", today: "2026-12-24" })).toBe("review_required");
    expect(getSickEvidenceState({ required: true, hasEvidence: true, dueDate: "2026-12-23", today: "2026-12-24" })).toBe("complete");
  });
});


describe("immutable snapshot coverage",()=>{
  it("never covers an off date for a new request, retaining legacy range semantics",()=>{
    const range={start:"2026-12-18",end:"2026-12-20"};
    expect(isCoveredByLeaveSnapshot("2026-12-19",{...range,dates:["2026-12-18"]})).toBe(false);
    expect(isCoveredByLeaveSnapshot("2026-12-19",{...range,dates:null})).toBe(true);
    expect(isCoveredByLeaveSnapshot("2026-12-19",{...range,dates:[]})).toBe(false);
  });
});
