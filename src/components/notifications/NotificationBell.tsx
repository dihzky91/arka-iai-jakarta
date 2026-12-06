"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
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
  getNotifications,
  getUnreadNotificationCount,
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
type BellTab = "all" | "unread";

export function NotificationBell({ userId }: NotificationBellProps) {
  const router = useRouter();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<BellTab>("all");

  const fetchNotifications = useCallback(async () => {
    try {
      const [notifs, count] = await Promise.all([
        getNotifications({ limit: PANEL_ITEM_LIMIT }),
        getUnreadNotificationCount(),
      ]);
      setNotifications(notifs);
      setUnreadCount(count);
    } catch (err) {
      // Session expired atau belum login: interval berikutnya akan retry.
      console.warn("[NotificationBell] Failed to fetch notifications:", err);
    }
  }, []);

  useEffect(() => {
    void fetchNotifications();
    const interval = setInterval(fetchNotifications, 30000);
    const handleSync = () => {
      void fetchNotifications();
    };
    window.addEventListener(NOTIFICATION_SYNC_EVENT, handleSync);
    return () => {
      clearInterval(interval);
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
    await fetchNotifications();
    emitNotificationsUpdated();
  };

  const handleMarkAllAsRead = async () => {
    await markAllNotificationsAsRead();
    await fetchNotifications();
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

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Buka notifikasi">
          <Bell className="h-5 w-5" />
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
