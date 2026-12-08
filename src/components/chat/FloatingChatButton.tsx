"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageSquare } from "lucide-react";

export function FloatingChatButton({ unreadCount = 0 }: { unreadCount?: number }) {
  const pathname = usePathname();

  // Sembunyikan saat sudah berada di halaman /chat
  if (pathname?.startsWith("/chat")) {
    return null;
  }

  return (
    <Link
      href="/chat"
      aria-label="Buka Chat Internal"
      title="Chat Internal"
      className="fixed right-5 bottom-[calc(var(--mobile-nav-height)+var(--mobile-nav-bottom)+16px)] lg:bottom-6 lg:right-6 z-40 flex h-13 w-13 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/25 transition-transform hover:scale-105 hover:bg-primary/95 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <MessageSquare className="h-6 w-6" />
      {unreadCount > 0 && (
        <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-semibold text-destructive-foreground shadow-sm ring-2 ring-background">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </Link>
  );
}
