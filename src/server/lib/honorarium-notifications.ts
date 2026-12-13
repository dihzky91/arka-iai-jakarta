import "server-only";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { listUserIdsWithAnyCapability } from "@/server/actions/auth";
import { batchStatusLabel, buildHonorariumTransitionText, type HonorariumBatchStatus } from "@/server/actions/jadwal-otomatis/honorarium-utils";
import { db, type DBTransaction } from "@/server/db";
import { users } from "@/server/db/schema";
import type { Capability } from "@/lib/rbac/capabilities";
import {
  buildNotificationEventKey,
  emitNotificationBulk,
} from "@/server/lib/notifications";

function notificationCapabilitiesForStatus(
  to: HonorariumBatchStatus,
): Capability[] {
  if (to === "dikirim_ke_keuangan") {
    return ["honorarium:verify", "keuangan:process"];
  }
  if (to === "diproses_keuangan") {
    return ["honorarium:pay", "keuangan:pay"];
  }
  if (to === "dibayar" || to === "locked") {
    return [
      "honorarium:submit",
      "jadwal_pelatihan:manage",
      "honorarium:verify",
      "keuangan:process",
    ];
  }
  if (to === "dikembalikan" || to === "draft") {
    return ["honorarium:submit", "jadwal_pelatihan:manage"];
  }
  return ["honorarium:view", "keuangan:view"];
}

// ─── NOTIFICATION HELPERS ─────────────────────────────────────────────────────

export async function getHonorariumNotificationRecipientIds(
  to: HonorariumBatchStatus,
): Promise<string[]> {
  return listUserIdsWithAnyCapability(notificationCapabilitiesForStatus(to));
}

export async function notifyHonorariumStatusTransition(
  params: {
    batchId: string;
    documentNumber: string;
    from: HonorariumBatchStatus;
    to: HonorariumBatchStatus;
    actorId: string;
    transitionId?: string;
    recipientIds?: readonly string[];
  },
  executor?: DBTransaction,
) {
  const reader = executor ?? db;
  const actorRowsPromise = reader
    .select({ name: users.namaLengkap })
    .from(users)
    .where(eq(users.id, params.actorId))
    .limit(1);

  const [actorRows, recipientIds] = await Promise.all([
    actorRowsPromise,
    params.recipientIds !== undefined
      ? Promise.resolve([...params.recipientIds])
      : getHonorariumNotificationRecipientIds(params.to),
  ]);

  const targetUserIds = recipientIds.filter((id) => id !== params.actorId);

  if (targetUserIds.length === 0) return;

  const actorName = actorRows[0]?.name ?? "System";
  const template = buildHonorariumTransitionText(params.from, params.to);
  const message = `Batch **${params.documentNumber}** ${template.actionText} oleh **${actorName}** · **${batchStatusLabel(params.from)} → ${batchStatusLabel(params.to)}**`;
  const eventKey = buildNotificationEventKey(
    "honorarium-status",
    params.batchId,
    params.transitionId ?? `${params.from}-to-${params.to}`,
  );

  await emitNotificationBulk(
    targetUserIds.map((userId) => ({
      userId,
      type: "honorarium_status" as const,
      title: template.title,
      message,
      entitasType: "honorarium_batch",
      entitasId: params.batchId,
      eventKey,
    })),
    executor,
  );

  if (!executor) {
    revalidatePath("/dashboard");
  }
}
