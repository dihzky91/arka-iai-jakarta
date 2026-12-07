"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCheck,
  Loader2,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { NotificationEmptyState } from "@/components/notifications/NotificationEmptyState";
import { NotificationItem } from "@/components/notifications/NotificationItem";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { groupNotificationsByTime } from "@/lib/format-relative-time";
import {
  NOTIFICATION_SYNC_EVENT,
  type NotificationCategoryKey,
  emitNotificationsUpdated,
  formatNotificationMessageForDisplay,
  getNotificationMeta,
  getNotificationTargetUrl,
  matchesNotificationCategory,
} from "@/lib/notifications";
import { cn } from "@/lib/utils";
import {
  deleteNotification,
  deleteReadNotifications,
  getNotificationsWithMeta,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from "@/server/actions/notifications";
import type { Notification } from "@/server/db/schema";

const PAGE_SIZE = 50;

const CATEGORY_TABS: Array<{
  key: NotificationCategoryKey;
  label: string;
}> = [
  { key: "all", label: "Semua" },
  { key: "action_required", label: "Perlu Aksi" },
  { key: "persuratan", label: "Persuratan" },
  { key: "kepegawaian", label: "Kepegawaian" },
  { key: "project", label: "Project" },
  { key: "honorarium", label: "Honorarium" },
];

interface NotifikasiPageClientProps {
  initialData: Notification[];
  initialTotal: number;
  initialUnreadCount: number;
  initialHasMore: boolean;
}

export function NotifikasiPageClient({
  initialData,
  initialTotal,
  initialUnreadCount,
  initialHasMore,
}: NotifikasiPageClientProps) {
  const router = useRouter();
  const [notifications, setNotifications] = useState<Notification[]>(initialData);
  const [total, setTotal] = useState(initialTotal);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [category, setCategory] = useState<NotificationCategoryKey>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isPending, startTransition] = useTransition();
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // Sync jika ada perubahan dari NotificationBell di header
  useEffect(() => {
    const handleSync = () => {
      startTransition(async () => {
        const fresh = await getNotificationsWithMeta({
          limit: Math.max(notifications.length, PAGE_SIZE),
          offset: 0,
        });
        setNotifications(fresh.items);
        setTotal(fresh.total);
        setUnreadCount(fresh.unreadCount);
        setHasMore(fresh.hasMore);
      });
    };

    window.addEventListener(NOTIFICATION_SYNC_EVENT, handleSync);
    return () => window.removeEventListener(NOTIFICATION_SYNC_EVENT, handleSync);
  }, [notifications.length]);

  const categoryCounts = useMemo(() => {
    const counts: Record<NotificationCategoryKey, number> = {
      all: notifications.length,
      action_required: 0,
      persuratan: 0,
      kepegawaian: 0,
      project: 0,
      honorarium: 0,
    };

    for (const item of notifications) {
      const meta = getNotificationMeta(item.type);
      if (meta.actionRequired) counts.action_required += 1;
      if (meta.category === "persuratan") counts.persuratan += 1;
      if (meta.category === "kepegawaian") counts.kepegawaian += 1;
      if (meta.category === "project") counts.project += 1;
      if (meta.category === "honorarium") counts.honorarium += 1;
    }

    return counts;
  }, [notifications]);

  const readCount = useMemo(
    () => notifications.filter((n) => n.isRead).length,
    [notifications],
  );

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((item) => {
      if (unreadOnly && item.isRead) return false;
      if (!matchesNotificationCategory(item, category)) return false;
      if (q) {
        const displayMsg = formatNotificationMessageForDisplay(item.message).toLowerCase();
        const title = item.title.toLowerCase();
        if (!title.includes(q) && !displayMsg.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, unreadOnly, category, searchQuery]);

  const groupedNotifications = useMemo(
    () => groupNotificationsByTime(filteredNotifications),
    [filteredNotifications],
  );

  function handleMarkAsRead(id: string) {
    const target = notifications.find((n) => n.id === id);
    if (!target || target.isRead) return;

    startTransition(async () => {
      await markNotificationAsRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true, readAt: new Date() } : n)),
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      emitNotificationsUpdated();
    });
  }

  function handleMarkAllAsRead() {
    startTransition(async () => {
      await markAllNotificationsAsRead();
      setNotifications((prev) =>
        prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt ?? new Date() })),
      );
      setUnreadCount(0);
      emitNotificationsUpdated();
      toast.success("Semua notifikasi ditandai dibaca.");
    });
  }

  function handleDelete(id: string) {
    const target = notifications.find((n) => n.id === id);
    startTransition(async () => {
      await deleteNotification(id);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      setTotal((prev) => Math.max(0, prev - 1));
      if (target && !target.isRead) {
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
      emitNotificationsUpdated();
    });
  }

  function handleDeleteRead() {
    startTransition(async () => {
      const deletedCount = await deleteReadNotifications();
      setNotifications((prev) => prev.filter((n) => !n.isRead));
      setTotal((prev) => Math.max(0, prev - deletedCount));
      emitNotificationsUpdated();
      toast.success(
        deletedCount > 0
          ? `${deletedCount} notifikasi yang sudah dibaca dihapus.`
          : "Tidak ada notifikasi dibaca yang dihapus.",
      );
    });
  }

  async function handleLoadMore() {
    if (isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);
    try {
      const next = await getNotificationsWithMeta({
        limit: PAGE_SIZE,
        offset: notifications.length,
      });
      setNotifications((prev) => {
        const existingIds = new Set(prev.map((n) => n.id));
        const merged = [...prev];
        for (const item of next.items) {
          if (!existingIds.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setTotal(next.total);
      setUnreadCount(next.unreadCount);
      setHasMore(next.hasMore);
    } finally {
      setIsLoadingMore(false);
    }
  }

  function handleOpen(notification: Notification) {
    if (!notification.isRead) {
      handleMarkAsRead(notification.id);
    }

    const targetUrl = getNotificationTargetUrl(notification);
    if (targetUrl) {
      router.push(targetUrl);
    }
  }

  const emptyStateText = useMemo(() => {
    if (searchQuery.trim()) {
      return {
        title: "Notifikasi tidak ditemukan",
        description: `Tidak ada notifikasi yang cocok dengan kata kunci "${searchQuery.trim()}".`,
      };
    }
    if (unreadOnly) {
      return {
        title: "Semua notifikasi sudah dibaca",
        description: "Tidak ada notifikasi yang belum dibaca pada kategori ini.",
      };
    }
    if (category === "action_required") {
      return {
        title: "Tidak ada yang perlu ditindaklanjuti",
        description: "Semua disposisi, persetujuan, revisi, dan mention sudah beres.",
      };
    }
    return {
      title: "Tidak ada notifikasi",
      description: "Notifikasi disposisi, surat, project, dan honorarium akan muncul di sini.",
    };
  }, [searchQuery, unreadOnly, category]);

  return (
    <div className="space-y-4">
      {/* Category Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {CATEGORY_TABS.map((tab) => {
          const isActive = category === tab.key;
          const count = categoryCounts[tab.key];
          const isActionTab = tab.key === "action_required";

          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setCategory(tab.key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                isActive
                  ? "border-primary bg-primary text-primary-foreground shadow-xs"
                  : "border-border/70 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <span>{tab.label}</span>
              {count > 0 && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none",
                    isActive
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : isActionTab
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Filter & Bulk Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Cari notifikasi..."
              className="h-9 pl-9 pr-8 text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Hapus pencarian"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <Button
            type="button"
            variant={unreadOnly ? "secondary" : "outline"}
            size="sm"
            className={cn(
              "h-9 gap-1.5 rounded-lg text-xs",
              unreadOnly && "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15",
            )}
            onClick={() => setUnreadOnly((prev) => !prev)}
          >
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                unreadOnly ? "bg-primary" : "bg-muted-foreground/40",
              )}
            />
            Belum dibaca
            {unreadCount > 0 && (
              <span className="font-semibold">({unreadCount})</span>
            )}
          </Button>
        </div>

        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-9 text-xs"
              onClick={handleMarkAllAsRead}
              disabled={isPending}
            >
              <CheckCheck className="h-4 w-4" />
              Tandai semua dibaca
            </Button>
          )}
          {readCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-9 text-xs text-muted-foreground hover:text-destructive"
              onClick={handleDeleteRead}
              disabled={isPending}
            >
              <Trash2 className="h-4 w-4" />
              Hapus sudah dibaca
            </Button>
          )}
        </div>
      </div>

      {/* Content */}
      <Card className="overflow-hidden rounded-[24px]">
        <CardContent className="p-0">
          {filteredNotifications.length === 0 ? (
            <NotificationEmptyState
              title={emptyStateText.title}
              description={emptyStateText.description}
            />
          ) : (
            <div>
              {groupedNotifications.map((group) => (
                <section key={group.key}>
                  <div className="border-b border-border/30 bg-muted/20 px-5 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {group.label}
                  </div>
                  {group.notifications.map((notification) => (
                    <NotificationItem
                      key={notification.id}
                      notification={notification}
                      variant="page"
                      onOpen={handleOpen}
                      onMarkAsRead={handleMarkAsRead}
                      onDelete={handleDelete}
                    />
                  ))}
                </section>
              ))}

              {hasMore && (
                <div className="flex items-center justify-between border-t border-border/40 px-5 py-3">
                  <span className="text-xs text-muted-foreground">
                    Menampilkan {notifications.length} dari {total} notifikasi
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleLoadMore()}
                    disabled={isLoadingMore}
                  >
                    {isLoadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Muat lebih banyak
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
