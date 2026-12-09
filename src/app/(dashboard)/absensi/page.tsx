import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { AbsensiManager } from "@/components/absensi/AbsensiManager";
import { getAttendanceAccess, requireSession } from "@/server/actions/auth";
import { getTodayClockStatus } from "@/server/actions/absensi-clock";

export const metadata: Metadata = {
  title: "Absensi Karyawan | ARKA",
};

export default async function Page() {
  const [session, access, clockStatus] = await Promise.all([
    requireSession(),
    getAttendanceAccess(),
    getTodayClockStatus(),
  ]);

  return (
    <PageWrapper
      title="Absensi Karyawan"
      description="Clock In/Out harian dan rekap kehadiran karyawan."
    >
      <AbsensiManager
        currentUserId={session.user.id}
        initialClockStatus={clockStatus}
        canManageConfig={Boolean(access?.canManageLegacyAbsensiConfig)}
        canManageAttendanceGroups={Boolean(access?.canManageAttendanceGroups)}
        canViewAllReport={Boolean(access?.canViewAllAttendanceReport)}
      />
    </PageWrapper>
  );
}
