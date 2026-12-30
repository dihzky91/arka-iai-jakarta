import "server-only";
import { and, asc, desc, eq, max, notInArray } from "drizzle-orm";
import { FULL_WEIGHT_BP, quarterRange, sectionTotal, sectionWeight } from "@/lib/performance/calc";
import type {
  AssessmentReasonInput,
  AssessmentScoresInput,
  AssessmentStepInput,
  PeriodCreateInput,
  TemplateSaveInput,
} from "@/lib/validators/performance.schema";
import type { DB, DBTransaction } from "@/server/db";
import {
  divisi,
  performanceAccess,
  performanceAssessment,
  performanceAssessmentItem,
  performanceEvent,
  performancePeriod,
  performanceTemplate,
  performanceTemplateItem,
  users,
  type PerformancePeran,
  type PerformanceStatus,
} from "@/server/db/schema";
import { writeAuditLog } from "@/server/lib/audit";
import { activeEmployeeIdentity } from "@/server/lib/employee-identity";
import { requireNotViewer, type PerformanceActor } from "./access";

// Semua fungsi mengasumsikan `actor` sudah lolos requirePerformanceAccess().

type Executor = DB | DBTransaction;

export class PerformanceError extends Error {}

const NOT_FOUND = "Data tidak ditemukan.";

/** Pelaku yang boleh mengisi nilai pada tiap status. */
const EDITOR_BY_STATUS: Partial<Record<PerformanceStatus, PerformancePeran>> = {
  draft: "penilai",
  submitted: "reviewer",
  reviewed: "mengetahui",
};

function requirePeran(actor: PerformanceActor, peran: PerformancePeran) {
  if (actor.peran !== peran) throw new Error("Forbidden");
}

export async function record(
  tx: DBTransaction,
  actor: { userId: string },
  entry: {
    aksi: string;
    assessmentId?: string;
    templateId?: number;
    entitasId?: string;
    from?: PerformanceStatus;
    to?: PerformanceStatus;
    detail?: unknown;
  },
) {
  await tx.insert(performanceEvent).values({
    actorId: actor.userId,
    aksi: entry.aksi,
    assessmentId: entry.assessmentId,
    templateId: entry.templateId,
    fromStatus: entry.from,
    toStatus: entry.to,
    detail: entry.detail ?? null,
  });
  // Audit umum dibaca admin: hanya aksi dan ID, tanpa nilai, nama atau catatan.
  await writeAuditLog(
    {
      userId: actor.userId,
      aksi: `performance_${entry.aksi}`,
      entitasType: "performance",
      entitasId: entry.assessmentId ?? entry.entitasId ?? String(entry.templateId ?? "-"),
    },
    tx,
  );
}

async function assessedIds(executor: Executor) {
  const rows = await executor.select({ id: performanceAccess.userId }).from(performanceAccess)
    .where(eq(performanceAccess.isActive, true));
  return rows.map((row) => row.id);
}

/** Pegawai aktif yang bukan penilai, reviewer, atau mengetahui. */
export async function listSubjects(executor: Executor) {
  const excluded = await assessedIds(executor);
  return executor
    .select({ id: users.id, nama: users.namaLengkap, jabatan: users.jabatan, divisi: divisi.nama })
    .from(users)
    .leftJoin(divisi, eq(users.divisiId, divisi.id))
    .where(and(activeEmployeeIdentity(), excluded.length ? notInArray(users.id, excluded) : undefined))
    .orderBy(asc(users.namaLengkap));
}

async function requireSubject(executor: Executor, userId: string) {
  const subject = (await listSubjects(executor)).find((row) => row.id === userId);
  if (!subject) throw new PerformanceError("Pegawai ini tidak termasuk yang dapat dinilai.");
  return subject;
}

// ─── Periode ────────────────────────────────────────────────────────────────

export function listPeriods(executor: Executor) {
  return executor.select().from(performancePeriod)
    .orderBy(desc(performancePeriod.tahun), desc(performancePeriod.triwulan));
}

export async function createPeriod(executor: Executor, actor: PerformanceActor, input: PeriodCreateInput) {
  requireNotViewer(actor);
  return executor.transaction(async (tx) => {
    const [row] = await tx.insert(performancePeriod)
      .values({ ...input, ...quarterRange(input.tahun, input.triwulan), createdBy: actor.userId })
      .onConflictDoNothing()
      .returning({ id: performancePeriod.id });
    if (!row) throw new PerformanceError("Periode tersebut sudah ada.");
    await record(tx, actor, { aksi: "period_created", detail: { periodId: row.id } });
    return row;
  });
}

