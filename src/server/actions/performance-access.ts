"use server";

import { z } from "zod";
import { accessAssignSchema, accessRevokeSchema } from "@/lib/validators/performance.schema";
import type { PerformanceResult } from "@/server/actions/performance";
import { db } from "@/server/db";
import { assignAccess, requireAccessManager, revokeAccess } from "@/server/lib/performance/access-admin";
import { PerformanceError } from "@/server/lib/performance/service";

async function requirePerformanceAccessManager<T>(run: (actorId: string) => Promise<T>): Promise<PerformanceResult<T>> {
  const { userId } = await requireAccessManager();
  try {
    return { ok: true, data: await run(userId) };
  } catch (error) {
    if (error instanceof PerformanceError) return { ok: false, error: error.message };
    if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Input tidak valid." };
    throw error;
  }
}

export async function assignPerformanceAccess(input: unknown) {
  return requirePerformanceAccessManager((actorId) => assignAccess(db, actorId, accessAssignSchema.parse(input)));
}

export async function revokePerformanceAccess(input: unknown) {
  return requirePerformanceAccessManager((actorId) => revokeAccess(db, actorId, accessRevokeSchema.parse(input)));
}
