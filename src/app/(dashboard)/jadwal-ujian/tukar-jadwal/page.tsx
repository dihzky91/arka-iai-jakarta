import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { TukarJadwalView } from "@/components/jadwal-ujian/TukarJadwalView";
import { getTukarJadwalWorkspace } from "@/server/actions/jadwal-ujian/tukarJadwal";

export const metadata: Metadata = {
  title: "Tukar Jadwal Admin Jaga & Pengawas | ARKA",
};

export default async function TukarJadwalPage() {
  const workspace = await getTukarJadwalWorkspace();

  return (
    <PageWrapper
      title="Tukar Jadwal Admin Jaga & Pengawas Ujian"
      description="Ajukan dan konfirmasi tukar jadwal 2 arah dengan tembusan otomatis ke CC Mandatory."
    >
      <TukarJadwalView {...workspace} />
    </PageWrapper>
  );
}