export async function closePeriod(executor: Executor, actor: PerformanceActor, periodId: number) {
  requireNotViewer(actor);
  return executor.transaction(async (tx) => {
    const [row] = await tx.update(performancePeriod).set({ status: "closed" })
      .where(and(eq(performancePeriod.id, periodId), eq(performancePeriod.status, "open")))
      .returning({ id: performancePeriod.id });
    if (!row) throw new PerformanceError("Periode tidak ditemukan atau sudah ditutup.");
    await record(tx, actor, { aksi: "period_closed", detail: { periodId } });
    return row;
  });
}

// ─── Template ───────────────────────────────────────────────────────────────

export function listTemplates(executor: Executor) {
  return executor.select().from(performanceTemplate)
    .orderBy(asc(performanceTemplate.subjectUserId), desc(performanceTemplate.versi));
}

export async function getTemplate(executor: Executor, templateId: number) {
  const [template] = await executor.select().from(performanceTemplate)
    .where(eq(performanceTemplate.id, templateId)).limit(1);
  if (!template) throw new PerformanceError(NOT_FOUND);
  const items = await executor.select().from(performanceTemplateItem)
    .where(eq(performanceTemplateItem.templateId, templateId))
    .orderBy(asc(performanceTemplateItem.bagian), asc(performanceTemplateItem.urutan));
  return { ...template, items };
}

/** Menyimpan isi draf template pegawai; versi aktif tidak pernah diubah. */
export async function saveTemplateDraft(executor: Executor, actor: PerformanceActor, input: TemplateSaveInput) {
  requireNotViewer(actor);
  return executor.transaction(async (tx) => {
    await requireSubject(tx, input.subjectUserId);
    let [draft] = await tx.select({ id: performanceTemplate.id }).from(performanceTemplate)
      .where(and(eq(performanceTemplate.subjectUserId, input.subjectUserId), eq(performanceTemplate.status, "draft")))
      .for("update");
    if (!draft) {
      const [latest] = await tx.select({ versi: max(performanceTemplate.versi) }).from(performanceTemplate)
        .where(eq(performanceTemplate.subjectUserId, input.subjectUserId));
      [draft] = await tx.insert(performanceTemplate)
        .values({ subjectUserId: input.subjectUserId, versi: (latest?.versi ?? 0) + 1, createdBy: actor.userId })
        .returning({ id: performanceTemplate.id });
    }
    const templateId = draft!.id;
    await tx.delete(performanceTemplateItem).where(eq(performanceTemplateItem.templateId, templateId));
    const order = { tugas: 0, perilaku: 0 };
    await tx.insert(performanceTemplateItem)
      .values(input.items.map((item) => ({ ...item, templateId, urutan: ++order[item.bagian] })));
    await tx.update(performanceTemplate).set({ updatedAt: new Date() }).where(eq(performanceTemplate.id, templateId));
    await record(tx, actor, { aksi: "template_saved", templateId, detail: { items: input.items } });
    return { id: templateId };
  });
}

export async function activateTemplate(executor: Executor, actor: PerformanceActor, templateId: number) {
  requireNotViewer(actor);
  return executor.transaction(async (tx) => {
    const template = await getTemplate(tx, templateId);
    if (template.status !== "draft") throw new PerformanceError("Hanya draf yang dapat diaktifkan.");
    for (const bagian of ["tugas", "perilaku"] as const) {
      const total = sectionWeight(template.items, bagian);
      if (total !== FULL_WEIGHT_BP) {
        throw new PerformanceError(`Total bobot ${bagian} harus 100%, saat ini ${total / 100}%.`);
      }
    }
    await tx.update(performanceTemplate).set({ status: "retired", updatedAt: new Date() })
      .where(and(eq(performanceTemplate.subjectUserId, template.subjectUserId), eq(performanceTemplate.status, "active")));
    await tx.update(performanceTemplate)
      .set({ status: "active", activatedAt: new Date(), updatedAt: new Date() })
      .where(eq(performanceTemplate.id, templateId));
    await record(tx, actor, { aksi: "template_activated", templateId });
    return { id: templateId };
  });
}

