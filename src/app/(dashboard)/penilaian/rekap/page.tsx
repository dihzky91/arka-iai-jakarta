import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { QuarterRecap } from "@/components/penilaian/QuarterRecap";
import { db } from "@/server/db";
import { getPerformanceActor, type PerformanceActor } from "@/server/lib/performance/access";
import { getQuarterRecap } from "@/server/lib/performance/service";

export const dynamic = "force-dynamic";

async function Recap({ actor, periode }: { actor: PerformanceActor; periode?: string }) {
  return <QuarterRecap {...await getQuarterRecap(db, actor, periode)} />;
}

export default async function RekapTriwulanPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  // Hanya penilai, reviewer, dan mengetahui; Pemantau dan super admin tidak.
  const actor = await getPerformanceActor("edit");
  if (!actor) notFound();
  const { periode } = await searchParams;
  return (
    <PageWrapper title="Rekap Triwulan" description="Hanya untuk penilai, reviewer, dan mengetahui. Hanya penilaian yang sudah disahkan yang dihitung." backHref="/penilaian">
      {/* `key` membuat pindah triwulan langsung berganti tampilan, tidak menunggu di halaman lama. */}
      <Suspense key={periode ?? ""} fallback={<p role="status" className="p-6 text-center text-sm text-muted-foreground">Memuat rekap…</p>}>
        <Recap actor={actor} periode={periode} />
      </Suspense>
    </PageWrapper>
  );
}
