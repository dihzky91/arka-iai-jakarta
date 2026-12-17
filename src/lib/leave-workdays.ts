import { enumerateDates } from "./cuti-utils";

export type LeaveWorkdayFact = {
  workDate: string;
  state: string;
  obligation: "required" | "none" | "unknown";
  leave: "none" | "full" | "partial";
  sessionState?: "none" | "open" | "completed";
  membershipConflict?: boolean;
};

export type LeaveWorkdayResult = {
  totalCalendarDays: number;
  workingDateList: string[];
  offDateList: string[];
  holidayDateList: string[];
  unresolvedDates: string[];
  conflictDates: string[];
};

/** Strict inclusive range: never silently truncate beyond the existing 366-day guard. */
export function leaveRangeDates(start: string, end: string): string[] {
  const dates = enumerateDates(start, end);
  if (!dates.length || dates[dates.length - 1] !== end) {
    throw new Error("Rentang tanggal tidak valid atau melebihi 366 hari.");
  }
  return dates;
}

/** No weekday assumptions. Unknown/overlapping days must be reviewed, never silently dropped. */
export function summarizeLeaveWorkdays(dates: readonly string[], facts: readonly LeaveWorkdayFact[]): LeaveWorkdayResult {
  const byDate = new Map(facts.map((fact) => [fact.workDate, fact]));
  const result: LeaveWorkdayResult = {
    totalCalendarDays: dates.length, workingDateList: [], offDateList: [],
    holidayDateList: [], unresolvedDates: [], conflictDates: [],
  };
  for (const date of dates) {
    const fact = byDate.get(date);
    if (!fact || fact.membershipConflict || fact.obligation === "unknown" ||
        !["scheduled", "off", "holiday"].includes(fact.state)) {
      result.unresolvedDates.push(date);
    } else if (fact.leave !== "none" || (fact.sessionState && fact.sessionState !== "none")) {
      result.conflictDates.push(date);
    } else if (fact.state === "scheduled" && fact.obligation === "required") {
      result.workingDateList.push(date);
    } else if (fact.state === "off") {
      result.offDateList.push(date);
    } else if (fact.state === "holiday") {
      result.holidayDateList.push(date);
    } else {
      result.unresolvedDates.push(date);
    }
  }
  return result;
}


/** New requests use their immutable effective dates; historical requests retain their range. */
export function isCoveredByLeaveSnapshot(workDate:string, range:{start:string;end:string;dates?:readonly string[]|null}) {
  return range.dates != null ? range.dates.includes(workDate) : range.start <= workDate && range.end >= workDate;
}
