"use server";

import { and, asc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { revalidatePath, updateTag } from "next/cache";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { db, type DBTransaction } from "@/server/db";
import { classSessions, makeupSessions, coursePauses, kelasPelatihan, programs } from "@/server/db/schema";
import { requirePermission } from "@/server/actions/auth";
import { writeAuditLog } from "@/server/lib/audit";
import { validOperationalDate } from "@/lib/date-input-id";
import { isCoursePauseProgram, intersectsCoursePause } from "@/lib/course-pause-policy";
import { addDaysToIsoDate, getTodayIsoInJakarta } from "@/lib/utils";

const date = z.string().refine(validOperationalDate);
const inputSchema = z.object({
  startDate: date, endDate: date, reason: z.string().trim().min(3).max(300),
  acknowledge: z.boolean(),
}).refine(v => v.endDate >= v.startDate);

async function findConflicts(executor: DBTransaction | typeof db, start: string, end: string, kelasId?: string | null) {
  const classes = await executor.select({
    id: kelasPelatihan.id, name: kelasPelatihan.namaKelas, status: kelasPelatihan.status,
    startDate: kelasPelatihan.startDate, endDate: kelasPelatihan.endDate,
    code: programs.code, program: programs.name,
  }).from(kelasPelatihan).innerJoin(programs, eq(programs.id, kelasPelatihan.programId))
    .where(and(eq(kelasPelatihan.status, "active"), lte(kelasPelatihan.startDate, end),
      kelasId ? eq(kelasPelatihan.id, kelasId) : undefined));
  const eligible = classes.filter(c => isCoursePauseProgram(c.code, c.program) && intersectsCoursePause(c, start, end));
  const ids = eligible.map(c => c.id);
  if (!ids.length) return [];
  const names = new Map(eligible.map(c => [c.id, c.name]));
  const sessions = await executor.select({ id: classSessions.id, kelasId: classSessions.kelasId, date: classSessions.scheduledDate })
    .from(classSessions).where(and(inArray(classSessions.kelasId, ids), ne(classSessions.status, "cancelled"), gte(classSessions.scheduledDate, start), lte(classSessions.scheduledDate, end)));
  const makeups = await executor.select({ id: makeupSessions.id, kelasId: makeupSessions.kelasId, date: makeupSessions.scheduledDate })
    .from(makeupSessions).where(and(inArray(makeupSessions.kelasId, ids), ne(makeupSessions.status, "cancelled"), gte(makeupSessions.scheduledDate, start), lte(makeupSessions.scheduledDate, end)));
  return [...sessions.map(s => ({...s, kind: "sesi"})), ...makeups.map(s => ({...s, kind: "pengganti"}))]
    .map(s => ({...s, className: names.get(s.kelasId) ?? s.kelasId}))
    .sort((a,b) => a.date.localeCompare(b.date));
}

export async function listCoursePauses() {
  await requirePermission("jadwalPelatihan", "view");
  const rows = await db.select({id: coursePauses.id, kelasId: coursePauses.kelasId,
    namaKelas: kelasPelatihan.namaKelas, startDate: coursePauses.startDate,
    endDate: coursePauses.endDate, reason: coursePauses.reason})
    .from(coursePauses).leftJoin(kelasPelatihan, eq(kelasPelatihan.id, coursePauses.kelasId))
    .where(and(isNull(coursePauses.cancelledAt), gte(coursePauses.endDate, addDaysToIsoDate(getTodayIsoInJakarta(new Date()), -1))))
    .orderBy(asc(coursePauses.startDate));
  return Promise.all(rows.map(async row => ({
    ...row, conflicts: await findConflicts(db, row.startDate, row.endDate, row.kelasId),
  })));
}

function refresh() {
  updateTag(DASHBOARD_TAGS.agenda);
  for (const path of ["/jadwal-otomatis", "/kalender", "/dashboard", "/jadwal-ujian/catatan-weekend"]) revalidatePath(path);
  revalidatePath("/jadwal-otomatis/[id]", "page");
}

export async function createCoursePause(input: unknown) {
  const session = await requirePermission("jadwalPelatihan", "manage");
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { saved: false as const, error: "Periksa tanggal dan keterangan jeda.", conflicts: [] };
  const v = parsed.data;
  const result = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('arka-course-pause'))`);
    const overlap = await tx.select({id: coursePauses.id}).from(coursePauses)
      .where(and(isNull(coursePauses.cancelledAt), lte(coursePauses.startDate, v.endDate), gte(coursePauses.endDate, v.startDate))).limit(1);
    if (overlap.length) return { saved: false as const, error: "Periode bertumpang tindih dengan jeda yang sudah ada. Periksa atau batalkan jeda tersebut terlebih dahulu.", conflicts: [] };
    const conflicts = await findConflicts(tx, v.startDate, v.endDate);
    if (conflicts.length && !v.acknowledge) return { saved: false as const, error: null, conflicts };
    const id = crypto.randomUUID();
    await tx.insert(coursePauses).values({id, kelasId: null, startDate: v.startDate, endDate: v.endDate, reason: v.reason, createdBy: session.user.id});
    await writeAuditLog({userId: session.user.id, aksi: "COURSE_PAUSE_CREATED", entitasType: "course_pause", entitasId: id,
      detail: {scope: "all_courses", startDate: v.startDate, endDate: v.endDate, conflictCount: conflicts.length}}, tx);
    return { saved: true as const, error: null, conflicts };
  });
  if (result.saved) refresh();
  return result;
}

export async function cancelCoursePause(id: string) {
  const session = await requirePermission("jadwalPelatihan", "manage");
  const result = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('arka-course-pause'))`);
    const rows = await tx.update(coursePauses).set({cancelledAt: new Date(), cancelledBy: session.user.id})
      .where(and(eq(coursePauses.id, id), isNull(coursePauses.cancelledAt))).returning({id: coursePauses.id});
    if (!rows.length) return false;
    await writeAuditLog({userId: session.user.id, aksi: "COURSE_PAUSE_CANCELLED", entitasType: "course_pause", entitasId: id}, tx);
    return true;
  });
  if (result) refresh();
  return result;
}
