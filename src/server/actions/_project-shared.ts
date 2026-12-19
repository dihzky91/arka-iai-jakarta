import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { isProjectAdmin } from "@/server/lib/project-visibility";
import { db, type DBTransaction } from "@/server/db";
import {
  notifications,
  projectActivityLog,
  projectComments,
  projectFiles,
  projectLabels,
  projectMembers,
  projects,
  projectTasks,
  projectToLabels,
  users,
  type SemnasProjectSnapshot,
} from "@/server/db/schema";
import {
  buildNotificationEventKey,
  emitNotification,
} from "@/server/lib/notifications";
import { sanitizeAnnouncementHtml } from "@/lib/html/announcementHtml";
import { getCurrentUserAccess, requireSession } from "@/server/actions/auth";
import { calculateSKP } from "@/lib/skp-calculator";
import { parseIsoDateInJakarta } from "@/lib/utils";
import {
  PROJECT_STATUSES,
  PROJECT_TYPES,
  TIPE_PELAKSANAAN,
  type ProjectMemberRole,
  type ProjectStatus,
  type ProjectType,
  type TipePelaksanaan,
} from "@/lib/project-constants";

export const uuidSchema = z.string().uuid();
export const eventIdSchema = z.coerce.number().int().positive().optional().nullable();

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD.")
  .optional()
  .nullable();

export const projectSchema = z
  .object({
    title: z.string().trim().min(1, "Judul wajib diisi.").max(255),
    type: z.enum(PROJECT_TYPES),
    description: z.string().optional().nullable(),
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    priceMember: z.coerce.number().nonnegative().optional().nullable(),
    priceNonMember: z.coerce.number().nonnegative().optional().nullable(),
    tipePelaksanaan: z.enum(TIPE_PELAKSANAAN).optional().nullable(),
    waktuMulai: z.string().optional().nullable(),
    waktuSelesai: z.string().optional().nullable(),
    lokasi: z.string().max(255).optional().nullable(),
    maxPeserta: z.coerce.number().int().positive().optional().nullable(),
    isWaitlistEnabled: z.boolean().optional().default(false),
    status: z.enum(PROJECT_STATUSES).default("not_started"),
    skpMode: z.enum(["auto", "manual"]).default("auto"),
    skp: z.coerce.number().nonnegative().optional().nullable(),
    halfDaySkp: z.enum(["2", "4"]).optional().nullable(),
    eventId: eventIdSchema,
    kelasUjianId: z.string().optional().nullable(),
    pplKegiatanId: z.coerce.number().int().positive().optional().nullable(),
    labelIds: z.array(uuidSchema).optional(),
  })
  .refine(
    (data) => !data.startDate || !data.endDate || data.endDate >= data.startDate,
    {
      message: "Tanggal selesai tidak boleh sebelum tanggal mulai.",
      path: ["endDate"],
    },
  );

export type ProjectLabelRow = {
  id: string;
  name: string;
  color: string;
  group: string | null;
};

export type ProjectMemberPreview = {
  id: string;
  namaLengkap: string | null;
  avatarUrl: string | null;
};

export type ProjectListRow = {
  id: string;
  title: string;
  type: ProjectType;
  status: ProjectStatus;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  priceMember: string | null;
  priceNonMember: string | null;
  tipePelaksanaan: TipePelaksanaan | null;
  waktuMulai: string | null;
  waktuSelesai: string | null;
  lokasi: string | null;
  maxPeserta: number | null;
  isWaitlistEnabled: boolean;
  skp: string | null;
  skpMode: string;
  halfDaySkp: string | null;
  progress: number;
  kelasUjianId: string | null;
  semnasEventId: number | null;
  semnasEventSlug: string | null;
  semnasLastSyncedAt: Date | null;
  semnasSnapshot: SemnasProjectSnapshot | null;
  isTemplate: boolean;
  templateSourceId: string | null;
  createdBy: string;
  createdByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  labels: ProjectLabelRow[];
  memberCount: number;
  memberPreviews: ProjectMemberPreview[];
  taskCount: number;
  completedTaskCount: number;
  fileCount: number;
  commentCount: number;
};

export function isAdminSession(session: Awaited<ReturnType<typeof requireSession>>) {
  const user = session.user as { role?: string; isSuperAdmin?: boolean };
  return isProjectAdmin(user);
}

export function normalizeOptionalText(value?: string | null) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function sanitizeDescription(value?: string | null) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return sanitizeAnnouncementHtml(trimmed);
}

export function numberToNumeric(value?: number | null) {
  return value == null ? null : String(value);
}

