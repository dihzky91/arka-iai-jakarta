import Link from "next/link";
import { notFound } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { PeriodPanel } from "@/components/penilaian/PeriodPanel";
import { StatusMonitor } from "@/components/penilaian/StatusMonitor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PERAN_LABEL, STATUS_LABEL } from "@/lib/performance/labels";
import {
  getPerformanceRole,
  listPerformanceAssessments,
  listPerformancePeriods,
  listPerformanceSubjects,
  listPerformanceTemplates,
} from "@/server/actions/performance";
import { hasPerformanceAccess } from "@/server/lib/performance/access";
import { canMonitorPerformance, getPerformanceMonitor } from "@/server/lib/performance/monitor";

export const dynamic = "force-dynamic";

export default async function PenilaianPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  const { periode } = await searchParams;
  if (!(await hasPerformanceAccess())) {
    if (!(await canMonitorPerformance())) notFound();
    return <StatusMonitor {...await getPerformanceMonitor(periode)} />;
  }
  const [role, periods, subjects, templates] = await Promise.all([
    getPerformanceRole(),
    listPerformancePeriods(),
    listPerformanceSubjects(),
    listPerformanceTemplates(),
  ]);
  if (!role.ok || !periods.ok || !subjects.ok || !templates.ok) notFound();
  const withTemplate = new Set(templates.data.filter((row) => row.status === "active").map((row) => row.subjectUserId));

  const selected = periods.data.find((row) => String(row.id) === periode) ?? periods.data[0] ?? null;
  const assessments = selected ? await listPerformanceAssessments(selected.id) : null;
  const rows = assessments?.ok ? assessments.data : [];
  const assessed = new Set(rows.map((row) => row.subjectUserId));

  return (
    <PageWrapper
      title="Penilaian Kinerja"
      description={`Rahasia. Anda masuk sebagai ${PERAN_LABEL[role.data]}.`}
      action={
        <>
          <Button asChild variant="outline"><Link href="/penilaian/akses">Akses Penilaian</Link></Button>
          {role.data !== "pemantau" && <Button asChild variant="outline"><Link href="/penilaian/template">Template dan bobot</Link></Button>}
        </>
      }
    >
      <PeriodPanel
        key={selected?.id ?? "kosong"}
        periods={periods.data}
        selected={selected}
        subjects={subjects.data.filter((subject) => withTemplate.has(subject.id) && !assessed.has(subject.id))}
        canCreateAssessment={role.data === "penilai"}
        canManagePeriod={role.data !== "pemantau"}
      />
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="p-3">Pegawai</th>
              <th className="p-3">Status</th>
              <th className="p-3">Total tugas</th>
              <th className="p-3">Total perilaku</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t">
                <td className="p-3">{row.subjectNama}</td>
                <td className="p-3"><Badge variant="outline">{STATUS_LABEL[row.status]}</Badge></td>
                <td className="p-3">{row.totalTugas ?? "-"}</td>
                <td className="p-3">{row.totalPerilaku ?? "-"}</td>
                <td className="p-3 text-right"><Button asChild size="sm" variant="outline"><Link href={`/penilaian/${row.id}`}>Buka</Link></Button></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className="p-6 text-center text-muted-foreground" colSpan={5}>Belum ada penilaian pada periode ini.</td></tr>}
          </tbody>
        </table>
      </div>
    </PageWrapper>
  );
}
