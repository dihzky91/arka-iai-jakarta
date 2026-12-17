import { CoursePauseNotice } from "@/components/jadwal-otomatis/CoursePauseNotice";
import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { CatatanWeekendView } from "@/components/jadwal-ujian/CatatanWeekendView";
import { getWeekendBriefingWorkspace } from "@/server/actions/jadwal-ujian/catatanWeekend";
import { addDaysToIsoDate } from "@/lib/utils";
import { isIsoDate, jakartaToday, logbookPage } from "@/lib/jadwal-ujian/logbook-period";

import { canViewCourseLogbook } from "@/server/actions/auth";
import { AccessDenied } from "@/components/layout/AccessDenied";

export const metadata: Metadata = { title: "Logbook Kursus | ARKA" };

export default async function Page({ searchParams }: {
  searchParams: Promise<{ weekend?: string; period?: string; date?: string; carry?: string; archive?: string }>;
}) {
  if (!await canViewCourseLogbook()) return <AccessDenied />;
  const { weekend, period, date, carry, archive } = await searchParams;
  const today = jakartaToday();
  const day = new Date(today + "T00:00:00Z").getUTCDay();
  const type = weekend !== undefined ? "weekend" : period === "weekdays" || period === "weekend" ? period : day >= 1 && day <= 5 ? "weekdays" : "weekend";
  const requestedDate = weekend ?? date;
  const initialData = await getWeekendBriefingWorkspace(
    requestedDate && isIsoDate(requestedDate) ? requestedDate : undefined,
    type, logbookPage(carry), logbookPage(archive),
  );
  return (
    <PageWrapper title="Logbook Kursus" description="Catatan koordinasi, jadwal kelas, dan tindak lanjut operasional tim kursus.">
      <CoursePauseNotice from={initialData.weekendStartDate} to={addDaysToIsoDate(initialData.weekendStartDate,type==="weekdays"?4:1)}/>
      <CatatanWeekendView key={`${type}:${initialData.weekendStartDate}`} initialData={initialData} />
    </PageWrapper>
  );
}
