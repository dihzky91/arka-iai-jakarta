import { notFound } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { TemplateEditor } from "@/components/penilaian/TemplateEditor";
import {
  getPerformanceTemplate,
  listPerformanceSubjects,
  listPerformanceTemplates,
} from "@/server/actions/performance";
import { hasPerformanceAccess } from "@/server/lib/performance/access";

export const dynamic = "force-dynamic";

export default async function TemplateEditPage({ params }: { params: Promise<{ subjectId: string }> }) {
  if (!(await hasPerformanceAccess("edit"))) notFound();
  const { subjectId } = await params;
  const [subjects, templates] = await Promise.all([listPerformanceSubjects(), listPerformanceTemplates()]);
  if (!subjects.ok || !templates.ok) notFound();
  const subject = subjects.data.find((row) => row.id === subjectId);
  if (!subject) notFound();

  const own = templates.data.filter((template) => template.subjectUserId === subjectId);
  const draft = own.find((template) => template.status === "draft");
  const source = draft ?? own.find((template) => template.status === "active");
  const detail = source ? await getPerformanceTemplate(source.id) : null;

  return (
    <PageWrapper
      title={subject.nama}
      description={draft ? `Draf versi ${draft.versi}` : source ? `Menyunting dari versi aktif ${source.versi}` : "Template baru"}
      backHref="/penilaian/template"
    >
      <TemplateEditor
        key={`${source?.id ?? 0}-${source?.updatedAt.getTime() ?? 0}-${source?.status ?? ""}`}
        subjectUserId={subject.id}
        draftId={draft?.id ?? null}
        initialItems={detail?.ok ? detail.data.items : []}
      />
    </PageWrapper>
  );
}
