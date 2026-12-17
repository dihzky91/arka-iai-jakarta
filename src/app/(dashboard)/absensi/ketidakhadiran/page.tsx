import { PageWrapper } from "@/components/layout/PageWrapper";
import { AbsenceReportPanel } from "@/components/absensi/AbsenceReportPanel";
import { listAbsenceReports } from "@/server/actions/absence";

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const params = await searchParams;
  const data = await listAbsenceReports(params.view === "review" ? "review" : "mine");
  const view = params.view === "izin" ? "izin" : params.view === "history" ? "history" : params.view === "review" ? (data.canReview ? "review" : "history") : "sakit";
  return <PageWrapper title="Sakit & Izin" description="Laporkan ketidakhadiran tanpa memotong saldo cuti.">
    <AbsenceReportPanel key={view} data={data} view={view}/>
  </PageWrapper>;
}
