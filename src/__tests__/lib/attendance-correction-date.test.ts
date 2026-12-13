import { describe, expect, it } from "vitest";

import { resolveCorrectionDateBounds } from "@/lib/attendance-correction-date";

describe("F3.3-REV-05 — correction date bounds", () => {
  it("keeps an older CTA date as the initial value while max is today", () => {
    const bounds = resolveCorrectionDateBounds("2026-12-05", "2026-12-09");
    expect(bounds).toEqual({
      initialDate: "2026-12-05",
      maxDate: "2026-12-09",
    });
    // Tanggal sah yang lebih baru (mis. 9 Des) tetap dapat dipilih.
    expect(bounds.initialDate < bounds.maxDate).toBe(true);
  });

  it("uses today as both initial and max when no CTA date is given", () => {
    expect(resolveCorrectionDateBounds(undefined, "2026-12-09")).toEqual({
      initialDate: "2026-12-09",
      maxDate: "2026-12-09",
    });
  });

  it("clamps a future CTA date to today instead of allowing a future work date", () => {
    expect(resolveCorrectionDateBounds("2026-12-20", "2026-12-09")).toEqual({
      initialDate: "2026-12-09",
      maxDate: "2026-12-09",
    });
  });

  it("falls back to today for an invalid CTA date", () => {
    expect(resolveCorrectionDateBounds("not-a-date", "2026-12-09")).toEqual({
      initialDate: "2026-12-09",
      maxDate: "2026-12-09",
    });
  });
});
