import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { CatatanWeekendView } from "@/components/jadwal-ujian/CatatanWeekendView";
import { getWeekendBriefingWorkspace } from "@/server/actions/jadwal-ujian/catatanWeekend";

export const metadata: Metadata = {
  title: "Catatan Weekend | ARKA",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ weekend?: string }>;
}) {
  const { weekend } = await searchParams;
  const initialData = await getWeekendBriefingWorkspace(weekend);

  return (
    <PageWrapper
      title="Catatan & Logbook Weekend"
      description="Koordinasi briefing staf admin weekend, jadwal kelas Brevet AB, C & BFA, serta buku logbook pelaksanaan akhir pekan."
    >
      <CatatanWeekendView initialData={initialData} />
    </PageWrapper>
  );
}
