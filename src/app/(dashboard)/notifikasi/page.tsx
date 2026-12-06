import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { NotifikasiPageClient } from "./NotifikasiPageClient";
import { getNotificationsWithMeta } from "@/server/actions/notifications";

export const metadata: Metadata = {
  title: "Notifikasi | ARKA",
};

export default async function NotifikasiPage() {
  const initialPage = await getNotificationsWithMeta({ limit: 50, offset: 0 });

  return (
    <PageWrapper
      title="Notifikasi"
      description="Pantau dan tindak lanjuti disposisi, surat, project, dan honorarium Anda."
    >
      <NotifikasiPageClient
        initialData={initialPage.items}
        initialTotal={initialPage.total}
        initialUnreadCount={initialPage.unreadCount}
        initialHasMore={initialPage.hasMore}
      />
    </PageWrapper>
  );
}
