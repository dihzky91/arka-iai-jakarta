"use server";

import {
  cancelPengajuanCuti,
  createPengajuanCuti,
  processCutiApproval,
} from "@/server/actions/cuti";
import { pengajuanCutiUpdateSchema } from "@/lib/validators/dingtalk.schema";

/**
 * Legacy wrapper — gunakan `createPengajuanCuti` dari `@/server/actions/cuti`.
 */
export async function ajukanCuti(input: unknown) {
  return createPengajuanCuti(input);
}

/**
 * Legacy wrapper — gunakan `processCutiApproval` / `cancelPengajuanCuti` dari `@/server/actions/cuti`.
 */
export async function approveCuti(input: unknown) {
  const parsed = pengajuanCutiUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data tidak valid.",
    };
  }
  if (parsed.data.status === "dibatalkan") {
    return cancelPengajuanCuti({
      id: parsed.data.id,
      reason: parsed.data.rejectedReason,
    });
  }
  return processCutiApproval({
    id: parsed.data.id,
    action: parsed.data.status,
    catatan: parsed.data.rejectedReason,
  });
}
