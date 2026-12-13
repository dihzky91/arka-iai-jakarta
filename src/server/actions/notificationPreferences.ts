"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import {
  notifications,
  notificationPreferences,
  type NotificationPreferences,
} from "@/server/db/schema";
import { requireSession } from "./auth";

export type NotificationPreferencesRow = NotificationPreferences;
export type NotificationPreferenceType = typeof notifications.$inferInsert.type;

const DEFAULTS = {
  inAppDisposisiBaru: true,
  inAppDisposisiDeadline: true,
  inAppSuratKeluarApproval: true,
  inAppSuratKeluarRevisi: true,
  inAppSuratKeluarSelesai: true,
  inAppSuratMasukBaru: true,
  inAppProjectInvitation: true,
  inAppProjectMention: true,
  inAppProjectUpdate: true,
  inAppHonorariumStatus: true,
  inAppCutiApproval: true,
  inAppCutiStatus: true,
  inAppAbsensiCorrectionRequested: true,
  inAppAbsensiCorrectionStatus: true,
  inAppAbsensiReminder: true,
  inAppSystem: true,
  emailDisposisiBaru: true,
  emailDisposisiDeadline: true,
  emailSuratKeluarApproval: false,
  emailSuratKeluarRevisi: false,
  emailSuratKeluarSelesai: false,
  emailSuratMasukBaru: false,
  emailProjectInvitation: false,
  emailProjectMention: false,
  emailProjectUpdate: false,
  emailHonorariumStatus: false,
  emailCutiApproval: false,
  emailCutiStatus: false,
  emailSystem: false,
  deadlineReminderDays: 1,
};

export async function getMyNotificationPreferences(): Promise<NotificationPreferencesRow> {
  const session = await requireSession();
  const userId = session.user.id;

  const [existing] = await db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId))
    .limit(1);

  if (existing) return existing;

  // Auto-create default row on first access
  const [created] = await db
    .insert(notificationPreferences)
    .values({ userId, ...DEFAULTS })
    .returning();

  return created!;
}

const updateSchema = z.object({
  inAppDisposisiBaru: z.boolean(),
  inAppDisposisiDeadline: z.boolean(),
  inAppSuratKeluarApproval: z.boolean(),
  inAppSuratKeluarRevisi: z.boolean(),
  inAppSuratKeluarSelesai: z.boolean(),
  inAppSuratMasukBaru: z.boolean(),
  inAppProjectInvitation: z.boolean(),
  inAppProjectMention: z.boolean(),
  inAppProjectUpdate: z.boolean(),
  inAppHonorariumStatus: z.boolean(),
  inAppCutiApproval: z.boolean().optional().default(true),
  inAppCutiStatus: z.boolean().optional().default(true),
  inAppAbsensiCorrectionRequested: z.boolean().optional().default(true),
  inAppAbsensiCorrectionStatus: z.boolean().optional().default(true),
  inAppAbsensiReminder: z.boolean().optional().default(true),
  inAppSystem: z.boolean(),
  emailDisposisiBaru: z.boolean(),
  emailDisposisiDeadline: z.boolean(),
  emailSuratKeluarApproval: z.boolean(),
  emailSuratKeluarRevisi: z.boolean(),
  emailSuratKeluarSelesai: z.boolean(),
  emailSuratMasukBaru: z.boolean(),
  emailProjectInvitation: z.boolean(),
  emailProjectMention: z.boolean(),
  emailProjectUpdate: z.boolean(),
  emailHonorariumStatus: z.boolean(),
  emailCutiApproval: z.boolean().optional().default(false),
  emailCutiStatus: z.boolean().optional().default(false),
  emailSystem: z.boolean(),
  deadlineReminderDays: z.number().int().min(0).max(30),
});

export async function updateMyNotificationPreferences(input: unknown) {
  const session = await requireSession();
  const userId = session.user.id;

  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data tidak valid.",
    };
  }

  const now = new Date();
  await db
    .insert(notificationPreferences)
    .values({ userId, ...parsed.data, updatedAt: now })
    .onConflictDoUpdate({
      target: notificationPreferences.userId,
      set: { ...parsed.data, updatedAt: now },
    });

  revalidatePath("/pengaturan");
  revalidatePath("/profil");
  return { ok: true as const };
}