async function activeTemplateItems(executor: Executor, subjectUserId: string) {
  const [template] = await executor.select({ id: performanceTemplate.id }).from(performanceTemplate)
    .where(and(eq(performanceTemplate.subjectUserId, subjectUserId), eq(performanceTemplate.status, "active")))
    .limit(1);
  if (!template) throw new PerformanceError("Pegawai ini belum memiliki template aktif.");
  return getTemplate(executor, template.id);
}

// ─── Penilaian ──────────────────────────────────────────────────────────────

export function listAssessments(executor: Executor, periodId?: number) {
  return executor.select().from(performanceAssessment)
    .where(periodId ? eq(performanceAssessment.periodId, periodId) : undefined)
    .orderBy(asc(performanceAssessment.subjectNama));
}

function itemsOf(executor: Executor, assessmentId: string) {
  return executor.select().from(performanceAssessmentItem)
    .where(eq(performanceAssessmentItem.assessmentId, assessmentId))
    .orderBy(asc(performanceAssessmentItem.bagian), asc(performanceAssessmentItem.urutan));
}

export async function getAssessment(executor: Executor, assessmentId: string) {
  const [assessment] = await executor.select().from(performanceAssessment)
    .where(eq(performanceAssessment.id, assessmentId)).limit(1);
  if (!assessment) throw new PerformanceError(NOT_FOUND);
  const items = await itemsOf(executor, assessmentId);
  const events = await executor
    .select({
      id: performanceEvent.id,
      aksi: performanceEvent.aksi,
      actorNama: users.namaLengkap,
      detail: performanceEvent.detail,
      createdAt: performanceEvent.createdAt,
    })
    .from(performanceEvent)
    .innerJoin(users, eq(users.id, performanceEvent.actorId))
    .where(eq(performanceEvent.assessmentId, assessmentId))
    .orderBy(asc(performanceEvent.id));
  const [period] = await executor.select().from(performancePeriod)
    .where(eq(performancePeriod.id, assessment.periodId)).limit(1);
  return { ...assessment, period: period!, items, events };
}

export async function recordExport(executor: Executor, actor: PerformanceActor, assessmentId: string, format: "pdf" | "xlsx") {
  await executor.transaction((tx) => record(tx, actor, { aksi: "exported", assessmentId, detail: { format } }));
}

export type AssessmentDetail = Awaited<ReturnType<typeof getAssessment>>;

export async function createAssessment(
  executor: Executor,
  actor: PerformanceActor,
  input: { periodId: number; subjectUserId: string },
) {
  requirePeran(actor, "penilai");
  return executor.transaction(async (tx) => {
    const [period] = await tx.select({ status: performancePeriod.status }).from(performancePeriod)
      .where(eq(performancePeriod.id, input.periodId)).for("share");
    if (period?.status !== "open") throw new PerformanceError("Periode tidak ditemukan atau sudah ditutup.");
    const subject = await requireSubject(tx, input.subjectUserId);
    const template = await activeTemplateItems(tx, input.subjectUserId);
    const id = crypto.randomUUID();
    const [row] = await tx.insert(performanceAssessment)
      .values({
        id,
        periodId: input.periodId,
        subjectUserId: subject.id,
        templateId: template.id,
        subjectNama: subject.nama,
        subjectJabatan: subject.jabatan,
        subjectDivisi: subject.divisi,
        evaluatorId: actor.userId,
      })
      .onConflictDoNothing()
      .returning({ id: performanceAssessment.id });
    if (!row) throw new PerformanceError("Penilaian pegawai ini pada periode tersebut sudah ada.");
    await tx.insert(performanceAssessmentItem).values(
      template.items.map(({ bagian, urutan, uraian, bobotBp }) => ({ assessmentId: id, bagian, urutan, uraian, bobotBp })),
    );
    await record(tx, actor, { aksi: "created", assessmentId: id, to: "draft" });
    return row;
  });
}

/** Mengunci baris penilaian dan menolak bila halaman pelaku sudah usang. */
async function lockAssessment(tx: DBTransaction, input: AssessmentStepInput, status: PerformanceStatus[]) {
  const [row] = await tx.select().from(performanceAssessment)
    .where(eq(performanceAssessment.id, input.assessmentId)).for("update");
  if (!row) throw new PerformanceError(NOT_FOUND);
  if (row.revision !== input.revision) {
    throw new PerformanceError("Penilaian sudah diubah. Muat ulang halaman lalu coba lagi.");
  }
  if (!status.includes(row.status)) throw new PerformanceError("Langkah ini tidak berlaku untuk status penilaian saat ini.");
  return row;
}

