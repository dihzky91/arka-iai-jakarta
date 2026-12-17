import { PageWrapper } from "@/components/layout/PageWrapper";
import { AbsenceReportPanel } from "@/components/absensi/AbsenceReportPanel";
import { listAbsenceReports } from "@/server/actions/absence";

export default async function Page() {
  const data=await listAbsenceReports();
  return <PageWrapper title="Sakit & Izin" description="Laporkan ketidakhadiran tanpa memotong saldo cuti.">
    <AbsenceReportPanel data={data}/>
  </PageWrapper>;
}
