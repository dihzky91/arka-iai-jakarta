import {PageWrapper} from "@/components/layout/PageWrapper";
import {PartialAbsencePanel} from "@/components/absensi/PartialAbsencePanel";
import {listPartialAbsenceReports} from "@/server/actions/partial-absence";
export default async function Page({searchParams}:{searchParams:Promise<{view?:string}>}){
 const {view}=await searchParams;const data=await listPartialAbsenceReports(view==="review");
 return <PageWrapper title="Izin Saat Jam Kerja" description="Catat keluar sementara atau pulang lebih awal."><PartialAbsencePanel key={view} data={data} review={view==="review"&&data.canReview}/></PageWrapper>;
}
