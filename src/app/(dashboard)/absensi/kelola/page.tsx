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
import { addDaysToIsoDate, getTodayIsoInJakarta } from "@/lib/utils";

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

  const [shifts, locations, groups, holidays, eligibleUsers, approverCandidates] =
    await Promise.all([
      listAttendanceShifts(),
      listAttendanceLocations(),
      listAttendanceGroups(),
      listAttendanceHolidayOverview(),
      listAttendanceEligibleUsers(),
      listAttendanceCorrectionApprovers(),
    ]);

  const tomorrowIso = addDaysToIsoDate(getTodayIsoInJakarta(), 1);

  return (
    <PageWrapper
      title="Kelola Absensi"
      description="Atur master shift, lokasi GPS, grup & versi jadwal, roster pegawai, serta kalender libur."
      backHref="/absensi"
    >
      <AttendanceManagement
        initialShifts={shifts}
        initialLocations={locations}
        initialGroups={groups}
        initialHolidays={holidays}
        eligibleUsers={eligibleUsers}
        approverCandidates={approverCandidates}
        defaultEffectiveFrom={tomorrowIso}
      />
    </PageWrapper>
  );
}
