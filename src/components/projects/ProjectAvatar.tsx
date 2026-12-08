"use client";

import { useState } from "react";

export function Avatar({
  name,
  avatarUrl,
  size = "sm",
}: {
  name: string | null;
  avatarUrl?: string | null;
  size?: "sm" | "md";
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const sizeClass = size === "md" ? "h-8 w-8" : "h-6 w-6";
  const initial = (name ?? "?").charAt(0).toUpperCase();
  if (avatarUrl && failedUrl !== avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarUrl}
        alt={name ?? ""}
        className={`${sizeClass} shrink-0 rounded-full border border-border bg-muted object-cover`}
        title={name ?? ""}
        onError={() => setFailedUrl(avatarUrl)}
      />
    );
  }
  return (
    <div
      className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full border border-border bg-primary/10 text-xs font-semibold text-primary`}
      title={name ?? ""}
    >
      {initial}
    </div>
  );
}
