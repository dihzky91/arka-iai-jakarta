import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { AttendanceManagement } from "@/components/absensi/AttendanceManagement";
import { getAttendanceAccess } from "@/server/actions/auth";
import {
  listAttendanceCorrectionApprovers,
  listAttendanceEligibleUsers,
  listAttendanceGroups,
  listAttendanceHolidayOverview,
  listAttendanceLocations,
  listAttendanceShifts,
} from "@/server/actions/attendance-management";
import { getTodayIsoInJakarta } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Kelola Absensi | ARKA",
};

export default async function KelolaAbsensiPage() {
  const access = await getAttendanceAccess();
  if (!access) {
    redirect("/login?redirect=%2Fabsensi%2Fkelola");
  }
  if (!access.isActive || !access.canManageAttendanceGroups) {
    redirect("/absensi");
  }

  const [
    shifts,
    locations,
    groups,
    holidays,
    eligibleUsers,
    approverCandidates,
  ] = await Promise.all([
    listAttendanceShifts(),
    listAttendanceLocations(),
    listAttendanceGroups(),
    listAttendanceHolidayOverview(),
    listAttendanceEligibleUsers(),
    listAttendanceCorrectionApprovers(),
  ]);

  return (
    <PageWrapper
      title="Kelola Absensi"
      description="Atur jadwal kerja per grup, anggota grup, pengecualian individu, lokasi GPS, dan libur."
      backHref="/absensi"
    >
      <AttendanceManagement
        initialShifts={shifts}
        initialLocations={locations}
        initialGroups={groups}
        initialHolidays={holidays}
        eligibleUsers={eligibleUsers}
        approverCandidates={approverCandidates}
        today={getTodayIsoInJakarta()}
      />
    </PageWrapper>
  );
}
