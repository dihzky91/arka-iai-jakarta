import type { Metadata } from "next";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { SuratMasukManager } from "@/components/surat-masuk/SuratMasukManager";
import { getCurrentUserAccess, getSession, requirePermission } from "@/server/actions/auth";
import {
  listDisposisiRecipients,
  listDisposisiTimeline,
} from "@/server/actions/disposisi";
import { listSuratMasuk } from "@/server/actions/suratMasuk";

export const metadata: Metadata = {
  title: "Arsip Surat Masuk | ARKA",
};

export default async function Page() {
  const sessionAccess = await requirePermission("suratMasuk", "view").catch((error: unknown) => {
    if (error instanceof Error && error.message === "Forbidden") return null;
    throw error;
  });
  if (!sessionAccess) return <AccessDenied />;
  const [session, access, data, timeline, recipients] = await Promise.all([
    getSession(),
    getCurrentUserAccess(),
    listSuratMasuk(),
    listDisposisiTimeline(),
    listDisposisiRecipients(),
  ]);

  const role = access?.isSuperAdmin
    ? "admin"
    : (access?.role ?? (session?.user as { role?: string } | undefined)?.role ?? null);

  return (
    <PageWrapper
      title="Arsip Surat Masuk"
      description="Catat surat masuk, buka detail arsip, dan teruskan ke alur disposisi saat perlu tindak lanjut."
    >
      <SuratMasukManager
        initialData={data}
        timeline={timeline}
        recipients={recipients}
        role={role}
      />
    </PageWrapper>
  );
}
