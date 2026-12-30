import Link from "next/link";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { periodLabel, STATUS_LABEL } from "@/lib/performance/labels";
import type { getPerformanceMonitor } from "@/server/lib/performance/monitor";

export function StatusMonitor({ periods, selected, rows }: Awaited<ReturnType<typeof getPerformanceMonitor>>) {
  return (
    <PageWrapper title="Penilaian Kinerja" description="Pemantauan status. Nilai dan catatan hanya dapat dilihat pemegang akses penilaian."
      action={<Button asChild variant="outline"><Link href="/penilaian/akses">Akses Penilaian</Link></Button>}>
      {periods.length > 0 && (
        <nav aria-label="Periode" className="flex flex-wrap gap-2">
          {periods.map((period) => (
            <Button key={period.id} asChild size="sm" variant={period.id === selected?.id ? "default" : "outline"}>
              <Link href={`/penilaian?periode=${period.id}`} aria-current={period.id === selected?.id ? "page" : undefined}>
                {periodLabel(period)}{period.status === "closed" ? " (ditutup)" : ""}
              </Link>
            </Button>
          ))}
        </nav>
      )}
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr><th className="p-3">Pegawai</th><th className="p-3">Status</th></tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="border-t">
                <td className="p-3">{row.subjectNama}</td>
                <td className="p-3"><Badge variant="outline">{STATUS_LABEL[row.status]}</Badge></td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td className="p-6 text-center text-muted-foreground" colSpan={2}>
                {selected ? "Belum ada penilaian pada periode ini." : "Belum ada periode penilaian."}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </PageWrapper>
  );
}
