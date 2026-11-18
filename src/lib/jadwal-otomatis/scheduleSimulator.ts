export const DAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export const DAY_NAMES_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

export function parseIsoDateLocal(isoDate: string): Date {
  const [yearText, monthText, dayText] = isoDate.split("-");
  const year = Number.parseInt(yearText ?? "", 10);
  const month = Number.parseInt(monthText ?? "", 10);
  const day = Number.parseInt(dayText ?? "", 10);
  return new Date(year, month - 1, day);
}

export function formatIsoDateLocal(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getDayNameId(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "";
  const d = parseIsoDateLocal(isoDate);
  if (Number.isNaN(d.getTime())) return "";
  return DAY_NAMES_ID[d.getDay()] ?? "";
}

export function getActiveDayNumbers(activeDaysStr: string): number[] {
  return activeDaysStr
    .split(",")
    .map((d) => DAY_MAP[d.trim()])
    .filter((n): n is number => n !== undefined);
}

export function isDateOnActiveDay(isoDate: string, activeDaysStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const activeDayNumbers = getActiveDayNumbers(activeDaysStr);
  const d = parseIsoDateLocal(isoDate);
  if (Number.isNaN(d.getTime())) return false;
  return activeDayNumbers.includes(d.getDay());
}

export function expandIsoDateRange(startIso: string, endIso: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startIso) || !/^\d{4}-\d{2}-\d{2}$/.test(endIso)) {
    return [];
  }
  const start = parseIsoDateLocal(startIso);
  const end = parseIsoDateLocal(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return [];
  }

  const dates: string[] = [];
  const cursor = new Date(start);
  let guard = 0;
  while (cursor <= end && guard < 180) {
    dates.push(formatIsoDateLocal(cursor));
    cursor.setDate(cursor.getDate() + 1);
    guard++;
  }
  return dates;
}

export function findNextActiveDate(
  currentDate: Date,
  activeDayNumbers: number[],
  excludedSet: Set<string>,
): Date {
  const d = new Date(currentDate);
  d.setHours(0, 0, 0, 0);

  let attempts = 0;
  while (attempts < 365) {
    if (activeDayNumbers.includes(d.getDay())) {
      const dateStr = formatIsoDateLocal(d);
      if (!excludedSet.has(dateStr)) {
        return d;
      }
    }
    d.setDate(d.getDate() + 1);
    attempts++;
  }
  throw new Error("Tidak dapat menemukan tanggal tersedia dalam 365 hari");
}

export type CurriculumSessionInput = {
  sessionNumber: number;
  materiName: string;
};

export type CurriculumExamPointInput = {
  afterSessionNumber: number;
  isMixedDay: boolean;
  examSlotCount: number;
  examSubjects: string[];
  hasExam: boolean;
};

export type QueueItem =
  | {
      type: "session_pair";
      session1Num: number;
      session2Num: number;
      session1Materi: string;
      session2Materi: string;
    }
  | { type: "exam_day"; examSubjects: string[]; examSlotCount: number }
  | { type: "mixed"; sessionNum: number; materiName: string; examSubjects: string[] }
  | { type: "single_session"; sessionNum: number; materiName: string };

