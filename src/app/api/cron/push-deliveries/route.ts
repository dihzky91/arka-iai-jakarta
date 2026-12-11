import { NextResponse } from "next/server";
import { processPushDeliveries } from "@/server/lib/push-delivery";
import { evaluateAttendanceReminderPushGuard } from "@/server/lib/attendance-reminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const expectedToken = process.env.CRON_SECRET;

  if (!expectedToken || authHeader !== `Bearer ${expectedToken}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const metrics = await processPushDeliveries({
      preSendGuard: async (context) => {
        if (context.type !== "absensi_reminder") return { allow: true };
        return evaluateAttendanceReminderPushGuard({ eventId: context.eventId });
      },
    });
    console.info("[cron/push-deliveries] batch completed", metrics);
    return NextResponse.json({ ok: true, metrics }, { status: 200 });
  } catch (error) {
    console.error(
      "[cron/push-deliveries] batch failed:",
      error instanceof Error ? error.message : "unknown_error",
    );
    return NextResponse.json(
      { ok: false, error: "Push delivery batch failed" },
      { status: 500 },
    );
  }
}
