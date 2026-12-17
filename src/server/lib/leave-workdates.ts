import "server-only";
import { leaveRangeDates } from "@/lib/leave-workdays";
import { resolveLeaveWorkdays } from "@/server/lib/leave-workdays";
import { resolveAttendanceScheduleBatch, type ScheduleExecutor } from "@/server/lib/attendance-schedule";

/** Strict submission dates; existing attendance/leave is not overwritten. */
export async function getEffectiveLeaveWorkDates(userId: string,start: string,end: string,executor?: ScheduleExecutor) {
  const result=await resolveLeaveWorkdays(userId,start,end,executor);
  if(result.unresolvedDates.length) throw new Error("Jadwal kerja belum lengkap. Hubungi pengelola absensi.");
  if(result.conflictDates.length) throw new Error("Rentang bertumpang tindih dengan kehadiran atau izin yang sudah tercatat.");
  return result.workingDateList;
}

/** Deadline counts scheduled days even when the employee has already clocked in. */
export async function getReturnScheduleDates(userId:string,start:string,end:string,executor?:ScheduleExecutor) {
  const dates=leaveRangeDates(start,end);
  const schedules=await resolveAttendanceScheduleBatch({userIds:[userId],dates,executor,purpose:"attendance"});
  const workDates:string[]=[];
  for(const date of dates){
    const schedule=schedules.get(`${userId}:${date}`);
    if(!schedule || schedule.membershipConflict || schedule.state==="legacy" || schedule.state==="unresolved_roster") throw new Error("Jadwal kembali belum lengkap.");
    if(schedule.state==="scheduled") workDates.push(date);
    if(workDates.length===4)break;
  }
  return workDates;
}
