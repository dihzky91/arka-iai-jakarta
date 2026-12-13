import "server-only";

import { eq, inArray } from "drizzle-orm";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  notificationPreferences,
  notificationPushSettings,
  notificationPushTypePreferences,
  type NotificationPreferences,
} from "@/server/db/schema";
import type { NotificationType } from "@/lib/notifications";

export type NotificationPreferenceExecutor = DB | DBTransaction;

export interface EffectiveNotificationPreference {
  inApp: boolean;
  email: boolean;
  pushMaster: boolean;
  pushTypeEnabled: boolean;
  push: boolean;
}

function resolveInAppAndEmail(
  pref: NotificationPreferences | undefined,
  type: NotificationType,
): { inApp: boolean; email: boolean } {
  if (!pref) {
    const emailDefault =
      type === "disposisi_baru" || type === "disposisi_deadline";
    return { inApp: true, email: emailDefault };
  }

  const map: Record<NotificationType, { inApp: boolean; email: boolean }> = {
    disposisi_baru: {
      inApp: pref.inAppDisposisiBaru,
      email: pref.emailDisposisiBaru,
    },
    disposisi_deadline: {
      inApp: pref.inAppDisposisiDeadline,
      email: pref.emailDisposisiDeadline,
    },
    surat_keluar_approval: {
      inApp: pref.inAppSuratKeluarApproval,
      email: pref.emailSuratKeluarApproval,
    },
    surat_keluar_revisi: {
      inApp: pref.inAppSuratKeluarRevisi,
      email: pref.emailSuratKeluarRevisi,
    },
    surat_keluar_selesai: {
      inApp: pref.inAppSuratKeluarSelesai,
      email: pref.emailSuratKeluarSelesai,
    },
    surat_masuk_baru: {
      inApp: pref.inAppSuratMasukBaru,
      email: pref.emailSuratMasukBaru,
    },
    project_invitation: {
      inApp: pref.inAppProjectInvitation,
      email: pref.emailProjectInvitation,
    },
    mention: {
      inApp: pref.inAppProjectMention,
      email: pref.emailProjectMention,
    },
    project_update: {
      inApp: pref.inAppProjectUpdate,
      email: pref.emailProjectUpdate,
    },
    honorarium_status: {
      inApp: pref.inAppHonorariumStatus,
      email: pref.emailHonorariumStatus,
    },
    cuti_approval: {
      inApp: pref.inAppCutiApproval,
      email: pref.emailCutiApproval,
    },
    cuti_status: {
      inApp: pref.inAppCutiStatus,
      email: pref.emailCutiStatus,
    },
    absensi_correction_requested: {
      inApp: pref.inAppAbsensiCorrectionRequested,
      email: false,
    },
    absensi_correction_status: {
      inApp: pref.inAppAbsensiCorrectionStatus,
      email: false,
    },
    absensi_reminder: {
      inApp: pref.inAppAbsensiReminder,
      email: false,
    },
    system: {
      inApp: pref.inAppSystem,
      email: pref.emailSystem,
    },
  };

  return map[type];
}

/**
 * Helper untuk mengecek preferensi tiga kanal independen (in-app, email, push)
 * untuk satu user dan satu tipe notifikasi.
 */
export async function checkNotificationPreference(
  userId: string,
  type: NotificationType,
  executor: NotificationPreferenceExecutor = db,
): Promise<EffectiveNotificationPreference> {
  const [prefRows, pushSettingRows, pushTypeRows] = await Promise.all([
    executor
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, userId))
      .limit(1),
    executor
      .select({ enabled: notificationPushSettings.enabled })
      .from(notificationPushSettings)
      .where(eq(notificationPushSettings.userId, userId))
      .limit(1),
    executor
      .select({
        type: notificationPushTypePreferences.type,
        enabled: notificationPushTypePreferences.enabled,
      })
      .from(notificationPushTypePreferences)
      .where(eq(notificationPushTypePreferences.userId, userId)),
  ]);

  const { inApp, email } = resolveInAppAndEmail(prefRows[0], type);
  const pushMaster = pushSettingRows[0]?.enabled === true;
  const override = pushTypeRows.find((row) => row.type === type);
  // Sparse override: setelah master opt-in aktif, tipe default enabled kecuali dimatikan eksplisit.
  const pushTypeEnabled = override ? override.enabled : true;

  return {
    inApp,
    email,
    pushMaster,
    pushTypeEnabled,
    push: pushMaster && pushTypeEnabled,
  };
}

/**
 * Evaluasi preferensi set-based untuk batch user (digunakan oleh emitNotificationBulk).
 */
export async function getEffectiveNotificationPreferencesBatch(
  userIds: readonly string[],
  executor: NotificationPreferenceExecutor = db,
): Promise<
  (userId: string, type: NotificationType) => EffectiveNotificationPreference
> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return (_userId, type) => {
      const base = resolveInAppAndEmail(undefined, type);
      return {
        ...base,
        pushMaster: false,
        pushTypeEnabled: true,
        push: false,
      };
    };
  }

  const [prefRows, pushSettingRows, pushTypeRows] = await Promise.all([
    executor
      .select()
      .from(notificationPreferences)
      .where(inArray(notificationPreferences.userId, uniqueIds)),
    executor
      .select({
        userId: notificationPushSettings.userId,
        enabled: notificationPushSettings.enabled,
      })
      .from(notificationPushSettings)
      .where(inArray(notificationPushSettings.userId, uniqueIds)),
    executor
      .select({
        userId: notificationPushTypePreferences.userId,
        type: notificationPushTypePreferences.type,
        enabled: notificationPushTypePreferences.enabled,
      })
      .from(notificationPushTypePreferences)
      .where(inArray(notificationPushTypePreferences.userId, uniqueIds)),
  ]);

  const prefMap = new Map(prefRows.map((row) => [row.userId, row]));
  const pushMasterMap = new Map(
    pushSettingRows.map((row) => [row.userId, row.enabled === true]),
  );
  const pushTypeMap = new Map<string, boolean>();
  for (const row of pushTypeRows) {
    pushTypeMap.set(`${row.userId}:${row.type}`, row.enabled);
  }

  return (userId: string, type: NotificationType) => {
    const { inApp, email } = resolveInAppAndEmail(prefMap.get(userId), type);
    const pushMaster = pushMasterMap.get(userId) === true;
    const override = pushTypeMap.get(`${userId}:${type}`);
    const pushTypeEnabled = override !== undefined ? override : true;

    return {
      inApp,
      email,
      pushMaster,
      pushTypeEnabled,
      push: pushMaster && pushTypeEnabled,
    };
  };
}
