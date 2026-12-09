import { describe, expect, it } from "vitest";

import {
  cancelAttendanceCorrectionSchema,
  decideAttendanceCorrectionSchema,
  reassignAttendanceCorrectionSchema,
  submitAttendanceCorrectionSchema,
} from "@/lib/validators/attendance-correction.schema";
import { phase3CorrectionCases } from "@/__tests__/fixtures/attendance-phase3.fixtures";

describe("F3.1 — Attendance Correction validator (shape/format)", () => {
  it("accepts a two-sided correction with valid ISO instants", () => {
    const parsed = submitAttendanceCorrectionSchema.safeParse(
      phase3CorrectionCases.validBothSides,
    );
    expect(parsed.success).toBe(true);
  });

  it("accepts a one-sided correction", () => {
    const parsed = submitAttendanceCorrectionSchema.safeParse(
      phase3CorrectionCases.validOneSide,
    );
    expect(parsed.success).toBe(true);
  });

  it("accepts an overnight shift (out on the next calendar day)", () => {
    const parsed = submitAttendanceCorrectionSchema.safeParse(
      phase3CorrectionCases.overnight,
    );
    expect(parsed.success).toBe(true);
  });

  it("rejects when neither side is provided", () => {
    const parsed = submitAttendanceCorrectionSchema.safeParse(
      phase3CorrectionCases.emptySides,
    );
    expect(parsed.success).toBe(false);
  });

  it("rejects out < in but accepts equal instants across different offsets", () => {
    expect(
      submitAttendanceCorrectionSchema.safeParse(
        phase3CorrectionCases.outBeforeIn,
      ).success,
    ).toBe(false);

    // Equal instants, different offsets: 09:00+07:00 === 02:00+00:00.
    expect(
      submitAttendanceCorrectionSchema.safeParse({
        workDate: "2026-12-08",
        proposedInAt: "2026-12-08T09:00:00+07:00",
        proposedOutAt: "2026-12-08T02:00:00+00:00",
        reason: "Waktu sama dengan offset berbeda.",
        clientRequestId: "cr-equal-offset",
      }).success,
    ).toBe(true);
  });

  it("rejects reason shorter than 3 or longer than 500 characters", () => {
    expect(
      submitAttendanceCorrectionSchema.safeParse({
        ...phase3CorrectionCases.validOneSide,
        reason: "ab",
      }).success,
    ).toBe(false);
    expect(
      submitAttendanceCorrectionSchema.safeParse({
        ...phase3CorrectionCases.validOneSide,
        reason: "x".repeat(501),
      }).success,
    ).toBe(false);
  });

  it("rejects invalid work date, invalid instant, and empty clientRequestId", () => {
    expect(
      submitAttendanceCorrectionSchema.safeParse({
        ...phase3CorrectionCases.validOneSide,
        workDate: "2026-13-40",
      }).success,
    ).toBe(false);
    expect(
      submitAttendanceCorrectionSchema.safeParse({
        ...phase3CorrectionCases.validOneSide,
        proposedOutAt: "not-a-date",
      }).success,
    ).toBe(false);
    expect(
      submitAttendanceCorrectionSchema.safeParse({
        ...phase3CorrectionCases.validOneSide,
        clientRequestId: "   ",
      }).success,
    ).toBe(false);
  });

  it("requires a reason when rejecting and allows approve without reason", () => {
    expect(
      decideAttendanceCorrectionSchema.safeParse({
        requestId: "cr-1",
        decision: "reject",
      }).success,
    ).toBe(false);
    expect(
      decideAttendanceCorrectionSchema.safeParse({
        requestId: "cr-1",
        decision: "reject",
        reason: "Jam tidak sesuai bukti.",
      }).success,
    ).toBe(true);
    expect(
      decideAttendanceCorrectionSchema.safeParse({
        requestId: "cr-1",
        decision: "approve",
      }).success,
    ).toBe(true);
  });

  it("requires requestId for cancel and a reason for reassign", () => {
    expect(
      cancelAttendanceCorrectionSchema.safeParse({ requestId: "" }).success,
    ).toBe(false);
    expect(
      reassignAttendanceCorrectionSchema.safeParse({
        requestId: "cr-1",
        approverUserId: "u-appr",
      }).success,
    ).toBe(false);
    expect(
      reassignAttendanceCorrectionSchema.safeParse({
        requestId: "cr-1",
        approverUserId: "u-appr",
        reason: "Pindah approver sesuai jadwal.",
      }).success,
    ).toBe(true);
  });
});