async function advance(
  tx: DBTransaction,
  row: { id: string; revision: number },
  values: Partial<typeof performanceAssessment.$inferInsert>,
) {
  await tx.update(performanceAssessment)
    .set({ ...values, revision: row.revision + 1, updatedAt: new Date() })
    .where(eq(performanceAssessment.id, row.id));
  return { id: row.id, revision: row.revision + 1 };
}

async function signature(tx: DBTransaction, userId: string) {
  const [row] = await tx.select({ nama: users.namaLengkap }).from(users).where(eq(users.id, userId)).limit(1);
  return row!.nama;
}

const snapshot = (items: Awaited<ReturnType<typeof itemsOf>>) =>
  items.map(({ id, bagian, urutan, bobotBp, nilai, catatan }) => ({ id, bagian, urutan, bobotBp, nilai, catatan }));

export async function saveScores(executor: Executor, actor: PerformanceActor, input: AssessmentScoresInput) {
  return executor.transaction(async (tx) => {
    const row = await lockAssessment(tx, { assessmentId: input.assessmentId, revision: input.revision }, [
      "draft",
      "submitted",
      "reviewed",
    ]);
    requirePeran(actor, EDITOR_BY_STATUS[row.status]!);
    const items = await itemsOf(tx, row.id);
    const changes: unknown[] = [];
    for (const score of input.scores) {
      const item = items.find((candidate) => candidate.id === score.itemId);
      if (!item) throw new PerformanceError("Kriteria tidak termasuk penilaian ini.");
      if (score.nilai === null && row.status !== "draft") {
        throw new PerformanceError("Nilai tidak boleh dikosongkan setelah diajukan.");
      }
      const catatan = score.catatan === undefined ? item.catatan : score.catatan || null;
      if (score.nilai === item.nilai && catatan === item.catatan) continue;
      changes.push({
        itemId: item.id,
        from: { nilai: item.nilai, catatan: item.catatan },
        to: { nilai: score.nilai, catatan },
      });
      item.nilai = score.nilai;
      item.catatan = catatan;
      await tx.update(performanceAssessmentItem).set({ nilai: item.nilai, catatan })
        .where(eq(performanceAssessmentItem.id, item.id));
    }
    const catatan = input.catatan === undefined ? row.catatan : input.catatan || null;
    const result = await advance(tx, row, {
      catatan,
      totalTugas: sectionTotal(items, "tugas"),
      totalPerilaku: sectionTotal(items, "perilaku"),
    });
    await record(tx, actor, {
      aksi: "scores_saved",
      assessmentId: row.id,
      from: row.status,
      to: row.status,
      detail: { changes, ...(catatan !== row.catatan ? { catatan: { from: row.catatan, to: catatan } } : {}) },
    });
    return result;
  });
}

export async function submitAssessment(executor: Executor, actor: PerformanceActor, input: AssessmentStepInput) {
  requirePeran(actor, "penilai");
  return executor.transaction(async (tx) => {
    const row = await lockAssessment(tx, input, ["draft"]);
    const items = await itemsOf(tx, row.id);
    if (items.some((item) => item.nilai === null)) throw new PerformanceError("Masih ada kriteria yang belum dinilai.");
    const result = await advance(tx, row, {
      status: "submitted",
      alasanKembali: null,
      totalTugas: sectionTotal(items, "tugas"),
      totalPerilaku: sectionTotal(items, "perilaku"),
      evaluatorId: actor.userId,
      evaluatorNama: await signature(tx, actor.userId),
      submittedAt: new Date(),
    });
    await record(tx, actor, { aksi: "submitted", assessmentId: row.id, from: "draft", to: "submitted", detail: { items: snapshot(items) } });
    return result;
  });
}

export async function returnAssessment(executor: Executor, actor: PerformanceActor, input: AssessmentReasonInput) {
  requirePeran(actor, "reviewer");
  return executor.transaction(async (tx) => {
    const row = await lockAssessment(tx, input, ["submitted"]);
    const result = await advance(tx, row, {
      status: "draft",
      alasanKembali: input.alasan,
      evaluatorNama: null,
      submittedAt: null,
    });
    await record(tx, actor, { aksi: "returned", assessmentId: row.id, from: "submitted", to: "draft", detail: { alasan: input.alasan } });
    return result;
  });
}

