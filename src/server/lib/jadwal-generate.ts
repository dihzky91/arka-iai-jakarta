import "server-only";

import { eq, asc } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/server/db";
import {
  curriculumTemplate,
  curriculumExamPoints,
  classTypes,
  classSessions,
  classExcludedDates,
} from "@/server/db/schema";
import { simulateSchedule } from "@/lib/jadwal-otomatis/scheduleSimulator";

export interface GenerateInput {
  kelasId: string;
  programId: string;
  classTypeId: string;
  startDate: string;
}

type DbExecutor = Pick<typeof db, "select" | "insert">;

export async function generateSchedule(input: GenerateInput, executor: DbExecutor = db) {
  const ctRows = await executor
    .select()
    .from(classTypes)
    .where(eq(classTypes.id, input.classTypeId));
  const ct = ctRows[0];
  if (!ct) throw new Error("Tipe kelas tidak ditemukan");

  const [excludedRows, sessions, examPoints] = await Promise.all([
    executor
      .select({ date: classExcludedDates.date, reason: classExcludedDates.reason })
      .from(classExcludedDates)
      .where(eq(classExcludedDates.kelasId, input.kelasId)),
    executor
      .select({
        sessionNumber: curriculumTemplate.sessionNumber,
        materiName: curriculumTemplate.materiName,
      })
      .from(curriculumTemplate)
      .where(eq(curriculumTemplate.programId, input.programId))
      .orderBy(asc(curriculumTemplate.sessionNumber)),
    executor
      .select({
        afterSessionNumber: curriculumExamPoints.afterSessionNumber,
        isMixedDay: curriculumExamPoints.isMixedDay,
        examSlotCount: curriculumExamPoints.examSlotCount,
        examSubjects: curriculumExamPoints.examSubjects,
        hasExam: curriculumExamPoints.hasExam,
      })
      .from(curriculumExamPoints)
      .where(eq(curriculumExamPoints.programId, input.programId))
      .orderBy(asc(curriculumExamPoints.afterSessionNumber)),
  ]);

  const simulation = simulateSchedule({
    activeDays: ct.activeDays,
    slot1Start: ct.slot1Start,
    slot1End: ct.slot1End,
    slot2Start: ct.slot2Start,
    slot2End: ct.slot2End,
    startDate: input.startDate,
    excludedDates: excludedRows,
    curriculumSessions: sessions,
    examPoints,
  });

  const results: (typeof classSessions.$inferInsert)[] = simulation.sessionRows.map((row) => ({
    id: nanoid(),
    kelasId: input.kelasId,
    sessionNumber: row.sessionNumber,
    isExamDay: row.isExamDay,
    examSubjects: row.examSubjects,
    scheduledDate: row.scheduledDate,
    timeSlotStart: row.timeSlotStart,
    timeSlotEnd: row.timeSlotEnd,
    materiName: row.materiName,
    status: "scheduled",
  }));

  if (results.length > 0) {
    await executor.insert(classSessions).values(results);
  }

  return results;
}
