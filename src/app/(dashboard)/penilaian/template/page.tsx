import Link from "next/link";
import { notFound } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/button";
import { listPerformanceSubjects, listPerformanceTemplates } from "@/server/actions/performance";
import { hasPerformanceAccess } from "@/server/lib/performance/access";

export const dynamic = "force-dynamic";

export default async function TemplateListPage() {
  if (!(await hasPerformanceAccess("edit"))) notFound();
  const [subjects, templates] = await Promise.all([listPerformanceSubjects(), listPerformanceTemplates()]);
  if (!subjects.ok || !templates.ok) notFound();

  return (
    <PageWrapper title="Template dan Bobot" description="Satu template per pegawai. Versi aktif tidak berubah; suntingan menjadi versi baru." backHref="/penilaian">
      <ul className="divide-y rounded-xl border">
        {subjects.data.map((subject) => {
          const own = templates.data.filter((template) => template.subjectUserId === subject.id);
          const active = own.find((template) => template.status === "active");
          const draft = own.find((template) => template.status === "draft");
          return (
            <li key={subject.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <div>
                <p className="font-medium">{subject.nama}</p>
                <p className="text-muted-foreground">
                  {active ? `Aktif versi ${active.versi}` : "Belum ada versi aktif"}
                  {draft ? ` · Draf versi ${draft.versi} belum diaktifkan` : ""}
                </p>
              </div>
              <Button asChild size="sm" variant="outline"><Link href={`/penilaian/template/${subject.id}`}>Sunting</Link></Button>
            </li>
          );
        })}
      </ul>
    </PageWrapper>
  );
}
