"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { userDashboardPreferences } from "@/server/db/schema";
import { getCurrentUserAccess, requireSession } from "@/server/actions/auth";
import {
  DASHBOARD_WIDGETS,
  canAccessWidget,
  type UserWidgetPreference,
} from "@/lib/dashboard-widgets";

const preferencesSchema = z
  .array(
    z
      .object({
        widgetKey: z.string().max(50),
        visible: z.boolean(),
        sortOrder: z.number().int().min(0).max(999),
      })
      .strict(),
  )
  .max(DASHBOARD_WIDGETS.length);

/**
 * Get dashboard widget preferences for the current user.
 * Returns null if user has no saved preferences (use defaults).
 */
export async function getUserDashboardPreferences(): Promise<UserWidgetPreference[] | null> {
  const session = await requireSession();

  const rows = await db
    .select({
      widgetKey: userDashboardPreferences.widgetKey,
      visible: userDashboardPreferences.visible,
      sortOrder: userDashboardPreferences.sortOrder,
    })
    .from(userDashboardPreferences)
    .where(eq(userDashboardPreferences.userId, session.user.id))
    .orderBy(userDashboardPreferences.sortOrder);

  if (rows.length === 0) return null;

  return rows;
}

/**
 * Save dashboard widget preferences for the current user.
 * Hanya baris widget yang dikirim yang diganti; preferensi widget lain
 * (mode dashboard lain atau capability yang sedang tidak dimiliki) dipertahankan.
 */
export async function saveUserDashboardPreferences(
  widgets: UserWidgetPreference[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireSession();
  const userId = session.user.id;
  const access = await getCurrentUserAccess();

  const parsed = preferencesSchema.safeParse(widgets);
  if (!access || !parsed.success) {
    return { ok: false, error: "Data tampilan dashboard tidak valid." };
  }

  const definitions = new Map(DASHBOARD_WIDGETS.map((w) => [w.key, w]));
  const unique = new Map<string, UserWidgetPreference>();
  for (const item of parsed.data) {
    const definition = definitions.get(item.widgetKey);
    if (!definition || !canAccessWidget(definition, access.capabilities, access.isSuperAdmin)) {
      return { ok: false, error: "Widget tidak tersedia untuk akun Anda. Muat ulang halaman." };
    }
    if (!unique.has(item.widgetKey)) {
      unique.set(item.widgetKey, { ...item, visible: definition.alwaysVisible ? true : item.visible });
    }
  }
  if (unique.size === 0) return { ok: true };

  await db.transaction(async (tx) => {
    await tx
      .delete(userDashboardPreferences)
      .where(
        and(
          eq(userDashboardPreferences.userId, userId),
          inArray(userDashboardPreferences.widgetKey, [...unique.keys()]),
        ),
      );
    await tx
      .insert(userDashboardPreferences)
      .values([...unique.values()].map((w) => ({ userId, ...w })));
  });

  revalidatePath("/dashboard");
  return { ok: true };
}

/**
 * Reset dashboard preferences to defaults (delete all saved preferences).
 */
export async function resetDashboardPreferences(): Promise<{ ok: true }> {
  const session = await requireSession();

  await db
    .delete(userDashboardPreferences)
    .where(eq(userDashboardPreferences.userId, session.user.id));

  revalidatePath("/dashboard");
  return { ok: true };
}
