import type { Metadata } from "next";
import Link from "next/link";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { DisposisiInbox } from "@/components/disposisi/DisposisiInbox";
import { inboxDisposisi } from "@/server/actions/disposisi";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";

export const metadata: Metadata = {
  title: "Disposisi | ARKA",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ disposisi?: string }>;
}) {
  const [items, session, access, { disposisi }] = await Promise.all([
    inboxDisposisi(),
    getSession(),
    getCurrentUserAccess(),
    searchParams,
  ]);
  const selectedDisposisi = disposisi ? items.find((item) => item.id === disposisi) : undefined;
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
      {selectedDisposisi && (
        <Link href="/disposisi" className="text-sm font-medium text-primary hover:underline">
          Lihat semua disposisi
        </Link>
      )}
      <DisposisiInbox
        items={selectedDisposisi ? [selectedDisposisi] : items}
        canCreateDisposisi={canCreateDisposisi}
      />
    </PageWrapper>
  );
}
