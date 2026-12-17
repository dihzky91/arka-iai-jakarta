import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { AbsensiManager } from "@/components/absensi/AbsensiManager";
import { getAttendanceAccess, requireSession } from "@/server/actions/auth";
import { getTodayClockStatus } from "@/server/actions/absensi-clock";
import { userHasExplicitCapability } from "@/server/lib/user-capabilities";

export const metadata: Metadata = {
  title: "Absensi Karyawan | ARKA",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const [session, access, clockStatus, params] = await Promise.all([
    requireSession(),
    getAttendanceAccess(),
    getTodayClockStatus(),
    searchParams,
  ]);

  const [canRequestCorrection, canApproveCorrection, canManageCorrection, canReviewAbsence] =
    await Promise.all([
      userHasExplicitCapability(
        session.user.id,
        "absensi:correction_request",
      ),
      userHasExplicitCapability(
        session.user.id,
        "absensi:correction_approve",
      ),
      userHasExplicitCapability(session.user.id, "absensi:manage"),
      userHasExplicitCapability(session.user.id, "absensi:absence_review"),
    ]);

  return (
    <PageWrapper
      title="Absensi Karyawan"
      description="Clock In/Out harian dan rekap kehadiran karyawan."
    >
      <AbsensiManager
        key={`${session.user.id}:${access?.canViewAllAttendanceReport}:${access?.canViewOtherAttendanceLocation}`}
        currentUserId={session.user.id}
        canReadReports={Boolean(access?.isActive && (access.canViewAbsensi || access.canViewAllAttendanceReport))}
        initialClockStatus={clockStatus}
        initialWorkDate={params.date ?? null}
        canManageConfig={Boolean(access?.canManageLegacyAbsensiConfig)}
        canManageAttendanceGroups={Boolean(access?.canManageAttendanceGroups)}
        canViewAllReport={Boolean(access?.canViewAllAttendanceReport)}
        canViewOtherLocation={Boolean(access?.canViewOtherAttendanceLocation)}
        canRequestCorrection={canRequestCorrection}
        canApproveCorrection={canApproveCorrection}
        canManageCorrection={canManageCorrection}
        canReviewAbsence={canReviewAbsence}
      />
    </PageWrapper>
  );
}
