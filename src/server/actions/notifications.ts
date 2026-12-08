"use server";

import { db } from "@/server/db";
import { notifications, type Notification } from "@/server/db/schema";
import { eq, and, desc, count, gte, lte, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireSession } from "./auth";

export interface NotificationsPageResult {
  items: Notification[];
  total: number;
  unreadCount: number;
  hasMore: boolean;
}

export async function getNotificationsWithMeta(options?: {
  limit?: number;
  offset?: number;
}): Promise<NotificationsPageResult> {
  const session = await requireSession();
  const userId = session.user.id;
  const limit = options?.limit ?? 50;
  const offset = options?.offset ?? 0;

  const [items, totalRows, unreadRows] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: count() })
      .from(notifications)
      .where(eq(notifications.userId, userId)),
    db
      .select({ count: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false))),
  ]);

  const total = totalRows[0]?.count ?? 0;
  const unreadCount = unreadRows[0]?.count ?? 0;

  return {
    items,
    total,
    unreadCount,
    hasMore: offset + items.length < total,
  };
}

export interface NotificationBellData {
  items: Notification[];
  unreadCount: number;
}

export async function getNotificationBellData(
  limit = 15,
): Promise<NotificationBellData> {
  const session = await requireSession();
  const userId = session.user.id;

  const [items, unreadRows] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(limit),
    db
      .select({ count: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false))),
  ]);

  return {
    items,
    unreadCount: unreadRows[0]?.count ?? 0,
  };
}

export async function getNotifications(options?: {
  unreadOnly?: boolean;
  limit?: number;
  offset?: number;
}): Promise<Notification[]> {
  const session = await requireSession();
  const userId = session.user.id;

  const conditions = [eq(notifications.userId, userId)];

  if (options?.unreadOnly) {
    conditions.push(eq(notifications.isRead, false));
  }

  const results = await db
    .select()
    .from(notifications)
    .where(conditions.length > 1 ? and(...conditions) : conditions[0])
    .orderBy(desc(notifications.createdAt))
    .limit(options?.limit ?? 50)
    .offset(options?.offset ?? 0);

  return results;
}

export async function getUnreadNotificationCount(): Promise<number> {
  const session = await requireSession();
  const userId = session.user.id;

  const result = await db
    .select({ count: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));

  return result[0]?.count || 0;
}

export async function markNotificationAsRead(
  notificationId: string,
): Promise<void> {
  const session = await requireSession();
  const userId = session.user.id;

  await db
    .update(notifications)
    .set({
      isRead: true,
      readAt: new Date(),
    })
    .where(
      and(eq(notifications.id, notificationId), eq(notifications.userId, userId))
    );

  revalidatePath("/dashboard");
  revalidatePath("/notifikasi");
}

export async function markAllNotificationsAsRead(): Promise<void> {
  const session = await requireSession();
  const userId = session.user.id;

  await db
    .update(notifications)
    .set({
      isRead: true,
      readAt: new Date(),
    })
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));

  revalidatePath("/dashboard");
  revalidatePath("/notifikasi");
}

export async function deleteNotification(
  notificationId: string,
): Promise<void> {
  const session = await requireSession();
  const userId = session.user.id;

  await db
    .delete(notifications)
    .where(
      and(eq(notifications.id, notificationId), eq(notifications.userId, userId))
    );

  revalidatePath("/dashboard");
  revalidatePath("/notifikasi");
}

export async function deleteReadNotifications(): Promise<number> {
  const session = await requireSession();
  const userId = session.user.id;

  const deleted = await db
    .delete(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, true)))
    .returning({ id: notifications.id });

  revalidatePath("/dashboard");
  revalidatePath("/notifikasi");
  return deleted.length;
}