export async function approveAssessment(executor: Executor, actor: PerformanceActor, input: AssessmentStepInput) {
  requirePeran(actor, "reviewer");
  return executor.transaction(async (tx) => {
    const row = await lockAssessment(tx, input, ["submitted"]);
    const result = await advance(tx, row, {
      status: "reviewed",
      reviewerId: actor.userId,
      reviewerNama: await signature(tx, actor.userId),
      reviewedAt: new Date(),
    });
    await record(tx, actor, {
      aksi: "reviewed", assessmentId: row.id, from: "submitted", to: "reviewed",
      detail: { items: snapshot(await itemsOf(tx, row.id)) },
    });
    return result;
  });
}

export async function acknowledgeAssessment(executor: Executor, actor: PerformanceActor, input: AssessmentStepInput) {
  requirePeran(actor, "mengetahui");
  return executor.transaction(async (tx) => {
    const row = await lockAssessment(tx, input, ["reviewed"]);
    const result = await advance(tx, row, {
      status: "acknowledged",
      acknowledgerId: actor.userId,
      acknowledgerNama: await signature(tx, actor.userId),
      acknowledgedAt: new Date(),
    });
    await record(tx, actor, {
      aksi: "acknowledged", assessmentId: row.id, from: "reviewed", to: "acknowledged",
      detail: { items: snapshot(await itemsOf(tx, row.id)) },
    });
    return result;
  });
}

/** Kembali ke tahap koreksi reviewer; versi yang sudah disahkan disimpan di riwayat. */
export async function reopenAssessment(executor: Executor, actor: PerformanceActor, input: AssessmentReasonInput) {
  requirePeran(actor, "reviewer");
  return executor.transaction(async (tx) => {
    const row = await lockAssessment(tx, input, ["acknowledged"]);
    const items = await itemsOf(tx, row.id);
    const result = await advance(tx, row, {
      status: "submitted",
      reviewerId: null,
      reviewerNama: null,
      reviewedAt: null,
      acknowledgerId: null,
      acknowledgerNama: null,
      acknowledgedAt: null,
    });
    await record(tx, actor, {
      aksi: "reopened", assessmentId: row.id, from: "acknowledged", to: "submitted",
      detail: {
        alasan: input.alasan,
        previous: {
          items: snapshot(items),
          totalTugas: row.totalTugas,
          totalPerilaku: row.totalPerilaku,
          catatan: row.catatan,
          penilai: { nama: row.evaluatorNama, waktu: row.submittedAt },
          reviewer: { nama: row.reviewerNama, waktu: row.reviewedAt },
          mengetahui: { nama: row.acknowledgerNama, waktu: row.acknowledgedAt },
        },
      },
    });
    return result;
  });
}

/** Menerapkan template aktif terbaru ke draf; nilai kriteria yang uraiannya sama dipertahankan. */
export async function applyLatestTemplate(executor: Executor, actor: PerformanceActor, input: AssessmentStepInput) {
  requirePeran(actor, "penilai");
  return executor.transaction(async (tx) => {
    const row = await lockAssessment(tx, input, ["draft"]);
    const template = await activeTemplateItems(tx, row.subjectUserId);
    const previous = await itemsOf(tx, row.id);
    const items = template.items.map(({ bagian, urutan, uraian, bobotBp }) => {
      const old = previous.find((item) => item.bagian === bagian && item.uraian === uraian);
      return { assessmentId: row.id, bagian, urutan, uraian, bobotBp, nilai: old?.nilai ?? null, catatan: old?.catatan ?? null };
    });
    await tx.delete(performanceAssessmentItem).where(eq(performanceAssessmentItem.assessmentId, row.id));
    await tx.insert(performanceAssessmentItem).values(items);
    const result = await advance(tx, row, {
      templateId: template.id,
      totalTugas: sectionTotal(items, "tugas"),
      totalPerilaku: sectionTotal(items, "perilaku"),
    });
    await record(tx, actor, {
      aksi: "template_applied", assessmentId: row.id, templateId: template.id, from: "draft", to: "draft",
      detail: { previous: snapshot(previous) },
    });
    return result;
  });
}
