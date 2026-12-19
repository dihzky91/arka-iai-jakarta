import "server-only";

import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import { db } from "@/server/db";
import { attendanceGroupMemberships } from "@/server/db/schema";
import { getRolloutMode } from "@/server/lib/attendance-notification-rollout";
import { findOpenPenugasanSession } from "@/server/lib/attendance-penugasan";
import { getTodayIsoInJakarta } from "@/lib/utils";
import type { TodayClockStatus } from "@/server/actions/absensi-clock";

/**
 * PO-02: pegawai aktif wajib melihat widget absensi bila punya sesi terbuka,
 * membership grup absensi yang berlaku hari ini, atau (rollout `off`) berperan staff.
 * Pemanggil sudah memastikan `absensi:view`; `clockStatus` null berarti akun tidak aktif.
 * Hanya menentukan tampilan widget, tidak mengubah aturan absensi.
 */
export async function isAttendanceRequired({
  userId,
  role,
  clockStatus,
}: {
  userId: string;
  role: string | null;
  clockStatus: TodayClockStatus | null;
}): Promise<boolean> {
  if (!clockStatus) return false;

  const { record, managed } = clockStatus;
  if (record?.jamMasuk && !record.jamPulang) return true;
  if (managed?.penugasanSessions?.some((s) => s.jamMasuk && !s.jamPulang)) return true;

  const today = getTodayIsoInJakarta(new Date());
  const [membership] = await db
    .select({ userId: attendanceGroupMemberships.userId })
    .from(attendanceGroupMemberships)
    .where(
      and(
        eq(attendanceGroupMemberships.userId, userId),
        lte(attendanceGroupMemberships.effectiveFrom, today),
        // effectiveTo bersifat eksklusif.
        or(isNull(attendanceGroupMemberships.effectiveTo), gt(attendanceGroupMemberships.effectiveTo, today)),
      ),
    )
    .limit(1);
  if (membership) return true;

  // Sesi Penugasan dari work date sebelumnya bisa tidak ada di status hari ini.
  if (await findOpenPenugasanSession(db, userId)) return true;

  return role === "staff" && (await getRolloutMode("attendance_management")) === "off";
}
