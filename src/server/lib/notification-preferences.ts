import "server-only";

import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { notificationPreferences } from "@/server/db/schema";
import type { NotificationPreferenceType } from "@/server/actions/notificationPreferences";

/**
 * Helper untuk modul lain: cek apakah user mau menerima tipe notifikasi tertentu.
 * Returns { inApp, email } booleans.
 */
export async function checkNotificationPreference(
  userId: string,
  type: NotificationPreferenceType,
): Promise<{ inApp: boolean; email: boolean }> {
  const [pref] = await db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId))
    .limit(1);

  if (!pref) {
    const emailDefault =
      type === "disposisi_baru" || type === "disposisi_deadline";
    return { inApp: true, email: emailDefault };
  }

  const map = {
    disposisi_baru: { inApp: pref.inAppDisposisiBaru, email: pref.emailDisposisiBaru },
    disposisi_deadline: { inApp: pref.inAppDisposisiDeadline, email: pref.emailDisposisiDeadline },
    surat_keluar_approval: { inApp: pref.inAppSuratKeluarApproval, email: pref.emailSuratKeluarApproval },
    surat_keluar_revisi: { inApp: pref.inAppSuratKeluarRevisi, email: pref.emailSuratKeluarRevisi },
    surat_keluar_selesai: { inApp: pref.inAppSuratKeluarSelesai, email: pref.emailSuratKeluarSelesai },
    surat_masuk_baru: { inApp: pref.inAppSuratMasukBaru, email: pref.emailSuratMasukBaru },
    project_invitation: { inApp: pref.inAppProjectInvitation, email: pref.emailProjectInvitation },
    mention: { inApp: pref.inAppProjectMention, email: pref.emailProjectMention },
    project_update: { inApp: pref.inAppProjectUpdate, email: pref.emailProjectUpdate },
    honorarium_status: { inApp: pref.inAppHonorariumStatus, email: pref.emailHonorariumStatus },
    cuti_approval: { inApp: pref.inAppCutiApproval, email: pref.emailCutiApproval },
    cuti_status: { inApp: pref.inAppCutiStatus, email: pref.emailCutiStatus },
    system: { inApp: pref.inAppSystem, email: pref.emailSystem },
  };

  return map[type];
}
