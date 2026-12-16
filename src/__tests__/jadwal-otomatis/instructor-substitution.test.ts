import { describe, expect, it } from "vitest";
import { canSubstituteSession, instructorSlotsOverlap, replacementInstructorId } from "@/lib/jadwal-otomatis/instructor-substitution";

describe("instructor substitution", () => {
  const slot = { scheduledDate: "2027-01-05", timeSlotStart: "09:00", timeSlotEnd: "11:00" };
  it("rejects overlapping time slots including identical slots", () => {
    expect(instructorSlotsOverlap(slot, slot)).toBe(true);
    expect(instructorSlotsOverlap(slot, { ...slot, timeSlotStart: "10:00", timeSlotEnd: "12:00" })).toBe(true);
  });
  it("allows adjacent slots and different dates", () => {
    expect(instructorSlotsOverlap(slot, { ...slot, timeSlotStart: "11:00", timeSlotEnd: "13:00" })).toBe(false);
    expect(instructorSlotsOverlap(slot, { ...slot, scheduledDate: "2027-01-06" })).toBe(false);
  });
  it("restricts substitution to scheduled teaching and makeup sessions", () => {
    const session = { status: "scheduled", isExamDay: false, materiName: "PPh Badan" };
    expect(canSubstituteSession(session)).toBe(true);
    expect(canSubstituteSession({ ...session, status: "makeup" })).toBe(true);
    for (const status of ["completed", "cancelled"]) {
      expect(canSubstituteSession({ ...session, status })).toBe(false);
    }
    expect(canSubstituteSession({ ...session, isExamDay: true })).toBe(false);
    expect(canSubstituteSession({ ...session, materiName: null })).toBe(false);
  });
  it("preserves original assignment and restores it by clearing actual instructor", () => {
    expect(replacementInstructorId("A", "B")).toBe("B");
    expect(replacementInstructorId("A", "A")).toBeNull();
  });
});
