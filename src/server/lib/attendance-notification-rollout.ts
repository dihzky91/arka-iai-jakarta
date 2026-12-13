import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  attendanceNotificationRollouts,
  attendanceNotificationRolloutUsers,
} from "@/server/db/schema";

export const ROLLOUT_FEATURES = [
  "notification_push",
  "attendance_management",
  "attendance_correction",
  "attendance_reminders",
] as const;

export type RolloutFeature = (typeof ROLLOUT_FEATURES)[number];

export const ROLLOUT_MODES = ["off", "pilot", "on"] as const;
export type RolloutMode = (typeof ROLLOUT_MODES)[number];

export type RolloutExecutor = DB | DBTransaction;

function normalizeMode(raw: string | null | undefined): RolloutMode {
  if (raw === "pilot" || raw === "on") return raw;
  return "off";
}

/**
 * Membaca mode rollout untuk satu fitur dari tabel server-only.
 * Jika row belum ada ketika schema tersedia, default aman adalah "off".
 */
export async function getRolloutMode(
  feature: RolloutFeature,
  executor: RolloutExecutor = db,
): Promise<RolloutMode> {
  const [row] = await executor
    .select({ mode: attendanceNotificationRollouts.mode })
    .from(attendanceNotificationRollouts)
    .where(eq(attendanceNotificationRollouts.feature, feature))
    .limit(1);

  return normalizeMode(row?.mode);
}

/**
 * Mengevaluasi apakah fitur aktif untuk pengguna tertentu berdasarkan mode
 * `off`, `pilot` (allowlist), atau `on`.
 */
export async function isFeatureEnabledForUser(
  feature: RolloutFeature,
  userId: string,
  executor: RolloutExecutor = db,
): Promise<boolean> {
  const mode = await getRolloutMode(feature, executor);
  if (mode === "off") return false;
  if (mode === "on") return true;

  const [allowed] = await executor
    .select({ userId: attendanceNotificationRolloutUsers.userId })
    .from(attendanceNotificationRolloutUsers)
    .where(
      and(
        eq(attendanceNotificationRolloutUsers.feature, feature),
        eq(attendanceNotificationRolloutUsers.userId, userId),
      ),
    )
    .limit(1);

  return Boolean(allowed);
}

/**
 * Evaluasi set-based untuk batch penerima (mis. emit bulk).
 * Mengembalikan Set berisi userId yang eligible untuk fitur tersebut.
 */
export async function filterUsersEnabledForFeature(
  feature: RolloutFeature,
  userIds: readonly string[],
  executor: RolloutExecutor = db,
): Promise<Set<string>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return new Set();

  const mode = await getRolloutMode(feature, executor);
  if (mode === "off") return new Set();
  if (mode === "on") return new Set(uniqueIds);

  const rows = await executor
    .select({ userId: attendanceNotificationRolloutUsers.userId })
    .from(attendanceNotificationRolloutUsers)
    .where(
      and(
        eq(attendanceNotificationRolloutUsers.feature, feature),
        inArray(attendanceNotificationRolloutUsers.userId, uniqueIds),
      ),
    );

  return new Set(rows.map((r) => r.userId));
}
