import "server-only";
import { and, asc, desc, eq, exists, inArray, max, notExists, notInArray, sql } from "drizzle-orm";
import { FULL_WEIGHT_BP, quarterRange, sectionTotal, sectionWeight } from "@/lib/performance/calc";
import { buildQuarterRecap } from "@/lib/performance/quarter-recap";
import { initialScores } from "@/lib/performance/view";
import type {
  AssessmentReasonInput,
  AssessmentScoresInput,
  AssessmentStepInput,
  PeriodCreateInput,
  TemplateSaveInput,
} from "@/lib/validators/performance.schema";
import type { DB, DBTransaction } from "@/server/db";
import {
  auditLog,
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

type EventEntry = {
  aksi: string;
  assessmentId?: string;
  templateId?: number;
  entitasId?: string;
  from?: PerformanceStatus;
  to?: PerformanceStatus;
  detail?: unknown;
};

/** Dua insert berapa pun jumlah entrinya. */
export async function record(tx: DBTransaction, actor: { userId: string }, ...entries: EventEntry[]) {
  await tx.insert(performanceEvent).values(entries.map((entry) => ({
    actorId: actor.userId,
    aksi: entry.aksi,
    assessmentId: entry.assessmentId,
    templateId: entry.templateId,
    fromStatus: entry.from,
    toStatus: entry.to,
    detail: entry.detail ?? null,
  })));
  // Audit umum dibaca admin: hanya aksi dan ID, tanpa nilai, nama atau catatan.
  await tx.insert(auditLog).values(entries.map((entry) => ({
    userId: actor.userId,
    aksi: `performance_${entry.aksi}`,
    entitasType: "performance",
    entitasId: entry.assessmentId ?? entry.entitasId ?? String(entry.templateId ?? "-"),
  })));
}

/** Pegawai aktif yang bukan pemegang akses penilaian. */
const assessable = (executor: Executor) =>
  and(
    activeEmployeeIdentity(),
    notExists(executor.select({ one: sql`1` }).from(performanceAccess)
      .where(and(eq(performanceAccess.userId, users.id), eq(performanceAccess.isActive, true)))),
  );

export function listSubjects(executor: Executor, subjectUserId?: string) {
  return executor
    .select({ id: users.id, nama: users.namaLengkap, jabatan: users.jabatan, divisi: divisi.nama })
    .from(users)
    .leftJoin(divisi, eq(users.divisiId, divisi.id))
    .where(and(assessable(executor), subjectUserId ? eq(users.id, subjectUserId) : undefined))
    .orderBy(asc(users.namaLengkap));
}

async function requireSubject(executor: Executor, userId: string) {
  const [subject] = await listSubjects(executor, userId);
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

/** Yang bisa mulai dinilai: template aktif ada, penilaian pada periode ini belum ada. */
function listStartable(executor: Executor, periodId: number) {
  return executor.select({ id: users.id, nama: users.namaLengkap }).from(users)
    .where(and(
      assessable(executor),
      exists(executor.select({ one: sql`1` }).from(performanceTemplate)
        .where(and(eq(performanceTemplate.subjectUserId, users.id), eq(performanceTemplate.status, "active")))),
      notExists(executor.select({ one: sql`1` }).from(performanceAssessment)
        .where(and(eq(performanceAssessment.subjectUserId, users.id), eq(performanceAssessment.periodId, periodId)))),
    ))
    .orderBy(asc(users.namaLengkap));
}

/** Seluruh isi halaman rekap satu periode; jumlah query tetap berapa pun jumlah pegawainya. */
export async function getOverview(executor: Executor, actor: PerformanceActor, periode?: string) {
  const periods = await listPeriods(executor);
  const selected = periods.find((row) => String(row.id) === periode) ?? periods[0] ?? null;
  if (!selected) return { periods, selected, startable: [], rows: [] };
  const inPeriod = eq(performanceAssessment.periodId, selected.id);
  const [assessments, items, submissions, startable] = await Promise.all([
    executor.select({
      id: performanceAssessment.id,
      nama: performanceAssessment.subjectNama,
      jabatan: performanceAssessment.subjectJabatan,
      status: performanceAssessment.status,
      revision: performanceAssessment.revision,
      totalTugas: performanceAssessment.totalTugas,
      totalPerilaku: performanceAssessment.totalPerilaku,
      catatan: performanceAssessment.catatan,
      alasanKembali: performanceAssessment.alasanKembali,
    }).from(performanceAssessment).where(inPeriod).orderBy(asc(performanceAssessment.subjectNama)),
    executor.select({ item: performanceAssessmentItem }).from(performanceAssessmentItem)
      .innerJoin(performanceAssessment, eq(performanceAssessment.id, performanceAssessmentItem.assessmentId))
      .where(inPeriod)
      .orderBy(asc(performanceAssessmentItem.bagian), asc(performanceAssessmentItem.urutan)),
    // Pengajuan pertama tiap penilaian, sumber "Nilai awal".
    executor.selectDistinctOn([performanceEvent.assessmentId], {
      assessmentId: performanceEvent.assessmentId,
      aksi: performanceEvent.aksi,
      detail: performanceEvent.detail,
    }).from(performanceEvent)
      .innerJoin(performanceAssessment, eq(performanceAssessment.id, performanceEvent.assessmentId))
      .where(and(inPeriod, eq(performanceEvent.aksi, "submitted")))
      .orderBy(asc(performanceEvent.assessmentId), asc(performanceEvent.id)),
    actor.peran === "penilai" && selected.status === "open" ? listStartable(executor, selected.id) : [],
  ]);
  const rows = assessments.map((row) => ({
    ...row,
    items: items.flatMap(({ item: { assessmentId, ...item } }) => (assessmentId === row.id ? [item] : [])),
    nilaiAwal: initialScores(submissions.filter((event) => event.assessmentId === row.id)),
  }));
  return { periods, selected, startable, rows };
}

export type Overview = Awaited<ReturnType<typeof getOverview>>;

const RECAP_QUARTERS = 4;

/** Rekap rahasia: triwulan terpilih dan tiga sebelumnya, hanya penilaian yang sudah disahkan. Tiga query. */
export async function getQuarterRecap(executor: Executor, actor: PerformanceActor, periode?: string) {
  requireNotViewer(actor);
  const periods = await executor
    .select({
      id: performancePeriod.id,
      tahun: performancePeriod.tahun,
      triwulan: performancePeriod.triwulan,
      total: sql<number>`count(${performanceAssessment.id})::int`,
      done: sql<number>`(count(*) FILTER (WHERE ${performanceAssessment.status} = 'acknowledged'))::int`,
    })
    .from(performancePeriod)
    .leftJoin(performanceAssessment, eq(performanceAssessment.periodId, performancePeriod.id))
    .groupBy(performancePeriod.id)
    .orderBy(desc(performancePeriod.tahun), desc(performancePeriod.triwulan));
  const options = periods.filter((row) => row.done > 0);
  const index = Math.max(0, options.findIndex((row) => String(row.id) === periode));
  const selected = options[index] ?? null;
  if (!selected) return { options, selected, recap: null };
  const quarters = options.slice(index, index + RECAP_QUARTERS).reverse();
  const included = and(
    inArray(performanceAssessment.periodId, quarters.map((row) => row.id)),
    eq(performanceAssessment.status, "acknowledged"),
  );
  const [assessments, items] = await Promise.all([
    executor.select({
      id: performanceAssessment.id,
      periodId: performanceAssessment.periodId,
      subjectUserId: performanceAssessment.subjectUserId,
      nama: performanceAssessment.subjectNama,
      jabatan: performanceAssessment.subjectJabatan,
      totalTugas: performanceAssessment.totalTugas,
      totalPerilaku: performanceAssessment.totalPerilaku,
    }).from(performanceAssessment).where(included),
    executor.select({
      assessmentId: performanceAssessmentItem.assessmentId,
      bagian: performanceAssessmentItem.bagian,
      urutan: performanceAssessmentItem.urutan,
      uraian: performanceAssessmentItem.uraian,
      bobotBp: performanceAssessmentItem.bobotBp,
      nilai: performanceAssessmentItem.nilai,
    }).from(performanceAssessmentItem)
      .innerJoin(performanceAssessment, eq(performanceAssessment.id, performanceAssessmentItem.assessmentId))
      .where(included),
  ]);
  return { options, selected, recap: buildQuarterRecap(quarters, assessments, items) };
}

export type QuarterRecapView = Awaited<ReturnType<typeof getQuarterRecap>>;

function itemsOf(executor: Executor, assessmentId: string) {
  return executor.select().from(performanceAssessmentItem)
    .where(eq(performanceAssessmentItem.assessmentId, assessmentId))
    .orderBy(asc(performanceAssessmentItem.bagian), asc(performanceAssessmentItem.urutan));
}

export async function getAssessment(executor: Executor, assessmentId: string) {
  const [[found], items, events] = await Promise.all([
    executor.select({ assessment: performanceAssessment, period: performancePeriod }).from(performanceAssessment)
      .innerJoin(performancePeriod, eq(performancePeriod.id, performanceAssessment.periodId))
      .where(eq(performanceAssessment.id, assessmentId)).limit(1),
    itemsOf(executor, assessmentId),
    executor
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
      .orderBy(asc(performanceEvent.id)),
  ]);
  if (!found) throw new PerformanceError(NOT_FOUND);
  return { ...found.assessment, period: found.period, items, events };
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

function assertCurrent(row: { revision: number; status: PerformanceStatus }, revision: number, status: PerformanceStatus[], prefix = "") {
  if (row.revision !== revision) {
    throw new PerformanceError(`${prefix}Penilaian sudah diubah. Muat ulang halaman lalu coba lagi.`);
  }
  if (!status.includes(row.status)) {
    throw new PerformanceError(`${prefix}Langkah ini tidak berlaku untuk status penilaian saat ini.`);
  }
}

/** Mengunci baris penilaian dan menolak bila halaman pelaku sudah usang. */
async function lockAssessment(tx: DBTransaction, input: AssessmentStepInput, status: PerformanceStatus[]) {
  const [row] = await tx.select().from(performanceAssessment)
    .where(eq(performanceAssessment.id, input.assessmentId)).for("update");
  if (!row) throw new PerformanceError(NOT_FOUND);
  assertCurrent(row, input.revision, status);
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
    const changed: ReturnType<typeof sql>[] = [];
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
      changed.push(sql`(${item.id}::int, ${item.nilai}::smallint, ${catatan}::text)`);
    }
    if (changed.length) {
      await tx.execute(sql`UPDATE ${performanceAssessmentItem} AS i SET nilai = v.nilai, catatan = v.catatan
        FROM (VALUES ${sql.join(changed, sql`, `)}) AS v(id, nilai, catatan) WHERE i.id = v.id`);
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

/**
 * Mengajukan, menyetujui, atau mengesahkan satu atau banyak penilaian sekaligus: semua berhasil atau semua batal.
 * Jumlah query tetap. `firstInQueue` menandai antrean peran berikutnya yang sebelumnya kosong.
 */
async function signAssessments(
  executor: Executor,
  actor: PerformanceActor,
  steps: AssessmentStepInput[],
  from: PerformanceStatus,
  to: PerformanceStatus,
  values: (nama: string, now: Date) => Partial<typeof performanceAssessment.$inferInsert>,
) {
  return executor.transaction(async (tx) => {
    const revisions = new Map(steps.map((step) => [step.assessmentId, step.revision]));
    const ids = [...revisions.keys()];
    const target = inArray(performanceAssessment.id, ids);
    const rows = await tx.select().from(performanceAssessment).where(target).orderBy(asc(performanceAssessment.id)).for("update");
    const [first] = rows;
    if (!first || rows.length !== ids.length || rows.some((row) => row.periodId !== first.periodId)) throw new PerformanceError(NOT_FOUND);
    const items = await tx.select().from(performanceAssessmentItem)
      .where(inArray(performanceAssessmentItem.assessmentId, ids))
      .orderBy(asc(performanceAssessmentItem.bagian), asc(performanceAssessmentItem.urutan));
    const own = (id: string) => items.filter((item) => item.assessmentId === id);
    for (const row of rows) {
      const prefix = rows.length > 1 ? `${row.subjectNama}: ` : "";
      assertCurrent(row, revisions.get(row.id)!, [from], prefix);
      if (own(row.id).some((item) => item.nilai === null)) {
        throw new PerformanceError(`${prefix}Masih ada kriteria yang belum dinilai.`);
      }
    }
    const [waiting] = await tx.select({ id: performanceAssessment.id }).from(performanceAssessment)
      .where(and(eq(performanceAssessment.periodId, first.periodId), eq(performanceAssessment.status, to), notInArray(performanceAssessment.id, ids)))
      .limit(1);
    const now = new Date();
    await tx.update(performanceAssessment)
      .set({
        ...values(await signature(tx, actor.userId), now),
        status: to,
        revision: sql`${performanceAssessment.revision} + 1`,
        updatedAt: now,
      })
      .where(target);
    await record(tx, actor, ...rows.map((row) => ({
      aksi: to, assessmentId: row.id, from, to, detail: { items: snapshot(own(row.id)) },
    })));
    return {
      periodId: first.periodId,
      firstInQueue: !waiting,
      key: `${first.id}:${first.revision + 1}`,
      count: rows.length,
    };
  });
}

export async function submitAssessments(executor: Executor, actor: PerformanceActor, steps: AssessmentStepInput[]) {
  requirePeran(actor, "penilai");
  // Total sudah dihitung setiap kali nilai disimpan atau template diterapkan.
  return signAssessments(executor, actor, steps, "draft", "submitted", (nama, now) => ({
    alasanKembali: null, evaluatorId: actor.userId, evaluatorNama: nama, submittedAt: now,
  }));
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
    return { ...result, periodId: row.periodId };
  });
}

export async function approveAssessment(executor: Executor, actor: PerformanceActor, step: AssessmentStepInput) {
  return approveAssessments(executor, actor, [step]);
}

export async function approveAssessments(executor: Executor, actor: PerformanceActor, steps: AssessmentStepInput[]) {
  requirePeran(actor, "reviewer");
  return signAssessments(executor, actor, steps, "submitted", "reviewed", (nama, now) => ({
    reviewerId: actor.userId, reviewerNama: nama, reviewedAt: now,
  }));
}

export async function acknowledgeAssessments(executor: Executor, actor: PerformanceActor, steps: AssessmentStepInput[]) {
  requirePeran(actor, "mengetahui");
  return signAssessments(executor, actor, steps, "reviewed", "acknowledged", (nama, now) => ({
    acknowledgerId: actor.userId, acknowledgerNama: nama, acknowledgedAt: now,
  }));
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
