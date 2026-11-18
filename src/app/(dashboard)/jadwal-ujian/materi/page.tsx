import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { MateriManager } from "@/components/jadwal-ujian/MateriManager";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { listMateri } from "@/server/actions/jadwal-ujian/materi";
import { getKonfigByJenis } from "@/server/actions/jadwal-ujian/config";

export const metadata: Metadata = {
  title: "Materi Ujian | ARKA",
};

export default async function Page() {
  const [access, data, programOptions] = await Promise.all([
    getCurrentUserAccess(),
    listMateri(),
    getKonfigByJenis("program"),
  ]);
  const canManage =
    Boolean(access?.isSuperAdmin) ||
    Boolean(access?.capabilities.includes("jadwal_ujian:manage"));

  return (
    <PageWrapper
      title="Daftar Materi Ujian"
      description="Kelola master mata ujian yang tersedia saat membuat jadwal ujian."
    >
      <MateriManager
        initialData={data}
        canManage={canManage}
        programOptions={programOptions}
      />
    </PageWrapper>
  );
}
