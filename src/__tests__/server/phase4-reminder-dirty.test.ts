import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));

import { markAttendanceReminderScopeDirty } from "@/server/lib/attendance-reminders";

interface CapturedRow {
  id: string;
  workDate: string;
  userId: string | null;
  reason: string;
  createdAt: Date;
}

function makeTx(captured: CapturedRow[]) {
  return {
    insert: () => ({
      values: (rows: CapturedRow | CapturedRow[]) => {
        const items = Array.isArray(rows) ? rows : [rows];
        captured.push(...items);
        return Promise.resolve();
      },
    }),
  };
}

describe("F4.1 — markAttendanceReminderScopeDirty", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("clamps markers to yesterday..horizon and deduplicates dates (REV-02)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T02:00:00.000Z")); // 09:00 WIB
    const captured: CapturedRow[] = [];
    const tx = makeTx(captured);

    const count = await markAttendanceReminderScopeDirty(tx as never, {
      workDates: [
        "2026-12-08", // dua hari lalu -> dibuang
        "2026-12-09", // kemarin -> dipertahankan untuk tahap pulang shift malam
        "2026-12-10",
        "2026-12-10", // duplikat
        "2026-12-12",
        "2026-12-17", // batas horizon (inklusif)
        "2026-12-18", // di luar horizon -> dibuang
      ],
      reason: "group_version_published",
    });

    expect(count).toBe(4);
    expect(captured.map((r) => r.workDate).sort()).toEqual([
      "2026-12-09",
      "2026-12-10",
      "2026-12-12",
      "2026-12-17",
    ]);
    expect(captured.every((r) => r.userId === null)).toBe(true);
    expect(captured.every((r) => r.reason === "group_version_published")).toBe(true);
  });

  it("stores a user-scoped marker when provided", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T02:00:00.000Z"));
    const captured: CapturedRow[] = [];
    const tx = makeTx(captured);

    const count = await markAttendanceReminderScopeDirty(tx as never, {
      workDates: ["2026-12-11"],
      userId: "u-p4",
      reason: "roster_published",
    });

    expect(count).toBe(1);
    expect(captured).toHaveLength(1);
    expect(captured[0]!.userId).toBe("u-p4");
    expect(captured[0]!.workDate).toBe("2026-12-11");
  });

  it("writes nothing when every date is outside the horizon", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T02:00:00.000Z"));
    const captured: CapturedRow[] = [];
    const tx = makeTx(captured);

    const count = await markAttendanceReminderScopeDirty(tx as never, {
      workDates: ["2026-12-01", "2027-01-01"],
      reason: "membership_assigned",
    });

    expect(count).toBe(0);
    expect(captured).toHaveLength(0);
  });
});
