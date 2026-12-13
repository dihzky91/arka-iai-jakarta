import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { AttendanceCorrectionForm } from "@/components/absensi/AttendanceCorrectionForm";
import { requireSession } from "@/server/actions/auth";
import { userHasExplicitCapability } from "@/server/lib/user-capabilities";
import { getTodayIsoInJakarta } from "@/lib/utils";
import { resolveCorrectionDateBounds } from "@/lib/attendance-correction-date";

export const metadata: Metadata = {
  title: "Ajukan Koreksi Absensi | ARKA",
};

type PageProps = {
  searchParams: Promise<{ date?: string }>;
};

export default async function Page({ searchParams }: PageProps) {
  const session = await requireSession();
  const canRequest = await userHasExplicitCapability(
    session.user.id,
    "absensi:correction_request",
  );
  if (!canRequest) {
    redirect("/absensi/koreksi");
  }

  const sp = await searchParams;
  const { initialDate, maxDate } = resolveCorrectionDateBounds(
    sp.date,
    getTodayIsoInJakarta(),
  );

  return (
    <PageWrapper
      title="Ajukan Koreksi Absensi"
      description="Ajukan perbaikan jam masuk dan/atau pulang untuk work date tertentu."
      backHref="/absensi/koreksi"
    >
      <AttendanceCorrectionForm defaultDate={initialDate} maxDate={maxDate} />
    </PageWrapper>
  );
}
