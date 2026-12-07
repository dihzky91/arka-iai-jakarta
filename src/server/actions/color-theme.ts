"use server";

import { cache } from "react";
import { unstable_cache, updateTag } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { requireSession } from "@/server/actions/auth";
import { isValidColorThemeId, DEFAULT_COLOR_THEME, type ColorThemeId } from "@/lib/color-themes";

const USER_COLOR_THEME_TAG = "user-color-theme";

const cachedGetUserColorTheme = unstable_cache(
  async (userId: string): Promise<ColorThemeId> => {
    const [row] = await db
      .select({ colorTheme: users.colorTheme })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const theme = row?.colorTheme ?? DEFAULT_COLOR_THEME;
    return isValidColorThemeId(theme) ? theme : DEFAULT_COLOR_THEME;
  },
  ["user-color-theme"],
  { tags: [USER_COLOR_THEME_TAG], revalidate: 3600 },
);

export const getUserColorTheme = cache(async (): Promise<ColorThemeId> => {
  const session = await requireSession();
  return cachedGetUserColorTheme(session.user.id);
});

export async function setUserColorTheme(themeId: ColorThemeId): Promise<{ success: boolean }> {
  if (!isValidColorThemeId(themeId)) {
    return { success: false };
  }

  const session = await requireSession();
  await db
    .update(users)
    .set({ colorTheme: themeId, updatedAt: new Date() })
    .where(eq(users.id, session.user.id));

  updateTag(USER_COLOR_THEME_TAG);
  return { success: true };
}
