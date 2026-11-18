import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { PengawasManager } from "@/components/jadwal-ujian/PengawasManager";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { listPengawas } from "@/server/actions/jadwal-ujian/pengawas";

export const metadata: Metadata = {
  title: "Pengawas Ujian | ARKA",
};

export default async function Page() {
  const [access, data] = await Promise.all([getCurrentUserAccess(), listPengawas()]);
  const canManage =
    Boolean(access?.isSuperAdmin) ||
    Boolean(access?.capabilities.includes("jadwal_ujian:manage"));

  return (
    <PageWrapper
      title="Daftar Pengawas"
      description="Kelola daftar pengawas ujian dan pantau beban penugasan masing-masing."
    >
      <PengawasManager initialData={data} canManage={canManage} />
    </PageWrapper>
  );
}
