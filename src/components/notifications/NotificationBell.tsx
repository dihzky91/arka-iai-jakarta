"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { groupNotificationsByTime } from "@/lib/format-relative-time";
import {
  NOTIFICATION_SYNC_EVENT,
  emitNotificationsUpdated,
  getNotificationTargetUrl,
} from "@/lib/notifications";
import { cn } from "@/lib/utils";
import {
  deleteNotification,
  getNotificationBellData,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from "@/server/actions/notifications";
import type { Notification } from "@/server/db/schema";

import { NotificationEmptyState } from "./NotificationEmptyState";
import { NotificationItem } from "./NotificationItem";

interface NotificationBellProps {
  userId: string;
}

const PANEL_ITEM_LIMIT = 15;
// Interval polling saat tab aktif & user sedang berinteraksi (6 menit — di atas threshold scale-to-zero Neon 5 menit).
const POLL_INTERVAL_MS = 6 * 60 * 1000;
// Hentikan polling jika user idle > 4 menit agar Neon bisa scale-to-zero (threshold 5 menit).
const IDLE_THRESHOLD_MS = 4 * 60 * 1000;
// Minimal jeda sebelum re-fetch saat kembali ke tab (2 menit) atau buka dropdown (15 detik).
const FOCUS_REFETCH_COOLDOWN_MS = 2 * 60 * 1000;
const DROPDOWN_REFETCH_COOLDOWN_MS = 15 * 1000;
type BellTab = "all" | "unread";

export function NotificationBell({ userId }: NotificationBellProps) {
  const router = useRouter();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<BellTab>("all");
  const lastFetchedAtRef = useRef<number>(0);
  const lastActivityAtRef = useRef<number>(Date.now());
  const isFetchingRef = useRef<boolean>(false);

  const fetchNotifications = useCallback(async (force = false) => {
    if (isFetchingRef.current) return;
    if (!force && document.visibilityState === "hidden") return;

    isFetchingRef.current = true;
    try {
      const { items, unreadCount: count } = await getNotificationBellData(PANEL_ITEM_LIMIT);
      setNotifications(items);
      setUnreadCount(count);
      lastFetchedAtRef.current = Date.now();
    } catch (err) {
      // Session expired atau belum login: fetch berikutnya akan retry.
      console.warn("[NotificationBell] Failed to fetch notifications:", err);
    } finally {
      isFetchingRef.current = false;
    }
  }, []);

  useEffect(() => {
    lastActivityAtRef.current = Date.now();
    void fetchNotifications(true);

    const markActivity = () => {
      const now = Date.now();
      const wasIdle = now - lastActivityAtRef.current >= IDLE_THRESHOLD_MS;
      lastActivityAtRef.current = now;

      if (
        wasIdle &&
        document.visibilityState === "visible" &&
        now - lastFetchedAtRef.current >= FOCUS_REFETCH_COOLDOWN_MS
      ) {
        void fetchNotifications();
      }
    };

    const interval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastActivityAtRef.current >= IDLE_THRESHOLD_MS) return;
      void fetchNotifications();
    }, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      lastActivityAtRef.current = Date.now();
      if (Date.now() - lastFetchedAtRef.current >= FOCUS_REFETCH_COOLDOWN_MS) {
        void fetchNotifications();
      }
    };

    const handleSync = () => {
      void fetchNotifications(true);
    };

    window.addEventListener("pointerdown", markActivity, { passive: true });
    window.addEventListener("keydown", markActivity, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener(NOTIFICATION_SYNC_EVENT, handleSync);

    return () => {
      clearInterval(interval);
      window.removeEventListener("pointerdown", markActivity);
      window.removeEventListener("keydown", markActivity);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener(NOTIFICATION_SYNC_EVENT, handleSync);
    };
  }, [fetchNotifications, userId]);

  const visibleNotifications = useMemo(() => {
    if (tab === "unread") {
      return notifications.filter((n) => !n.isRead);
    }
    return notifications;
  }, [notifications, tab]);

  const groupedNotifications = useMemo(
    () => groupNotificationsByTime(visibleNotifications),
    [visibleNotifications],
  );

  const handleMarkAsRead = async (id: string) => {
    await markNotificationAsRead(id);
    await fetchNotifications(true);
    emitNotificationsUpdated();
  };

  const handleMarkAllAsRead = async () => {
    await markAllNotificationsAsRead();
    await fetchNotifications(true);
    emitNotificationsUpdated();
  };

  const handleDelete = async (id: string) => {
    const deletedNotification = notifications.find((notification) => notification.id === id);

    await deleteNotification(id);
    setNotifications((prev) => prev.filter((notification) => notification.id !== id));

    if (deletedNotification && !deletedNotification.isRead) {
      setUnreadCount((prev) => Math.max(0, prev - 1));
    }
    emitNotificationsUpdated();
  };

  const handleOpenNotification = async (notification: Notification) => {
    if (!notification.isRead) {
      await handleMarkAsRead(notification.id);
    }

    const targetUrl = getNotificationTargetUrl(notification);
    if (targetUrl) {
      router.push(targetUrl);
    }

    setOpen(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen && Date.now() - lastFetchedAtRef.current >= DROPDOWN_REFETCH_COOLDOWN_MS) {
      void fetchNotifications(true);
    }
  };

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative max-lg:size-[44px] pointer-coarse:size-[44px]" aria-label="Buka notifikasi">
          <Bell className="h-5 w-5 max-lg:!size-[22px]" />
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-medium text-white">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        className="w-[calc(100vw-2rem)] overflow-hidden p-0 sm:w-[26rem]"
      >
        <div className="border-b border-border/60 px-4 pb-2.5 pt-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-medium leading-none">Notifikasi</h2>
            {unreadCount > 0 && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto px-0 py-0 text-xs"
                onClick={() => void handleMarkAllAsRead()}
              >
                Tandai semua dibaca
              </Button>
            )}
          </div>

          <div className="mt-2.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab("all")}
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                tab === "all"
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              Semua
            </button>
            <button
              type="button"
              onClick={() => setTab("unread")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                tab === "unread"
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              <span>Belum Dibaca</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-primary/15 px-1.5 py-0.2 text-[10px] font-semibold">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <ScrollArea className="h-[28rem] max-h-[calc(100vh-11rem)] [&_[data-radix-scroll-area-viewport]>div]:!block">
          {visibleNotifications.length === 0 ? (
            <NotificationEmptyState
              title={
                tab === "unread"
                  ? "Semua notifikasi sudah dibaca"
                  : "Tidak ada notifikasi"
              }
              description={
                tab === "unread"
                  ? "Anda tidak memiliki notifikasi yang belum dibaca saat ini."
                  : "Notifikasi disposisi, surat, project, dan honorarium akan muncul di sini."
              }
            />
          ) : (
            <div>
              {groupedNotifications.map((group) => (
                <section key={group.key}>
                  <div className="px-4 pb-1.5 pt-4 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    {group.label}
                  </div>
                  {group.notifications.map((notification) => (
                    <NotificationItem
                      key={notification.id}
                      notification={notification}
                      variant="dropdown"
                      onOpen={(selectedNotification) =>
                        void handleOpenNotification(selectedNotification)
                      }
                      onMarkAsRead={(id) => void handleMarkAsRead(id)}
                      onDelete={(id) => void handleDelete(id)}
                    />
                  ))}
                </section>
              ))}
            </div>
          )}
        </ScrollArea>

        <div className="border-t border-border/60 px-4 py-3">
          <Button
            asChild
            variant="link"
            className="h-auto px-0 py-0 text-sm font-medium"
          >
            <Link href="/notifikasi" onClick={() => setOpen(false)}>
              Lihat semua notifikasi →
            </Link>
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
