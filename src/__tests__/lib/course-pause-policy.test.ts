import { describe, expect, it } from "vitest";
import { intersectsCoursePause, isCoursePauseProgram } from "@/lib/course-pause-policy";
describe("global course break", () => {
  const start = "2026-12-24", end = "2027-01-06";
  const active = {status:"active",startDate:"2026-08-01",endDate:null};
  it("includes all supported programs", () => {
    for (const code of ["BREVET_AB","BREVET_C","BFA"]) expect(isCoursePauseProgram(code,"")).toBe(true);
    expect(isCoursePauseProgram("OTHER","Seminar")).toBe(false);
  });
  it("does not reject a global break because of unrelated or completed classes", () => {
    expect(intersectsCoursePause({...active,startDate:"2027-01-19"},start,end)).toBe(false);
    expect(intersectsCoursePause({...active,endDate:"2026-06-19"},start,end)).toBe(false);
    expect(intersectsCoursePause({...active,status:"completed"},start,end)).toBe(false);
  });
  it("detects classes beginning or ending within the break", () => {
    expect(intersectsCoursePause(active,start,end)).toBe(true);
    expect(intersectsCoursePause({...active,startDate:"2027-01-01"},start,end)).toBe(true);
    expect(intersectsCoursePause({...active,endDate:"2026-12-28"},start,end)).toBe(true);
  });
});
