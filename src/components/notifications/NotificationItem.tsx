"use client";

import { ArrowRight, Check, MoreHorizontal, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatRelativeTime } from "@/lib/format-relative-time";
import {
  formatFullJakartaDateTime,
  formatNotificationMessageForDisplay,
  getNotificationMeta,
  getNotificationTargetUrl,
} from "@/lib/notifications";
import { cn } from "@/lib/utils";
import type { Notification } from "@/server/db/schema";

import { NotificationIcon } from "./NotificationIcon";

function renderMessage(message: string) {
  const formatted = formatNotificationMessageForDisplay(message);
  return formatted.split(/(\*\*[^*]+\*\*)/).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={index} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }

    return <span key={index}>{part}</span>;
  });
}

type NotificationItemProps = {
  notification: Notification;
  variant?: "page" | "dropdown";
  onOpen: (notification: Notification) => void;
  onMarkAsRead: (id: string) => void;
  onDelete: (id: string) => void;
};

export function NotificationItem({
  notification,
  variant = "page",
  onOpen,
  onMarkAsRead,
  onDelete,
}: NotificationItemProps) {
  const isUnread = !notification.isRead;
  const meta = getNotificationMeta(notification.type);
  const targetUrl = getNotificationTargetUrl(notification);
  const isDropdown = variant === "dropdown";

  const badgeToneClass =
    meta.priority === "urgent"
      ? "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200/80 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900/60"
      : meta.priority === "action"
        ? "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900/60"
        : "bg-muted text-muted-foreground";

  return (
    <div
      className={cn(
        "group relative cursor-pointer border-b border-border/40 transition-colors last:border-b-0 animate-in fade-in-0",
        isDropdown ? "px-4 py-3" : "px-5 py-3.5",
        "hover:bg-muted/40 focus-within:bg-muted/40",
        isUnread && "bg-primary/[0.04]",
      )}
      role="button"
      tabIndex={0}
      onClick={() => onOpen(notification)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(notification);
        }
      }}
    >
      <div className="flex items-start gap-3">
        <div className="relative shrink-0 pt-0.5">
          {isUnread && (
            <span
              className="absolute -left-1 top-1 h-2 w-2 rounded-full bg-primary ring-2 ring-popover"
              aria-label="Belum dibaca"
            />
          )}
          <NotificationIcon
            type={notification.type}
            entitasType={notification.entitasType}
          />
        </div>

        <div className="min-w-0 flex-1 overflow-hidden">
          <div className="flex items-center gap-x-2">
            <p
              className={cn(
                "min-w-0 flex-1 truncate text-sm leading-5",
                isUnread
                  ? "font-semibold text-foreground"
                  : "font-medium text-foreground/80",
              )}
            >
              {notification.title}
            </p>

            {(meta.actionRequired || !isDropdown) && (
              <span
                className={cn(
                  "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-medium leading-4",
                  badgeToneClass,
                )}
              >
                {meta.badgeLabel}
              </span>
            )}

            <span
              className="shrink-0 text-[11px] leading-4 text-muted-foreground"
              title={formatFullJakartaDateTime(notification.createdAt)}
            >
              {formatRelativeTime(notification.createdAt)}
            </span>
          </div>

          <p
            className={cn(
              "mt-1 break-words text-xs leading-relaxed text-muted-foreground",
              isDropdown ? "line-clamp-2" : "line-clamp-2 sm:line-clamp-none",
            )}
          >
            {renderMessage(notification.message)}
          </p>

          {!isDropdown && targetUrl && (
            <div className="mt-2 flex items-center gap-2 sm:hidden">
              <span
                className={cn(
                  "inline-flex items-center gap-1 text-xs font-medium",
                  meta.actionRequired ? "text-primary" : "text-muted-foreground",
                )}
              >
                {meta.ctaLabel}
                <ArrowRight className="h-3 w-3" />
              </span>
            </div>
          )}
        </div>

        {/* Desktop Direct CTA & Quick Actions */}
        <div className="hidden shrink-0 items-center gap-1.5 self-center sm:flex">
          {!isDropdown && targetUrl && (
            <Button
              type="button"
              variant={meta.actionRequired ? "secondary" : "ghost"}
              size="sm"
              className={cn(
                "h-7 gap-1 rounded-lg px-2.5 text-xs font-medium transition-opacity",
                meta.actionRequired
                  ? "opacity-100"
                  : "text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
              )}
              onClick={(event) => {
                event.stopPropagation();
                onOpen(notification);
              }}
            >
              <span>{meta.ctaLabel}</span>
              <ArrowRight className="h-3 w-3" />
            </Button>
          )}

          <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            {isUnread && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="h-7 w-7 rounded-lg"
                title="Tandai dibaca"
                aria-label="Tandai dibaca"
                onClick={(event) => {
                  event.stopPropagation();
                  onMarkAsRead(notification.id);
                }}
              >
                <Check className="h-3.5 w-3.5" />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="h-7 w-7 rounded-lg text-muted-foreground hover:text-destructive"
              title="Hapus notifikasi"
              aria-label="Hapus notifikasi"
              onClick={(event) => {
                event.stopPropagation();
                onDelete(notification.id);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {/* Mobile Overflow Menu */}
        <div className="sm:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="h-8 w-8 rounded-lg"
                aria-label="Aksi notifikasi"
                onClick={(event) => event.stopPropagation()}
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {isUnread && (
                <DropdownMenuItem
                  onClick={(event) => {
                    event.stopPropagation();
                    onMarkAsRead(notification.id);
                  }}
                >
                  <Check className="h-4 w-4" />
                  Tandai dibaca
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                variant="destructive"
                onClick={(event) => {
                  event.stopPropagation();
                  onDelete(notification.id);
                }}
              >
                <Trash2 className="h-4 w-4" />
                Hapus
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}
