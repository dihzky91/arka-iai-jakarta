import { describe, expect, it } from "vitest";
import {
  getEligibleRows,
  summarizeEligibility,
} from "@/server/actions/jadwal-otomatis/honorarium-utils";

describe("honorarium eligibility helpers", () => {
  const sampleRows = [
    { id: "1", sessionStatus: "completed", availabilityStatus: "accepted" },
    { id: "2", sessionStatus: "scheduled", availabilityStatus: "accepted" },
    {
      id: "3",
      sessionStatus: "completed",
      availabilityStatus: "pending_wa_confirmation",
    },
    {
      id: "4",
      sessionStatus: "scheduled",
      availabilityStatus: "pending_wa_confirmation",
    },
    { id: "5", sessionStatus: "completed", availabilityStatus: "rejected" },
  ];

  it("hanya meloloskan sesi completed dan accepted", () => {
    expect(getEligibleRows(sampleRows).map((r) => r.id)).toEqual(["1"]);
  });

  it("menghitung ringkasan alasan sesi yang belum eligible", () => {
    expect(summarizeEligibility(sampleRows)).toEqual({
      totalSessionCount: 5,
      eligibleCount: 1,
      notCompletedCount: 2,
      notAcceptedCount: 3,
    });
  });

  it("mengembalikan nol untuk input kosong", () => {
    expect(summarizeEligibility([])).toEqual({
      totalSessionCount: 0,
      eligibleCount: 0,
      notCompletedCount: 0,
      notAcceptedCount: 0,
    });
  });
});
