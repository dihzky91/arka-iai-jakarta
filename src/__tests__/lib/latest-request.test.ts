import { describe, expect, it } from "vitest";

import { createLatestRequestTracker } from "@/lib/latest-request";

describe("F3.3-REV-01 — latest-request guard", () => {
  it("only accepts the response of the most recent request", () => {
    const tracker = createLatestRequestTracker();
    const first = tracker.begin();
    const second = tracker.begin();

    // Rapid switch: the earlier request resolves late and must be ignored.
    expect(tracker.isLatest(first)).toBe(false);
    expect(tracker.isLatest(second)).toBe(true);

    const third = tracker.begin();
    expect(tracker.isLatest(second)).toBe(false);
    expect(tracker.isLatest(third)).toBe(true);
  });

  it("applies results in arrival order only for the active token", () => {
    const tracker = createLatestRequestTracker();
    const a = tracker.begin();
    const b = tracker.begin();
    const applied: string[] = [];

    for (const [token, value] of [
      [b, "second"],
      [a, "first"],
    ] as const) {
      if (tracker.isLatest(token)) applied.push(value);
    }

    expect(applied).toEqual(["second"]);
  });
});