export function resolveSkp(data: z.infer<typeof projectSchema>) {
  if (data.skpMode === "manual") return numberToNumeric(data.skp);
  if (!data.startDate || !data.endDate) return null;

  const halfDay = data.halfDaySkp ? Number(data.halfDaySkp) : null;
  return String(
    calculateSKP(
      parseIsoDateInJakarta(data.startDate),
      parseIsoDateInJakarta(data.endDate),
      halfDay,
    ),
  );
}

export async function logProjectActivity(
  projectId: string,
  userId: string,
  action: string,
  description?: string,
  executor: DBTransaction | typeof db = db,
) {
  await executor
    .insert(projectActivityLog)
    .values({ projectId, userId, action, description });
}

export async function notifyProjectUser(
  input: {
    userId: string;
    type: typeof notifications.$inferInsert.type;
    title: string;
    message: string;
    entitasType?: string;
    entitasId: string;
    eventKey: string;
  },
  executor?: DBTransaction,
) {
  await emitNotification(
    {
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      entitasType: input.entitasType ?? "project",
      entitasId: input.entitasId,
      eventKey: input.eventKey,
    },
    executor,
  );
}

export { buildNotificationEventKey };

export async function getGlobalAccess(userId: string) {
  const [row] = await db
    .select({ role: users.role, isSuperAdmin: users.isSuperAdmin })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return {
    role: row?.role ?? null,
    isAdmin: isProjectAdmin(row),
  };
}

export async function getProjectRole(projectId: string, userId: string) {
  const [member] = await db
    .select({ role: projectMembers.role })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
    .limit(1);

  return (member?.role as ProjectMemberRole | undefined) ?? null;
}

export async function requireProjectMember(projectId: string) {
  const session = await requireSession();
  const access = await getGlobalAccess(session.user.id);
  if (access.isAdmin) return { session, role: "admin" as const };

  const role = await getProjectRole(projectId, session.user.id);
  if (!role) throw new Error("Forbidden");
  return { session, role };
}

/**
 * Akses BACA project (kebijakan PO, menggantikan D-1 awal): admin, anggota, atau siapa pun yang
 * memegang `projects:view` boleh membaca project (hanya baca). Pemegang `projects:view` non-anggota
 * mendapat peran "viewer" dan tetap DITOLAK pada aksi tulis, karena aksi tulis memakai
 * requireProjectMember/requireProjectRole.
 */
export async function requireProjectViewer(projectId: string) {
  const session = await requireSession();
  const access = await getGlobalAccess(session.user.id);
  if (access.isAdmin) return { session, role: "admin" as const };

  const role = await getProjectRole(projectId, session.user.id);
  if (role) return { session, role };

  const current = await getCurrentUserAccess();
  if (current?.capabilities.includes("projects:view")) return { session, role: "viewer" as const };
  throw new Error("Forbidden");
}

export async function requireProjectRole(projectId: string, allowed: ProjectMemberRole[]) {
  const result = await requireProjectMember(projectId);
  if (result.role === "admin") return result;
  if (!allowed.includes(result.role)) throw new Error("Forbidden");
  return result;
}

export async function requireProjectWriter(projectId: string) {
  return requireProjectRole(projectId, ["owner", "manager"]);
}

export function canWrite(role: ProjectMemberRole | "admin") {
  return role === "admin" || role === "owner" || role === "manager";
}

export async function attachProjectMeta<T extends { id: string }>(
  rows: T[],
): Promise<
  Array<
    T &
      Pick<
        ProjectListRow,
        | "labels"
        | "memberCount"
        | "memberPreviews"
        | "taskCount"
        | "completedTaskCount"
        | "fileCount"
        | "commentCount"
      >
  >
