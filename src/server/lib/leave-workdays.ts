import "server-only";
import { leaveRangeDates, summarizeLeaveWorkdays } from "@/lib/leave-workdays";
import { resolveAttendanceScheduleBatch, type ScheduleExecutor } from "@/server/lib/attendance-schedule";

/** Internal calculation only. Callers must verify ownership/permission, then hold day locks during writes. */
export async function resolveLeaveWorkdays(userId: string, start: string, end: string, executor?: ScheduleExecutor) {
  const dates = leaveRangeDates(start, end);
  const schedules = await resolveAttendanceScheduleBatch({
    userIds: [userId], dates, executor, purpose: "attendance",
  });
  return summarizeLeaveWorkdays(dates, Array.from(schedules.values()));
}
