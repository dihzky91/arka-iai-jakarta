import { describe, expect, it } from "vitest";
import { getChatPollDelay, mergeChatWindow } from "@/lib/chat-window";
import type { ChatMessageItem } from "@/server/actions/internal-chat";

function message(id: string, createdAt = "2026-12-17T09:00:00.000Z", body = id): ChatMessageItem {
  return { id, createdAt, body, senderId: "a", receiverId: "b", attachmentUrl: null,
    attachmentName: null, attachmentType: null, replyToId: null, replyToPreview: null,
    editedAt: null, reactions: {}, isRead: false };
}

describe("incremental chat window", () => {
  it("deduplicates an inclusive cursor and keeps new messages in stable order", () => {
    expect(mergeChatWindow([message("b")], [message("b"), message("a"), message("c")]).map(row => row.id))
      .toEqual(["a", "b", "c"]);
  });
  it("replaces overlapping messages with fresh edits and read state", () => {
    const changed = { ...message("a", undefined, "edited"), isRead: true, reactions: { "👍": ["b"] } };
    expect(mergeChatWindow([message("a")], [changed])).toEqual([changed]);
  });
  it("keeps at most the latest 80 messages", () => {
    const rows = Array.from({ length: 100 }, (_, i) => message(String(i).padStart(3, "0")));
    expect(mergeChatWindow(rows.slice(0, 50), rows.slice(50)).map(row => row.id))
      .toEqual(rows.slice(20).map(row => row.id));
  });
});


describe("adaptive chat polling", () => {
  it("polls active threads every 15 seconds and idle threads every 60 seconds", () => {
    expect(getChatPollDelay(0, true)).toBe(15_000);
    expect(getChatPollDelay(120_000, true)).toBe(60_000);
  });
  it("stops polling in a hidden tab or at five minutes of inactivity", () => {
    expect(getChatPollDelay(0, false)).toBeNull();
    expect(getChatPollDelay(300_000, true)).toBeNull();
    expect(getChatPollDelay(299_000, true)).toBe(1_000);
  });
});
