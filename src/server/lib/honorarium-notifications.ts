import "server-only";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { listUserIdsWithAnyCapability } from "@/server/actions/auth";
import { batchStatusLabel, buildHonorariumTransitionText, type HonorariumBatchStatus } from "@/server/actions/jadwal-otomatis/honorarium-utils";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import type { Capability } from "@/lib/rbac/capabilities";
import { checkNotificationPreference } from "@/server/lib/notification-preferences";
import { createNotification } from "@/server/lib/notifications";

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

export async function notifyHonorariumStatusTransition(params: {
  batchId: string;
  documentNumber: string;
  from: HonorariumBatchStatus;
  to: HonorariumBatchStatus;
  actorId: string;
}) {
  const [actorRows, recipientIds] = await Promise.all([
    db
      .select({ name: users.namaLengkap })
      .from(users)
      .where(eq(users.id, params.actorId))
      .limit(1),
    listUserIdsWithAnyCapability(
      notificationCapabilitiesForStatus(params.to),
    ),
  ]);

  const targetUserIds = recipientIds.filter((id) => id !== params.actorId);

  if (targetUserIds.length === 0) return;

  const actorName = actorRows[0]?.name ?? "System";
  const template = buildHonorariumTransitionText(params.from, params.to);
  const message = `Batch **${params.documentNumber}** ${template.actionText} oleh **${actorName}** · **${batchStatusLabel(params.from)} → ${batchStatusLabel(params.to)}**`;

  await Promise.all(
    targetUserIds.map(async (userId) => {
      const pref = await checkNotificationPreference(
        userId,
        "honorarium_status",
      );
      if (!pref.inApp) return;

      await createNotification({
        userId,
        type: "honorarium_status",
        title: template.title,
        message,
        entitasType: "honorarium_batch",
        entitasId: params.batchId,
      });
    }),
  );

  revalidatePath("/dashboard");
}
