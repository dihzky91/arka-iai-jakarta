"use server";

import { z } from "zod";
import {
  assessmentCreateSchema,
  assessmentReasonSchema,
  assessmentScoresSchema,
  assessmentStepSchema,
  periodCloseSchema,
  periodCreateSchema,
  templateActivateSchema,
  templateSaveSchema,
} from "@/lib/validators/performance.schema";
import { db } from "@/server/db";
import { requirePerformanceAccess, type PerformanceActor } from "@/server/lib/performance/access";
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

export async function getPerformanceRole() {
  return requirePerformanceActor(async (actor) => actor.peran);
}

export async function listPerformanceSubjects() {
  return requirePerformanceActor(() => service.listSubjects(db));
}

export async function listPerformancePeriods() {
  return requirePerformanceActor(() => service.listPeriods(db));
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

export async function listPerformanceAssessments(periodId?: unknown) {
  return requirePerformanceActor(() => service.listAssessments(db, z.number().int().positive().optional().parse(periodId)));
}

export async function getPerformanceAssessment(assessmentId: unknown) {
  return requirePerformanceActor(() => service.getAssessment(db, z.string().min(1).max(100).parse(assessmentId)));
}

export async function createPerformanceAssessment(input: unknown) {
  return requirePerformanceActor((actor) => service.createAssessment(db, actor, assessmentCreateSchema.parse(input)));
}

export async function savePerformanceScores(input: unknown) {
  return requirePerformanceActor((actor) => service.saveScores(db, actor, assessmentScoresSchema.parse(input)));
}

export async function submitPerformanceAssessment(input: unknown) {
  return requirePerformanceActor((actor) => service.submitAssessment(db, actor, assessmentStepSchema.parse(input)));
}

export async function returnPerformanceAssessment(input: unknown) {
  return requirePerformanceActor((actor) => service.returnAssessment(db, actor, assessmentReasonSchema.parse(input)));
}

export async function approvePerformanceAssessment(input: unknown) {
  return requirePerformanceActor((actor) => service.approveAssessment(db, actor, assessmentStepSchema.parse(input)));
}

export async function acknowledgePerformanceAssessment(input: unknown) {
  return requirePerformanceActor((actor) => service.acknowledgeAssessment(db, actor, assessmentStepSchema.parse(input)));
}

export async function reopenPerformanceAssessment(input: unknown) {
  return requirePerformanceActor((actor) => service.reopenAssessment(db, actor, assessmentReasonSchema.parse(input)));
}

export async function applyLatestPerformanceTemplate(input: unknown) {
  return requirePerformanceActor((actor) => service.applyLatestTemplate(db, actor, assessmentStepSchema.parse(input)));
}
