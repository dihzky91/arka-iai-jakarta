import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { CutiManager } from "@/components/cuti/CutiManager";
import { getCurrentUserAccess, requirePermission } from "@/server/actions/auth";

import { AccessDenied } from "@/components/layout/AccessDenied";

export const metadata: Metadata = {
  title: "Pengajuan Cuti | ARKA",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; highlight?: string }>;
}) {
  const session = await requirePermission("cuti", "view").catch((error: unknown) => {
    if (error instanceof Error && error.message === "Forbidden") return null;
    throw error;
  });
  if (!session) return <AccessDenied />;
  const [access, params] = await Promise.all([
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
