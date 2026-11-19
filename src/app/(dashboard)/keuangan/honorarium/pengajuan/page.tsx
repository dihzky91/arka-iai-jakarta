import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/button";
import { HonorariumReport } from "@/components/jadwal-otomatis/HonorariumReport";
import { OutstandingHonorariumSection } from "@/components/jadwal-otomatis/OutstandingHonorariumSection";
import { HonorariumHubTabs } from "@/components/keuangan/HonorariumHubTabs";
import {
  getHonorariumReport,
  getOutstandingHonorariumSessions,
  getSuggestedHonorariumBatchPeriod,
  listHonorariumBatchesPage,
} from "@/server/actions/jadwal-otomatis/honorarium";
import { listInstructors } from "@/server/actions/jadwal-otomatis/instructors";
import { listPrograms } from "@/server/actions/jadwal-otomatis/programs";

export const metadata: Metadata = {
  title: "Pengajuan Honorarium | Keuangan | ARKA",
};

export default async function Page() {
  const [
    report,
    batches,
    instructors,
    programs,
    suggestedBatchPeriod,
    outstanding,
  ] = await Promise.all([
    getHonorariumReport(),
    listHonorariumBatchesPage(),
    listInstructors(),
    listPrograms(),
    getSuggestedHonorariumBatchPeriod(),
    getOutstandingHonorariumSessions(),
  ]);

  return (
    <PageWrapper
      title="Pengajuan Honorarium Instruktur"
      description="Susun dan kirim pengajuan honorarium instruktur ke antrian pembayaran keuangan."
    >
      <HonorariumHubTabs />
      <div className="mb-5 flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href="/keuangan">
            <ChevronLeft className="h-4 w-4 mr-1" />
            Kembali ke Dashboard Keuangan
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link href="/keuangan/honorarium">
            Lihat Antrian Pembayaran
          </Link>
        </Button>
      </div>

      <OutstandingHonorariumSection data={outstanding} />
      <HonorariumReport
        initialReport={report}
        initialBatches={batches}
        suggestedBatchPeriod={suggestedBatchPeriod}
        instructors={instructors.map((item) => ({
          id: item.id,
          name: item.name,
        }))}
        programs={programs.map((item) => ({ id: item.id, name: item.name }))}
      />
    </PageWrapper>
  );
}
