"use server";

import { z } from "zod";
import {
  assessmentCreateSchema,
  assessmentReasonSchema,
  assessmentScoresSchema,
  assessmentStepSchema,
  assessmentStepsSchema,
  periodCloseSchema,
  periodCreateSchema,
  templateActivateSchema,
  templateSaveSchema,
} from "@/lib/validators/performance.schema";
import { db } from "@/server/db";
import { requirePerformanceAccess, type PerformanceActor } from "@/server/lib/performance/access";
import { notifyPerformance } from "@/server/lib/performance/notify";
import * as service from "@/server/lib/performance/service";

// Setiap action memanggil guard sebelum membaca input atau data apa pun.

export type PerformanceResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function requirePerformanceActor<T>(run: (actor: PerformanceActor) => Promise<T>): Promise<PerformanceResult<T>> {
  const actor = await requirePerformanceAccess();
  try {
    return { ok: true, data: await run(actor) };
  } catch (error) {
    if (error instanceof service.PerformanceError) return { ok: false, error: error.message };
    if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Input tidak valid." };
    throw error;
  }
}

export async function listPerformanceSubjects() {
  return requirePerformanceActor(() => service.listSubjects(db));
}

export async function createPerformancePeriod(input: unknown) {
  return requirePerformanceActor((actor) => service.createPeriod(db, actor, periodCreateSchema.parse(input)));
}

export async function closePerformancePeriod(input: unknown) {
  return requirePerformanceActor((actor) => service.closePeriod(db, actor, periodCloseSchema.parse(input).periodId));
}

export async function listPerformanceTemplates() {
  return requirePerformanceActor(() => service.listTemplates(db));
}

export async function getPerformanceTemplate(templateId: unknown) {
  return requirePerformanceActor(() => service.getTemplate(db, z.number().int().positive().parse(templateId)));
}

export async function savePerformanceTemplateDraft(input: unknown) {
  return requirePerformanceActor((actor) => service.saveTemplateDraft(db, actor, templateSaveSchema.parse(input)));
}

export async function activatePerformanceTemplate(input: unknown) {
  return requirePerformanceActor((actor) => service.activateTemplate(db, actor, templateActivateSchema.parse(input).templateId));
}

export async function createPerformanceAssessment(input: unknown) {
  return requirePerformanceActor((actor) => service.createAssessment(db, actor, assessmentCreateSchema.parse(input)));
}

export async function savePerformanceScores(input: unknown) {
  return requirePerformanceActor((actor) => service.saveScores(db, actor, assessmentScoresSchema.parse(input)));
}

export async function submitPerformanceAssessments(input: unknown) {
  return requirePerformanceActor(async (actor) => {
    const result = await service.submitAssessments(db, actor, assessmentStepsSchema.parse(input).steps);
    if (result.firstInQueue) await notifyPerformance("reviewer", result.periodId, result.key);
    return { count: result.count };
  });
}

export async function returnPerformanceAssessment(input: unknown) {
  return requirePerformanceActor(async (actor) => {
    const result = await service.returnAssessment(db, actor, assessmentReasonSchema.parse(input));
    await notifyPerformance("penilai", result.periodId, `${result.id}:${result.revision}`);
    return { count: 1 };
  });
}

export async function approvePerformanceAssessment(input: unknown) {
  return requirePerformanceActor(async (actor) => {
    const result = await service.approveAssessment(db, actor, assessmentStepSchema.parse(input));
    if (result.firstInQueue) await notifyPerformance("mengetahui", result.periodId, result.key);
    return { count: result.count };
  });
}

export async function approvePerformanceAssessments(input: unknown) {
  return requirePerformanceActor(async (actor) => {
    const result = await service.approveAssessments(db, actor, assessmentStepsSchema.parse(input).steps);
    if (result.firstInQueue) await notifyPerformance("mengetahui", result.periodId, result.key);
    return { count: result.count };
  });
}

export async function acknowledgePerformanceAssessments(input: unknown) {
  return requirePerformanceActor(async (actor) => {
    const { count } = await service.acknowledgeAssessments(db, actor, assessmentStepsSchema.parse(input).steps);
    return { count };
  });
}

export async function reopenPerformanceAssessment(input: unknown) {
  return requirePerformanceActor((actor) => service.reopenAssessment(db, actor, assessmentReasonSchema.parse(input)));
}

export async function applyLatestPerformanceTemplate(input: unknown) {
  return requirePerformanceActor((actor) => service.applyLatestTemplate(db, actor, assessmentStepSchema.parse(input)));
}
