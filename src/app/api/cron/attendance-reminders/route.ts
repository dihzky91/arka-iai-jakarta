import { NextResponse } from "next/server";
import { processAttendanceReminderJobs } from "@/server/lib/attendance-reminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isAuthorized(request: Request): boolean {
  const authHeader = request.headers.get("authorization");
  const expectedToken = process.env.CRON_SECRET;
  return Boolean(expectedToken) && authHeader === `Bearer ${expectedToken}`;
}

/**
 * Scheduler worker reminder absensi (F4.2). Autentikasi `Bearer <CRON_SECRET>`
 * tanpa sesi browser. `?dryRun=1` mengevaluasi job due tanpa emit/inbox/delivery
 * (F4.3) sehingga aman dipakai pada staging sebelum aktivasi scheduler.
 */
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
  const configuredMode = process.env.ATTENDANCE_REMINDER_MODE;
  const mode = configuredMode === "shadow" || configuredMode === "on-demand"
    ? configuredMode
    : undefined;

  try {
    const metrics = await processAttendanceReminderJobs({ dryRun, ...(mode ? { mode } : {}) });
    console.info("[cron/attendance-reminders] run completed", metrics);
    return NextResponse.json({ ok: true, dryRun: metrics.dryRun, metrics }, { status: 200 });
  } catch {
    console.error("[cron/attendance-reminders] run failed");
    return NextResponse.json(
      { ok: false, error: "Attendance reminder run failed" },
      { status: 500 },
    );
  }
}