export function buildSessionQueueFromData(
  sessionsInput: CurriculumSessionInput[],
  examPointsInput: CurriculumExamPointInput[],
): QueueItem[] {
  const sessions = [...sessionsInput].sort((a, b) => a.sessionNumber - b.sessionNumber);
  const examPoints = [...examPointsInput].sort(
    (a, b) => a.afterSessionNumber - b.afterSessionNumber,
  );

  const queue: QueueItem[] = [];
  let nextExamIdx = 0;

  for (let i = 0; i < sessions.length; i += 2) {
    const s1 = sessions[i];
    if (!s1) continue;
    const s2 = sessions[i + 1] ?? null;
    const lastSessionInPair = s2?.sessionNumber ?? s1.sessionNumber;

    if (!s2) {
      queue.push({
        type: "single_session",
        sessionNum: s1.sessionNumber,
        materiName: s1.materiName,
      });
    } else {
      queue.push({
        type: "session_pair",
        session1Num: s1.sessionNumber,
        session2Num: s2.sessionNumber,
        session1Materi: s1.materiName,
        session2Materi: s2.materiName,
      });
    }

    while (nextExamIdx < examPoints.length) {
      const ep = examPoints[nextExamIdx];
      if (!ep) break;
      if (ep.afterSessionNumber > lastSessionInPair) break;
      nextExamIdx++;

      if (!ep.hasExam) continue;

      if (ep.isMixedDay) {
        const popped = queue.pop();
        if (popped?.type === "session_pair") {
          queue.push({
            type: "mixed",
            sessionNum: popped.session1Num,
            materiName: popped.session1Materi,
            examSubjects: ep.examSubjects,
          });
        } else if (popped?.type === "single_session") {
          queue.push({
            type: "mixed",
            sessionNum: popped.sessionNum,
            materiName: popped.materiName,
            examSubjects: ep.examSubjects,
          });
        } else {
          if (popped) queue.push(popped);
          queue.push({
            type: "exam_day",
            examSubjects: ep.examSubjects,
            examSlotCount: ep.examSlotCount,
          });
        }
        continue;
      }

      queue.push({
        type: "exam_day",
        examSubjects: ep.examSubjects,
        examSlotCount: ep.examSlotCount,
      });
    }
  }

  return queue;
}

export type SimulatedSessionRow = {
  sessionNumber: number | null;
  isExamDay: boolean;
  examSubjects: string[] | null;
  scheduledDate: string;
  timeSlotStart: string;
  timeSlotEnd: string;
  materiName: string | null;
};

export type SimulatedMeetingDay = {
  meetingNumber: number;
  date: string;
  dayName: string;
  kind: "materi" | "exam" | "mixed";
  label: string;
  detail: string;
};

export type SimulatedSkippedDate = {
  date: string;
  dayName: string;
  reason: string;
};

export type ScheduleSimulationResult = {
  effectiveStartDate: string | null;
  estimatedEndDate: string | null;
  totalMeetings: number;
  materiMeetings: number;
  examMeetings: number;
  totalSessions: number;
  sessionRows: SimulatedSessionRow[];
  meetings: SimulatedMeetingDay[];
  skippedActiveDates: SimulatedSkippedDate[];
};

