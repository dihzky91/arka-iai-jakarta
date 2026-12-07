import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { CutiManager } from "@/components/cuti/CutiManager";
import { getCurrentUserAccess, requireSession } from "@/server/actions/auth";

export const metadata: Metadata = {
  title: "Pengajuan Cuti | ARKA",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; highlight?: string }>;
}) {
  const [session, access, params] = await Promise.all([
    requireSession(),
    getCurrentUserAccess(),
    searchParams,
  ]);

  const canManageSaldo = Boolean(
    access?.isSuperAdmin || access?.capabilities.includes("saldo_cuti:manage"),
  );

  return (
    <PageWrapper
      title="Pengajuan Cuti"
      description="Ajukan cuti, pantau alur persetujuan secara transparan, dan kelola persetujuan tim."
    >
      <CutiManager
        currentUserId={session.user.id}
        canManageSaldo={canManageSaldo}
        initialTab={params.tab ?? null}
        highlightId={params.highlight ?? null}
      />
    </PageWrapper>
  );
}
