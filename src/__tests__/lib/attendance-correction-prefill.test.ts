import { describe, expect, it } from "vitest";

import { buildCorrectionPrefill } from "@/lib/attendance-correction-prefill";

describe("F3.3-REV-01 — correction form prefill", () => {
  it("fills both sides for a normal day", () => {
    const prefill = buildCorrectionPrefill("2026-12-08", {
      checkInAt: "2026-12-08T02:00:00.000Z", // 09:00 WIB
      checkOutAt: "2026-12-08T11:00:00.000Z", // 18:00 WIB
    });
    expect(prefill).toEqual({
      inDate: "2026-12-08",
      inTime: "09:00",
      outDate: "2026-12-08",
      outTime: "18:00",
    });
  });

  it("clears the empty side instead of carrying a previous date's time", () => {
    const prefill = buildCorrectionPrefill("2026-12-09", {
      checkInAt: "2026-12-09T01:00:00.000Z", // 08:00 WIB
      checkOutAt: null,
    });
    expect(prefill.inDate).toBe("2026-12-09");
    expect(prefill.inTime).toBe("08:00");
    expect(prefill.outDate).toBe("2026-12-09");
    expect(prefill.outTime).toBe("");
  });

  it("keeps an overnight shift's checkout on the next WIB date", () => {
    const prefill = buildCorrectionPrefill("2026-12-08", {
      checkInAt: "2026-12-08T15:00:00.000Z", // 22:00 WIB 2026-12-08
      checkOutAt: "2026-12-08T23:00:00.000Z", // 06:00 WIB 2026-12-09
    });
    expect(prefill.inDate).toBe("2026-12-08");
    expect(prefill.inTime).toBe("22:00");
    expect(prefill.outDate).toBe("2026-12-09");
    expect(prefill.outTime).toBe("06:00");
  });

  it("resets everything for a date without effective data", () => {
    const prefill = buildCorrectionPrefill("2026-12-10", null);
    expect(prefill).toEqual({
      inDate: "2026-12-10",
      inTime: "",
      outDate: "2026-12-10",
      outTime: "",
    });
  });
});
