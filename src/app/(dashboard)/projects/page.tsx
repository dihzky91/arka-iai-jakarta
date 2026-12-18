import type { Metadata } from "next";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { getCurrentUserAccess, requireCapability } from "@/server/actions/auth";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { ProjectManager } from "@/components/projects/ProjectManager";
import {
  listLabels,
  listProjectEventOptions,
  listProjects,
} from "@/server/actions/projects";

export const metadata: Metadata = {
  title: "Projects | ARKA",
};

export default async function Page() {
  const session = await requireCapability("projects:view").catch((error: unknown) => {
    if (error instanceof Error && error.message === "Forbidden") return null;
    throw error;
  });
  if (!session) return <AccessDenied />;
  const access = await getCurrentUserAccess();
  const canCreate = Boolean(access?.isSuperAdmin || access?.capabilities.includes("projects:create"));
  const canSyncSemnas = Boolean(access?.isSuperAdmin || access?.role === "admin");
  const [projectList, labels, eventOptions] = await Promise.all([
    listProjects(),
    listLabels(),
    canCreate ? listProjectEventOptions() : Promise.resolve([]),
  ]);

  return (
    <PageWrapper
      title="Projects"
      description="Ruang kolaborasi untuk perencanaan kegiatan, diskusi, file, dan anggota tim."
    >
      <ProjectManager
        initialProjectList={projectList}
        labels={labels}
        eventOptions={eventOptions}
        canCreate={canCreate}
        canSyncSemnas={canSyncSemnas}
      />
    </PageWrapper>
  );
}
