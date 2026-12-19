import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { ProjectDetail } from "@/components/projects/ProjectDetail";
import { isProjectAdmin } from "@/server/lib/project-visibility";
import { isForbiddenError } from "@/lib/forbidden-error";
import { getCurrentUserAccess, requireSession } from "@/server/actions/auth";
import {
  getBrevetSummaryByProject,
  getHonorariumSummaryByProject,
  getInvoicesByProject,
  getProjectById,
  getProjectCertificateInfo,
  getProjectFinancialSummary,
  getProjectMembers,
  getProjectTimesheetSummary,
  listComments,
  listProjectActivity,
  listProjectBudgetItems,
  listProjectExpenses,
  listProjectFiles,
  listProjectNotes,
  listProjectSpeakers,
  listProjectTasks,
  listProjectMilestones,
  listProjectTimesheets,
} from "@/server/actions/projects";
import { getPplSummaryByProject } from "@/server/actions/ppl-evaluasi/project-sync";

export const metadata: Metadata = {
  title: "Detail Project | ARKA",
};

const EMPTY_TIMESHEET_SUMMARY = {
  totalMinutes: 0,
  activeTimer: null,
  byUser: [],
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  const { tab } = await searchParams;
  const activeTab = tab ?? "overview";

  let loaded: [
    Awaited<ReturnType<typeof getProjectById>>,
    Awaited<ReturnType<typeof requireSession>>,
    Awaited<ReturnType<typeof getCurrentUserAccess>>,
  ];
  try {
    loaded = await Promise.all([getProjectById(id), requireSession(), getCurrentUserAccess()]);
  } catch (error) {
    // Bukan anggota/admin: tampilkan Akses Ditolak, tanpa membocorkan data project.
    if (isForbiddenError(error)) return <AccessDenied />;
    throw error;
  }
  const [project, session, access] = loaded;
  // CP-09C: server action duplicateProject mensyaratkan projects:create; sembunyikan menu jika tak berhak.
  const canDuplicate = Boolean((access && isProjectAdmin(access)) || access?.capabilities.includes("projects:create"));
  if (!project) notFound();

  const initialLoadedTabs: string[] = ["overview", "members", "activity"];
  if (["tasks", "notes", "comments", "files", "admin"].includes(activeTab)) {
    initialLoadedTabs.push(activeTab);
  }

  const [
    members,
    activity,
    tasks,
    speakers,
    financialSummary,
    brevetSummary,
    honorariumSummary,
    invoiceKuitansiSummary,
    certificateInfo,
    pplSummary,
    milestones,
    notes,
    comments,
    files,
    budgetItems,
    expenses,
    timesheets,
    timesheetSummary,
  ] = await Promise.all([
    getProjectMembers(id),
    listProjectActivity(id),
    listProjectTasks(id),
    listProjectSpeakers(id),
    getProjectFinancialSummary(id),
    project.kelasUjianId ? getBrevetSummaryByProject(id) : Promise.resolve(null),
    getHonorariumSummaryByProject(id).catch(() => null),
    getInvoicesByProject(id),
    getProjectCertificateInfo(id).catch(() => null),
    getPplSummaryByProject(id).catch(() => null),
    // Lazy-loaded tab datasets: only fetched during SSR when that tab is directly opened
    activeTab === "tasks" ? listProjectMilestones(id) : Promise.resolve([]),
    activeTab === "notes" ? listProjectNotes(id) : Promise.resolve([]),
    activeTab === "comments" ? listComments(id) : Promise.resolve([]),
    activeTab === "files" ? listProjectFiles(id) : Promise.resolve([]),
    activeTab === "admin" ? listProjectBudgetItems(id) : Promise.resolve([]),
    activeTab === "admin" ? listProjectExpenses(id) : Promise.resolve([]),
    activeTab === "admin" ? listProjectTimesheets(id) : Promise.resolve([]),
    activeTab === "admin"
      ? getProjectTimesheetSummary(id)
      : Promise.resolve(EMPTY_TIMESHEET_SUMMARY),
  ]);

  return (
    <ProjectDetail
      project={project}
      currentUserId={session.user.id}
      canDuplicate={canDuplicate}
      initialMembers={members}
      initialComments={comments}
      initialFiles={files}
      initialActivity={activity}
      initialTasks={tasks}
      initialMilestones={milestones}
      initialNotes={notes}
      initialSpeakers={speakers}
      initialBudgetItems={budgetItems}
      initialExpenses={expenses}
      initialFinancialSummary={financialSummary}
      initialTimesheets={timesheets}
      initialTimesheetSummary={timesheetSummary}
      initialBrevetSummary={brevetSummary}
      initialHonorariumSummary={honorariumSummary}
      initialInvoiceKuitansiSummary={invoiceKuitansiSummary}
      initialCertificateInfo={certificateInfo}
      initialPplSummary={pplSummary}
      initialLoadedTabs={initialLoadedTabs}
      defaultTab={activeTab}
    />
  );
}
