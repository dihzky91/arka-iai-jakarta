"use server";

import { and, desc, eq, sql, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import {
  projects,
  projectTimesheets,
  projectExpenses,
  projectBudgetItems,
  projectTasks,
  users,
} from "@/server/db/schema";
import { requireCapability } from "@/server/actions/auth";
import { getGlobalAccess } from "@/server/actions/_project-shared";
import { projectVisibilityCondition } from "@/server/lib/project-visibility";

// ─── Global Timesheets (lintas project) ───────────────────────────────────────

export type GlobalTimesheetRow = {
  id: string;
  projectId: string;
  projectTitle: string;
  userId: string;
  userName: string | null;
  startTime: Date;
  endTime: Date | null;
  durationMinutes: number | null;
  description: string | null;
};

export async function listGlobalTimesheets(): Promise<GlobalTimesheetRow[]> {
  const session = await requireCapability("projects:view");
  const access = await getGlobalAccess(session.user.id);

  return db
    .select({
      id: projectTimesheets.id,
      projectId: projectTimesheets.projectId,
      projectTitle: projects.title,
      userId: projectTimesheets.userId,
      userName: users.namaLengkap,
      startTime: projectTimesheets.startTime,
      endTime: projectTimesheets.endTime,
      durationMinutes: projectTimesheets.durationMinutes,
      description: projectTimesheets.description,
    })
    .from(projectTimesheets)
    .innerJoin(projects, eq(projectTimesheets.projectId, projects.id))
    .leftJoin(users, eq(projectTimesheets.userId, users.id))
    .where(
      and(
        sql`${projectTimesheets.endTime} IS NOT NULL`,
        projectVisibilityCondition(session.user.id, access.isAdmin),
      ),
    )
    .orderBy(desc(projectTimesheets.startTime))
    .limit(200);
}

export type GlobalTimesheetSummary = {
  totalMinutes: number;
  totalProjects: number;
  byUser: { userId: string; userName: string | null; totalMinutes: number }[];
  byProject: { projectId: string; projectTitle: string; totalMinutes: number }[];
};

export async function getGlobalTimesheetSummary(): Promise<GlobalTimesheetSummary> {
  const session = await requireCapability("projects:view");
  const access = await getGlobalAccess(session.user.id);

  const rows = await db
    .select({
      projectId: projectTimesheets.projectId,
      projectTitle: projects.title,
      userId: projectTimesheets.userId,
      userName: users.namaLengkap,
      durationMinutes: projectTimesheets.durationMinutes,
    })
    .from(projectTimesheets)
    .innerJoin(projects, eq(projectTimesheets.projectId, projects.id))
    .leftJoin(users, eq(projectTimesheets.userId, users.id))
    .where(
      and(
        sql`${projectTimesheets.endTime} IS NOT NULL`,
        projectVisibilityCondition(session.user.id, access.isAdmin),
      ),
    );

  const byUserMap = new Map<string, { userName: string | null; totalMinutes: number }>();
  const byProjectMap = new Map<string, { projectTitle: string; totalMinutes: number }>();
  let totalMinutes = 0;

  for (const row of rows) {
    const duration = row.durationMinutes ?? 0;
    totalMinutes += duration;

    const userEntry = byUserMap.get(row.userId) ?? { userName: row.userName, totalMinutes: 0 };
    userEntry.totalMinutes += duration;
    byUserMap.set(row.userId, userEntry);

    const projEntry = byProjectMap.get(row.projectId) ?? { projectTitle: row.projectTitle, totalMinutes: 0 };
    projEntry.totalMinutes += duration;
    byProjectMap.set(row.projectId, projEntry);
  }

  const projectIds = new Set(rows.map((r) => r.projectId));

  return {
    totalMinutes,
    totalProjects: projectIds.size,
    byUser: Array.from(byUserMap.entries())
      .map(([userId, data]) => ({ userId, ...data }))
      .sort((a, b) => b.totalMinutes - a.totalMinutes),
    byProject: Array.from(byProjectMap.entries())
      .map(([projectId, data]) => ({ projectId, ...data }))
      .sort((a, b) => b.totalMinutes - a.totalMinutes),
  };
}

// ─── Global Laporan (ringkasan keuangan lintas project) ───────────────────────

export type ProjectReportRow = {
  id: string;
  title: string;
  type: string;
  status: string;
  progress: number;
  totalBudget: number;
  totalExpenses: number;
  taskCount: number;
  taskDoneCount: number;
};

export async function getProjectsReport(): Promise<ProjectReportRow[]> {
  const session = await requireCapability("projects:view");
  const access = await getGlobalAccess(session.user.id);

  // Satu statement (sebelumnya 1 + 3 query per project / N+1). Hanya project yang
  // boleh dilihat pengguna (anggota atau admin RBAC), termasuk angka anggaran/biaya.
  const rows = await db
    .select({
      id: projects.id,
      title: projects.title,
      type: projects.type,
      status: projects.status,
      progress: projects.progress,
      totalBudget: sql<string>`(select COALESCE(SUM(b.jumlah_rencana::numeric), 0) from project_budget_items b where b.project_id = ${projects.id})`,
      totalExpenses: sql<string>`(select COALESCE(SUM(e.jumlah::numeric), 0) from project_expenses e where e.project_id = ${projects.id})`,
      taskCount: sql<string>`(select COUNT(*) from project_tasks t where t.project_id = ${projects.id})`,
      taskDoneCount: sql<string>`(select COUNT(*) from project_tasks t where t.project_id = ${projects.id} and t.status = 'done')`,
    })
    .from(projects)
    .where(
      and(
        eq(projects.isTemplate, false),
        projectVisibilityCondition(session.user.id, access.isAdmin),
      ),
    )
    .orderBy(desc(projects.updatedAt));

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    type: row.type,
    status: row.status,
    progress: row.progress ?? 0,
    totalBudget: Number(row.totalBudget ?? 0),
    totalExpenses: Number(row.totalExpenses ?? 0),
    taskCount: Number(row.taskCount ?? 0),
    taskDoneCount: Number(row.taskDoneCount ?? 0),
  }));
}

// ─── Global Kanban (semua task user) ──────────────────────────────────────────

export type GlobalTaskRow = {
  id: string;
  projectId: string;
  projectTitle: string;
  title: string;
  status: string;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  createdAt: Date;
};

export async function listMyTasks(): Promise<GlobalTaskRow[]> {
  const session = await requireCapability("projects:view");
  // G-03: tugas pada project yang aksesnya sudah dicabut tidak boleh tampil.
  const access = await getGlobalAccess(session.user.id);

  return db
    .select({
      id: projectTasks.id,
      projectId: projectTasks.projectId,
      projectTitle: projects.title,
      title: projectTasks.title,
      status: projectTasks.status,
      assigneeId: projectTasks.assigneeId,
      assigneeName: users.namaLengkap,
      dueDate: projectTasks.dueDate,
      createdAt: projectTasks.createdAt,
    })
    .from(projectTasks)
    .innerJoin(projects, eq(projectTasks.projectId, projects.id))
    .leftJoin(users, eq(projectTasks.assigneeId, users.id))
    .where(
      and(
        eq(projectTasks.assigneeId, session.user.id),
        projectVisibilityCondition(session.user.id, access.isAdmin),
      ),
    )
    .orderBy(desc(projectTasks.createdAt))
    .limit(500);
}
