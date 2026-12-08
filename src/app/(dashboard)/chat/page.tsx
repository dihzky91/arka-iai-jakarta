import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { InternalChatView } from "@/components/chat/InternalChatView";
import { getChatContacts } from "@/server/actions/internal-chat";

export const metadata: Metadata = {
  title: "Chat Internal | ARKA",
};

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ peer?: string }>;
}) {
  const [{ currentUserId, contacts }, params] = await Promise.all([
    getChatContacts(),
    searchParams,
  ]);

  return (
    <PageWrapper
      title="Chat Internal"
      description="kirim pesan langsung ke sesama anggota ARKA."
    >
      <InternalChatView
        currentUserId={currentUserId}
        initialContacts={contacts}
        initialPeerId={params.peer ?? null}
      />
    </PageWrapper>
  );
}