export function simulateSchedule(params: {
  activeDays: string;
  slot1Start: string;
  slot1End: string;
  slot2Start: string;
  slot2End: string;
  startDate: string;
  excludedDates: Array<{ date: string; reason?: string | null }>;
  curriculumSessions: CurriculumSessionInput[];
  examPoints: CurriculumExamPointInput[];
}): ScheduleSimulationResult {
  const activeDayNumbers = getActiveDayNumbers(params.activeDays);
  if (activeDayNumbers.length === 0) {
    throw new Error("Tipe kelas tidak memiliki hari aktif yang valid");
  }

  const excludedMap = new Map<string, string>();
  for (const ex of params.excludedDates) {
    if (ex.date) {
      excludedMap.set(ex.date, ex.reason?.trim() || "Libur / Eksklusi");
    }
  }
  const excludedSet = new Set(excludedMap.keys());

  const queue = buildSessionQueueFromData(params.curriculumSessions, params.examPoints);
  const startDate = parseIsoDateLocal(params.startDate);
  startDate.setHours(0, 0, 0, 0);

  let currentDate = new Date(startDate);
  const sessionRows: SimulatedSessionRow[] = [];
  const meetings: SimulatedMeetingDay[] = [];
  let materiMeetings = 0;
  let examMeetings = 0;

  for (let idx = 0; idx < queue.length; idx++) {
    const item = queue[idx];
    if (!item) continue;

    currentDate = findNextActiveDate(currentDate, activeDayNumbers, excludedSet);
    const dateStr = formatIsoDateLocal(currentDate);
    const dayName = DAY_NAMES_ID[currentDate.getDay()] ?? "";

    if (item.type === "session_pair") {
      materiMeetings++;
      sessionRows.push({
        sessionNumber: item.session1Num,
        isExamDay: false,
        examSubjects: null,
        scheduledDate: dateStr,
        timeSlotStart: params.slot1Start,
        timeSlotEnd: params.slot1End,
        materiName: item.session1Materi,
      });
      sessionRows.push({
        sessionNumber: item.session2Num,
        isExamDay: false,
        examSubjects: null,
        scheduledDate: dateStr,
        timeSlotStart: params.slot2Start,
        timeSlotEnd: params.slot2End,
        materiName: item.session2Materi,
      });
      meetings.push({
        meetingNumber: meetings.length + 1,
        date: dateStr,
        dayName,
        kind: "materi",
        label: `Sesi ${item.session1Num}–${item.session2Num}`,
        detail:
          item.session1Materi === item.session2Materi
            ? item.session1Materi
            : `${item.session1Materi} / ${item.session2Materi}`,
      });
      currentDate.setDate(currentDate.getDate() + 1);
    } else if (item.type === "exam_day") {
      examMeetings++;
      if (item.examSlotCount >= 1) {
        sessionRows.push({
          sessionNumber: null,
          isExamDay: true,
          examSubjects: item.examSubjects,
          scheduledDate: dateStr,
          timeSlotStart: params.slot1Start,
          timeSlotEnd: params.slot1End,
          materiName: null,
        });
      }
      if (item.examSlotCount >= 2) {
        sessionRows.push({
          sessionNumber: null,
          isExamDay: true,
          examSubjects: item.examSubjects,
          scheduledDate: dateStr,
          timeSlotStart: params.slot2Start,
          timeSlotEnd: params.slot2End,
          materiName: null,
        });
      }
      meetings.push({
        meetingNumber: meetings.length + 1,
        date: dateStr,
        dayName,
        kind: "exam",
        label: "Ujian",
        detail: item.examSubjects.join(", "),
      });
      currentDate.setDate(currentDate.getDate() + 1);
    } else if (item.type === "mixed") {
      materiMeetings++;
      examMeetings++;
      sessionRows.push({
        sessionNumber: item.sessionNum,
        isExamDay: false,
        examSubjects: null,
        scheduledDate: dateStr,
        timeSlotStart: params.slot1Start,
        timeSlotEnd: params.slot1End,
        materiName: item.materiName,
      });
      sessionRows.push({
        sessionNumber: null,
        isExamDay: true,
        examSubjects: item.examSubjects,
        scheduledDate: dateStr,
        timeSlotStart: params.slot2Start,
        timeSlotEnd: params.slot2End,
        materiName: null,
      });
      meetings.push({
        meetingNumber: meetings.length + 1,
        date: dateStr,
        dayName,
        kind: "mixed",
        label: `Sesi ${item.sessionNum} + Ujian`,
        detail: `${item.materiName} · Ujian: ${item.examSubjects.join(", ")}`,
      });
      currentDate.setDate(currentDate.getDate() + 1);
    } else if (item.type === "single_session") {
      materiMeetings++;
      sessionRows.push({
        sessionNumber: item.sessionNum,
        isExamDay: false,
        examSubjects: null,
        scheduledDate: dateStr,
        timeSlotStart: params.slot1Start,
        timeSlotEnd: params.slot1End,
        materiName: item.materiName,
      });
      meetings.push({
        meetingNumber: meetings.length + 1,
        date: dateStr,
        dayName,
        kind: "materi",
        label: `Sesi ${item.sessionNum}`,
        detail: item.materiName,
      });
      currentDate.setDate(currentDate.getDate() + 1);
    }
  }

  const effectiveStartDate = meetings[0]?.date ?? null;
  const estimatedEndDate = meetings[meetings.length - 1]?.date ?? null;

  const skippedActiveDates: SimulatedSkippedDate[] = [];
  if (effectiveStartDate && estimatedEndDate) {
    const sortedExcluded = Array.from(excludedMap.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    for (const [dateStr, reason] of sortedExcluded) {
      if (dateStr < params.startDate || dateStr > estimatedEndDate) continue;
      const d = parseIsoDateLocal(dateStr);
      if (activeDayNumbers.includes(d.getDay())) {
        skippedActiveDates.push({
          date: dateStr,
          dayName: DAY_NAMES_ID[d.getDay()] ?? "",
          reason,
        });
      }
    }
  }

  return {
    effectiveStartDate,
    estimatedEndDate,
    totalMeetings: meetings.length,
    materiMeetings,
    examMeetings,
    totalSessions: sessionRows.length,
    sessionRows,
    meetings,
    skippedActiveDates,
  };
}
