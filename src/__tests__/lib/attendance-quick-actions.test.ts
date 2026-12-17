import { describe, expect, it } from "vitest";
import { getAttendanceQuickActions } from "@/lib/attendance-quick-actions";

describe("attendance quick actions", () => {
  it("keeps sickness, permission and history accessible independent of cuti RBAC", () => {
    const actions = getAttendanceQuickActions({});
    expect(actions.absence.map(a => a.id)).toEqual(["sakit", "izin", "partial", "history"]);
    expect(actions.corrections).toEqual([]);
    expect(actions.other).toEqual([]);
  });
  it("shows request and list for correction requesters", () => {
    expect(getAttendanceQuickActions({canRequestCorrection:true}).corrections.map(a=>a.id)).toEqual(["correction-new","correction-list"]);
  });
  it("does not grant correction creation to reviewers or managers", () => {
    for (const access of [{canApproveCorrection:true},{canManageCorrection:true}]) {
      expect(getAttendanceQuickActions(access).corrections.map(a=>a.id)).toEqual(["correction-list"]);
    }
  });
  it("keeps management, reports and absence verification independent", () => {
    expect(getAttendanceQuickActions({canManageAttendanceGroups:true}).other.map(a=>a.id)).toEqual(["manage"]);
    expect(getAttendanceQuickActions({canReadReports:true}).other.map(a=>a.id)).toEqual(["report"]);
    expect(getAttendanceQuickActions({canReviewAbsence:true}).other.map(a=>a.id)).toEqual(["review","partial-review"]);
  });
});
