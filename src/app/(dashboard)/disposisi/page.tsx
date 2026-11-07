import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { DisposisiInbox } from "@/components/disposisi/DisposisiInbox";
import { inboxDisposisi } from "@/server/actions/disposisi";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";

export const metadata: Metadata = {
  title: "Disposisi | ARKA",
};

export default async function Page() {
  const [items, session, access] = await Promise.all([
    inboxDisposisi(),
    getSession(),
    getCurrentUserAccess(),
  ]);
  const role = access?.isSuperAdmin
    ? "admin"
    : (access?.role ?? (session?.user as { role?: string } | undefined)?.role ?? null);
  const canCreateDisposisi =
    Boolean(access?.isSuperAdmin) ||
    role === "admin" ||
    role === "pejabat" ||
    Boolean(access?.capabilities.includes("disposisi:create"));

  return (
    <PageWrapper title="Disposisi" description="Kotak masuk disposisi Anda.">
      <DisposisiInbox items={items} canCreateDisposisi={canCreateDisposisi} />
    </PageWrapper>
  );
}
