import { notFound } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { AssessmentForm } from "@/components/penilaian/AssessmentForm";
import { Button } from "@/components/ui/button";
import { AKSI_LABEL, periodLabel, STATUS_LABEL } from "@/lib/performance/labels";
import { formatWaktu, initialScores, signatures } from "@/lib/performance/view";
import { getPerformanceAssessment, getPerformanceRole } from "@/server/actions/performance";
import { hasPerformanceAccess } from "@/server/lib/performance/access";

export const dynamic = "force-dynamic";

export default async function PenilaianDetailPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await hasPerformanceAccess())) notFound();
  const { id } = await params;
  const [role, result] = await Promise.all([getPerformanceRole(), getPerformanceAssessment(id)]);
  if (!role.ok || !result.ok) notFound();
  const data = result.data;

  return (
    <PageWrapper
      title={data.subjectNama}
      description={[data.subjectJabatan ?? "Jabatan belum diisi", data.subjectDivisi, periodLabel(data.period), STATUS_LABEL[data.status]].filter(Boolean).join(" · ")}
      backHref={`/penilaian?periode=${data.periodId}`}
      action={role.data !== "pemantau" && (["pdf", "xlsx"] as const).map((format) => (
        <Button key={format} asChild variant="outline">
          <a href={`/api/penilaian/${data.id}/${format}`}>Unduh {format.toUpperCase()}</a>
        </Button>
      ))}
    >
      {data.alasanKembali && data.status === "draft" && (
        <p className="rounded-xl border border-destructive/40 p-3 text-sm">Dikembalikan reviewer: {data.alasanKembali}</p>
      )}
      <AssessmentForm
        key={data.revision}
        id={data.id}
        revision={data.revision}
        status={data.status}
        peran={role.data}
        catatan={data.catatan}
        items={data.items}
        nilaiAwal={initialScores(data.events)}
      />
      <section className="grid gap-3 sm:grid-cols-3">
        {signatures(data).map((signature) => (
          <div key={signature.peran} className="rounded-xl border p-4 text-sm">
            <p className="font-semibold">{signature.peran}</p>
            <p>{signature.nama ?? "Belum"}</p>
            {signature.waktu && <p className="text-muted-foreground">Ditandatangani digital {signature.waktu}</p>}
          </div>
        ))}
      </section>
      <section className="space-y-2">
        <h2 className="text-base font-semibold">Riwayat</h2>
        <ul className="space-y-1 text-sm">
          {data.events.map((event) => {
            const detail = event.detail as { alasan?: string; changes?: unknown[] } | null;
            return (
              <li key={event.id}>
                <span className="text-muted-foreground">{formatWaktu(event.createdAt)}</span>{" "}
                {event.actorNama}: {AKSI_LABEL[event.aksi] ?? event.aksi}
                {detail?.changes ? ` (${detail.changes.length} kriteria berubah)` : ""}
                {detail?.alasan ? `. Alasan: ${detail.alasan}` : ""}
              </li>
            );
          })}
        </ul>
      </section>
    </PageWrapper>
  );
}
