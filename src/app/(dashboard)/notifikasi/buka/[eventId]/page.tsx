import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getSession } from "@/server/actions/auth";
import { db } from "@/server/db";
import { notificationEvents, notifications } from "@/server/db/schema";
import {
  getNotificationTargetUrl,
  normalizeSafeInternalPath,
} from "@/lib/notifications";

interface OpenNotificationPageProps {
  params: Promise<{ eventId: string }>;
}

/**
 * Resolver klik notifikasi berotorisasi (`/notifikasi/buka/[eventId]`).
 * - Memastikan event milik user aktif (sesi terverifikasi)
 * - Menandai inbox sebagai dibaca jika ada, TANPA membuat inbox baru untuk push-only
 * - Mengarahkan ke target same-origin via `getNotificationTargetUrl`, atau fallback aman `/notifikasi`
 */
export default async function OpenNotificationEventPage({
  params,
}: OpenNotificationPageProps) {
  const { eventId } = await params;
  const cleanEventId = eventId?.trim();

  const session = await getSession();
  if (!session) {
    const returnPath = cleanEventId
      ? `/notifikasi/buka/${encodeURIComponent(cleanEventId)}`
      : "/notifikasi";
    redirect(`/login?redirect=${encodeURIComponent(returnPath)}`);
  }

  if (!cleanEventId) {
    redirect("/notifikasi");
  }

  const [eventRow] = await db
    .select({
      id: notificationEvents.id,
      type: notificationEvents.type,
      entityType: notificationEvents.entityType,
      entityId: notificationEvents.entityId,
    })
    .from(notificationEvents)
    .where(
      and(
        eq(notificationEvents.id, cleanEventId),
        eq(notificationEvents.userId, session.user.id),
      ),
    )
    .limit(1);

  if (!eventRow) {
    redirect("/notifikasi");
  }

  // Jika baris inbox ada dan belum dibaca, tandai dibaca tanpa membuat baris baru untuk push-only.
  await db
    .update(notifications)
    .set({ isRead: true, readAt: new Date() })
    .where(
      and(
        eq(notifications.eventId, eventRow.id),
        eq(notifications.userId, session.user.id),
        eq(notifications.isRead, false),
      ),
    );

  const targetUrl = getNotificationTargetUrl({
    type: eventRow.type,
    entitasType: eventRow.entityType,
    entitasId: eventRow.entityId,
  });

  const safeTargetUrl = normalizeSafeInternalPath(targetUrl);
  if (safeTargetUrl) {
    redirect(safeTargetUrl);
  }

  redirect("/notifikasi");
}
