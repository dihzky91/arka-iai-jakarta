import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { AbsensiManager } from "@/components/absensi/AbsensiManager";
import { getCurrentUserAccess, requireSession } from "@/server/actions/auth";
import { getTodayClockStatus } from "@/server/actions/absensi-clock";

export const metadata: Metadata = {
  title: "Absensi Karyawan | ARKA",
};

export default async function Page() {
  const [session, access, clockStatus] = await Promise.all([
    requireSession(),
    getCurrentUserAccess(),
    getTodayClockStatus(),
  ]);

  const canManageConfig = Boolean(
    access?.isSuperAdmin ||
      access?.capabilities.includes("absensi:manage") ||
      access?.capabilities.includes("absensi:sync"),
  );

  return (
    <PageWrapper
      title="Absensi Karyawan"
      description="Clock In/Out harian dan rekap kehadiran karyawan."
    >
      <AbsensiManager
        currentUserId={session.user.id}
        initialClockStatus={clockStatus}
        canManageConfig={canManageConfig}
      />
    </PageWrapper>
  );
}