> {
  if (rows.length === 0) return [];
  const projectIds = rows.map((row) => row.id);

  const [labelRows, memberRows, taskCounts, fileCounts, commentCounts] = await Promise.all([
    db
      .select({
        projectId: projectToLabels.projectId,
        id: projectLabels.id,
        name: projectLabels.name,
        color: projectLabels.color,
        group: projectLabels.group,
      })
      .from(projectToLabels)
      .innerJoin(projectLabels, eq(projectToLabels.labelId, projectLabels.id))
      .where(inArray(projectToLabels.projectId, projectIds))
      .orderBy(asc(projectLabels.name)),
    db
      .select({
        projectId: projectMembers.projectId,
        id: users.id,
        namaLengkap: users.namaLengkap,
        avatarUrl: users.avatarUrl,
      })
      .from(projectMembers)
      .innerJoin(users, eq(projectMembers.userId, users.id))
      .where(inArray(projectMembers.projectId, projectIds))
      .orderBy(asc(projectMembers.addedAt)),
    db
      .select({
        projectId: projectTasks.projectId,
        total: count(),
        completed: sql<number>`count(*) filter (where ${projectTasks.status} = 'done')`,
      })
      .from(projectTasks)
      .where(inArray(projectTasks.projectId, projectIds))
      .groupBy(projectTasks.projectId),
    db
      .select({ projectId: projectFiles.projectId, total: count() })
      .from(projectFiles)
      .where(inArray(projectFiles.projectId, projectIds))
      .groupBy(projectFiles.projectId),
    db
      .select({ projectId: projectComments.projectId, total: count() })
      .from(projectComments)
      .where(inArray(projectComments.projectId, projectIds))
      .groupBy(projectComments.projectId),
  ]);

  const membersByProject = new Map<string, ProjectMemberPreview[]>();
  for (const m of memberRows) {
    const list = membersByProject.get(m.projectId) ?? [];
    list.push({ id: m.id, namaLengkap: m.namaLengkap, avatarUrl: m.avatarUrl });
    membersByProject.set(m.projectId, list);
  }

  const taskMap = new Map(
    taskCounts.map((t) => [
      t.projectId,
      { total: Number(t.total) || 0, completed: Number(t.completed) || 0 },
    ]),
  );

  return rows.map((row) => {
    const members = membersByProject.get(row.id) ?? [];
    const tasks = taskMap.get(row.id) ?? { total: 0, completed: 0 };
    return {
      ...row,
      labels: labelRows
        .filter((label) => label.projectId === row.id)
        .map(({ projectId: _projectId, ...label }) => label),
      memberCount: members.length,
      memberPreviews: members.slice(0, 4),
      taskCount: tasks.total,
      completedTaskCount: tasks.completed,
      fileCount: Number(fileCounts.find((item) => item.projectId === row.id)?.total) || 0,
      commentCount: Number(commentCounts.find((item) => item.projectId === row.id)?.total) || 0,
    };
  });
}

export function mapProjectBase(row: {
  id: string;
  title: string;
  type: string;
  status: string;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  priceMember: string | null;
  priceNonMember: string | null;
  tipePelaksanaan: string | null;
  waktuMulai: string | null;
  waktuSelesai: string | null;
  lokasi: string | null;
  maxPeserta: number | null;
  isWaitlistEnabled: boolean;
  skp: string | null;
  skpMode: string;
  halfDaySkp: string | null;
  progress: number;
  kelasUjianId: string | null;
  semnasEventId?: number | null;
  semnasEventSlug?: string | null;
  semnasLastSyncedAt?: Date | null;
  semnasSnapshot?: SemnasProjectSnapshot | null;
  isTemplate: boolean;
  templateSourceId: string | null;
  createdBy: string;
  createdByName: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    ...row,
    type: row.type as ProjectType,
    status: row.status as ProjectStatus,
    tipePelaksanaan: row.tipePelaksanaan as TipePelaksanaan | null,
    kelasUjianId: row.kelasUjianId,
    semnasEventId: row.semnasEventId ?? null,
    semnasEventSlug: row.semnasEventSlug ?? null,
    semnasLastSyncedAt: row.semnasLastSyncedAt ?? null,
    semnasSnapshot: row.semnasSnapshot ?? null,
    isTemplate: row.isTemplate,
    templateSourceId: row.templateSourceId,
  };
}

export async function assertKelasUjianUnique(kelasUjianId: string, excludeProjectId?: string) {
  const [existing] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.kelasUjianId, kelasUjianId))
    .limit(1);
  if (existing && existing.id !== excludeProjectId) {
    return "Kelas ujian ini sudah terhubung ke project lain.";
  }
  return null;
}

export async function assertPplKegiatanUnique(pplKegiatanId: number, excludeProjectId?: string) {
  const [existing] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.pplKegiatanId, pplKegiatanId))
    .limit(1);
  if (existing && existing.id !== excludeProjectId) {
    return "Kegiatan PPL ini sudah terhubung ke project lain.";
  }
  return null;
}

export function normalizeError(err: unknown, fallback: string) {
  const message = err instanceof Error ? err.message : String(err);
  if (message === "Forbidden") return "Anda tidak memiliki izin untuk aksi ini.";
  return `${fallback}: ${message}`;
}

export function numeric(value?: number | null) {
  return value == null ? null : String(value);
}

export function minutesBetween(start: Date, end: Date) {
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
}
