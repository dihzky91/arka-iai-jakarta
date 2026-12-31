import Link from "next/link";
import { notFound } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { AssessmentRecap } from "@/components/penilaian/AssessmentRecap";
import { PeriodPanel } from "@/components/penilaian/PeriodPanel";
import { StatusMonitor } from "@/components/penilaian/StatusMonitor";
import { Button } from "@/components/ui/button";
import { PERAN_LABEL } from "@/lib/performance/labels";
import { db } from "@/server/db";
import { getPerformanceActor } from "@/server/lib/performance/access";
import { canMonitorPerformance, getPerformanceMonitor } from "@/server/lib/performance/monitor";
import { getOverview } from "@/server/lib/performance/service";

export const dynamic = "force-dynamic";

export default async function PenilaianPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  const { periode } = await searchParams;
  const actor = await getPerformanceActor();
  if (!actor) {
    if (!(await canMonitorPerformance())) notFound();
    return <StatusMonitor {...await getPerformanceMonitor(periode)} />;
  }
  const { periods, selected, startable, rows } = await getOverview(db, actor, periode);

  return (
    <PageWrapper
      title="Penilaian Kinerja"
      description={`Rahasia. Anda masuk sebagai ${PERAN_LABEL[actor.peran]}.`}
      action={
        <>
          {actor.peran !== "pemantau" && (
            <Button asChild variant="outline"><Link href="/penilaian/rekap" prefetch={false}>Rekap Triwulan</Link></Button>
          )}
          <Button asChild variant="outline"><Link href="/penilaian/akses" prefetch={false}>Akses Penilaian</Link></Button>
          {actor.peran !== "pemantau" && (
            <Button asChild variant="outline"><Link href="/penilaian/template" prefetch={false}>Template dan bobot</Link></Button>
          )}
        </>
      }
    >
      <PeriodPanel
        key={selected?.id ?? "kosong"}
        periods={periods}
        selected={selected}
        subjects={startable}
        canCreateAssessment={actor.peran === "penilai"}
        canManagePeriod={actor.peran !== "pemantau"}
      />
      <AssessmentRecap key={`rekap-${selected?.id ?? "kosong"}`} rows={rows} peran={actor.peran} />
    </PageWrapper>
  );
}
