import { redirect } from "next/navigation";
import { getAttendanceAccess } from "@/server/actions/auth";
import { getMonthRangeInJakarta } from "@/lib/utils";
import { PageWrapper } from "@/components/layout/PageWrapper";
import Report from "./Report";

export default async function Page() {
  const a = await getAttendanceAccess();
  if (!a?.isActive || !(a.canViewAbsensi || a.canViewAllAttendanceReport)) redirect("/absensi");
  return (
    <PageWrapper title="Laporan Absensi" description="Rekap efektif berdasarkan tanggal kerja WIB.">
      <Report mine={a.canViewAbsensi} all={a.canViewAllAttendanceReport}
        locationAll={a.canViewOtherAttendanceLocation} exportLocation={a.export_location}
        matrix={a.view_matrix} anomaly={a.view_anomaly}
        exportMine={a.export_self} exportAll={a.export_all} period={getMonthRangeInJakarta()} />
    </PageWrapper>
  );
}
