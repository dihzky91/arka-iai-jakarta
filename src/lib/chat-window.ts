import type { ChatMessageItem } from "@/server/actions/internal-chat";

// Upsert the overlapping timestamp boundary and cap to the existing 80-message
// window. Older mutations/deletes are reconciled by periodic full snapshots.
export function mergeChatWindow(previous: ChatMessageItem[], incoming: ChatMessageItem[]): ChatMessageItem[] {
  const byId = new Map(previous.map(message => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  ).slice(-80);
}


// Null means no polling until activity or visibility changes; do not use an
// interval that keeps Neon warm indefinitely while an abandoned tab is visible.
export function getChatPollDelay(idleMs: number, visible: boolean): number | null {
  if (!visible || idleMs >= 300_000) return null;
  return Math.min(idleMs >= 120_000 ? 60_000 : 15_000, 300_000 - idleMs);
}
