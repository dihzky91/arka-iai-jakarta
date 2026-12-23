import { test } from "vitest";
import assert from "node:assert/strict";
import { simulateSchedule } from "./scheduleSimulator";

function exam(afterSessionNumber: number, isMixedDay = false) {
  return { afterSessionNumber, isMixedDay, hasExam: true,
    examSlotCount: isMixedDay ? 1 : 2, examSubjects: ["A", "B"].slice(0, isMixedDay ? 1 : 2) };
}

function simulate(count: number, examPoints: ReturnType<typeof exam>[]) {
  return simulateSchedule({
    activeDays: "Sat,Sun", startDate: "2026-10-10",
    slot1Start: "08:00", slot1End: "10:00", slot2Start: "10:15", slot2End: "12:30",
    excludedDates: ["2026-12-26", "2026-12-27", "2027-01-02", "2027-01-03",
      "2027-02-06", "2027-02-07"].map(date => ({ date })),
    curriculumSessions: Array.from({ length: count }, (_, i) => ({
      sessionNumber: i + 1,
      materiName: i >= 49 && i < 56 ? "Akuntansi Perpajakan" :
        i >= 45 && i < 49 ? "PPN B" : "Materi " + (i + 1),
    })),
    examPoints,
  });
}

test("AB 249 preserves every session and exam date across mixed and single days", () => {
  const result = simulate(60, [exam(12), exam(23, true), exam(31), exam(43), exam(56)]);
  const lessons = result.sessionRows.filter(row => !row.isExamDay);
  assert.deepEqual(lessons.map(r => r.sessionNumber), Array.from({ length: 60 }, (_, i) => i + 1));
  assert.equal(result.totalMeetings, 35);
  assert.equal(result.estimatedEndDate, "2027-02-27");
  assert.deepEqual(result.meetings.filter(m => m.kind !== "materi").map(m => m.date),
    ["2026-10-31", "2026-11-21", "2026-12-06", "2027-01-16", "2027-02-20"]);
  const dates = [
    "1010", "1011", "1017", "1018", "1024", "1025", "1101", "1107", "1108", "1114",
    "1115", "1121", "1122", "1128", "1129", "1205", "1212", "1213", "1219", "1220",
    "0109", "0110", "0117", "0123", "0124", "0130", "0131", "0213", "0214", "0221", "0227",
  ];
  assert.deepEqual(lessons.map(r => r.scheduledDate), dates.flatMap(d => {
    const date = (d.startsWith("0") ? "2027-" : "2026-") + d.slice(0, 2) + "-" + d.slice(2);
    return d === "1121" || d === "0214" ? [date] : [date, date];
  }));
});

test("ordinary pairs, disabled exams and odd final sessions", () => {
  const result = simulate(5, [{ ...exam(1), hasExam: false }, exam(2)]);
  assert.deepEqual(result.meetings.map(m => m.kind), ["materi", "exam", "materi", "materi"]);
});

test("reserve a mixed day even when its session number is even", () => {
  const result = simulate(4, [exam(2, true)]);
  assert.deepEqual(result.sessionRows.map(r => r.sessionNumber), [1, 2, null, 3, 4]);
  assert.deepEqual(result.meetings.map(m => m.kind), ["materi", "mixed", "materi"]);
});
