import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runMock } = vi.hoisted(() => ({ runMock: vi.fn() }));

vi.mock("@/server/lib/attendance-reminders", () => ({
  processAttendanceReminderJobs: runMock,
}));

import { GET } from "@/app/api/cron/attendance-reminders/route";

function request(url: string, token?: string): Request {
  return new Request(url, {
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
  });
}

describe("F4.2 — cron attendance-reminders route auth and dry-run", () => {
  const originalSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-secret";
    runMock.mockResolvedValue({ dryRun: false, claimed: 0 });
  });

  afterEach(() => {
    process.env.CRON_SECRET = originalSecret;
  });

  it("returns 401 without a bearer token", async () => {
    const res = await GET(request("http://localhost/api/cron/attendance-reminders"));
    expect(res.status).toBe(401);
    expect(runMock).not.toHaveBeenCalled();
  });

  it("returns 401 when CRON_SECRET is not configured", async () => {
    process.env.CRON_SECRET = "";
    const res = await GET(
      request("http://localhost/api/cron/attendance-reminders", "test-secret"),
    );
    expect(res.status).toBe(401);
  });

  it("runs the worker with a valid token", async () => {
    const res = await GET(
      request("http://localhost/api/cron/attendance-reminders", "test-secret"),
    );
    expect(res.status).toBe(200);
    expect(runMock).toHaveBeenCalledWith({ dryRun: false });
  });

  it("M-06: forwards dryRun=1 without emitting", async () => {
    runMock.mockResolvedValue({ dryRun: true, claimed: 2 });
    const res = await GET(
      request(
        "http://localhost/api/cron/attendance-reminders?dryRun=1",
        "test-secret",
      ),
    );
    expect(res.status).toBe(200);
    expect(runMock).toHaveBeenCalledWith({ dryRun: true });
    await expect(res.json()).resolves.toMatchObject({ dryRun: true });
  });

  it("returns 500 when the run fails totally", async () => {
    runMock.mockRejectedValue(new Error("db down"));
    const res = await GET(
      request("http://localhost/api/cron/attendance-reminders", "test-secret"),
    );
    expect(res.status).toBe(500);
  });
});
