import { afterAll, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { DBTransaction } from "@/server/db";
import { divisi, honorariumBatches, internalChatMessages, konfigurasiCuti, notificationEvents, pengajuanCuti, projects, projectMembers, suratMasuk, users } from "@/server/db/schema";
import { createPengajuanCuti, processCutiApproval } from "@/server/actions/cuti";
import { sendChatMessage } from "@/server/actions/internal-chat";
import { createAnnouncement } from "@/server/actions/announcements";
import { createDisposisi } from "@/server/actions/disposisi";
import { addProjectMembers } from "@/server/actions/project-core";
import { submitHonorariumBatchToFinance } from "@/server/actions/jadwal-otomatis/honorarium-batch-workflow";

const state = vi.hoisted(() => ({
  userId: "b1-workflow-actor",
  executor: undefined as DBTransaction | undefined,
  root: undefined as typeof import("@/server/db").db | undefined,
}));
vi.mock("@/server/db", async (original) => {
  const module = await original<typeof import("@/server/db")>();
  state.root = module.db;
  return { ...module, get db() { return state.executor ?? module.db; } };
});
vi.mock("@/server/actions/auth", async (original) => {
  const module = await original<typeof import("@/server/actions/auth")>();
  const session = () => ({ user: { id: state.userId } });
  return { ...module, requireSession: session, requirePermission: session, requireCapability: session,
    listUserIdsWithAnyCapability: async () => ["b1-workflow-recipient"] };
});
vi.mock("next/cache", async (original) => ({
  ...await original<typeof import("next/cache")>(), revalidatePath: vi.fn(), updateTag: vi.fn(), revalidateTag: vi.fn(),
}));
vi.mock("@/lib/email/template-engine", () => ({ sendTemplatedEmail: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));

const actor = "b1-workflow-actor";
const recipient = "b1-workflow-recipient";
const approverTwo = "b1-workflow-approver-two";
const date = "2026-12-14";
const rolledBack = Symbol("synthetic workflow rollback");
if (process.env.B1_STAGING_WRITE_SMOKE !== "authorized") throw new Error("Run through the B1 rehearsal runner.");

afterAll(() => state.root?.$client.end());

async function workflow(run: (tx: DBTransaction) => Promise<void>) {
  const root = state.root!;
  state.userId = actor;
  await expect(root.transaction(async (tx) => {
    state.executor = tx;
    try {
      const guard = await tx.execute(sql`select
        (select count(*)::int from attendance_notification_rollouts where mode='off') as off,
        (select count(*)::int from users where id='b1-fixture-bootstrap' and is_active=false) as fixture`);
      expect(guard.rows[0]).toEqual({off:4,fixture:1});
      await tx.insert(users).values([
        {id:actor,namaLengkap:"B1 Workflow Actor",email:"workflow-actor@example.invalid",role:"admin"},
        {id:recipient,namaLengkap:"B1 Workflow Recipient",email:"workflow-recipient@example.invalid",isSuperAdmin:true},
        {id:approverTwo,namaLengkap:"B1 Workflow Approver",email:"workflow-approver@example.invalid",isSuperAdmin:true},
      ]);
      await run(tx);
      const queue = await tx.execute(sql`select count(*)::int as count from notification_push_deliveries`);
      expect(queue.rows[0]?.count).toBe(0);
      throw rolledBack;
    } finally {
      state.executor = undefined;
    }
  })).rejects.toBe(rolledBack);
  expect(await root.select({id:users.id}).from(users).where(eq(users.id,recipient))).toEqual([]);
}

async function assertEvent(tx: DBTransaction, target: string, type: typeof notificationEvents.$inferSelect.type, prefix: string) {
  const events = await tx.select({type:notificationEvents.type,eventKey:notificationEvents.eventKey})
    .from(notificationEvents).where(eq(notificationEvents.userId,target));
  expect(events).toContainEqual({type,eventKey:expect.stringMatching(new RegExp("^"+prefix+":"))});
}

it("Cuti submits and advances the locked two-stage request", () => workflow(async (tx) => {
  await tx.insert(konfigurasiCuti).values({tahun:2026,jumlahTahapApproval:2,defaultApproverTahap2Id:approverTwo});
  const result = await createPengajuanCuti({
    jenisCuti:"lainnya",tanggalMulai:date,tanggalSelesai:date,alasan:"B1 synthetic leave",
    approverStep1Id:recipient,
  });
  expect(result).toMatchObject({ok:true});
  await assertEvent(tx, recipient, "cuti_approval", "cuti");
  if (!result.ok) throw new Error("Fixture submission failed");
  state.userId = recipient;
  expect(await processCutiApproval({id:result.data.id,action:"disetujui",expectedStep:1})).toMatchObject({ok:true});
  await assertEvent(tx, approverTwo, "cuti_approval", "cuti");
  state.userId = approverTwo;
  expect(await processCutiApproval({id:result.data.id,action:"disetujui",expectedStep:2})).toMatchObject({ok:true});
  const [request] = await tx.select({status:pengajuanCuti.status}).from(pengajuanCuti)
    .where(eq(pengajuanCuti.id,result.data.id));
  expect(request?.status).toBe("disetujui");
  await assertEvent(tx, actor, "cuti_status", "cuti");
}), 45000);

it("Chat sends the message and creates the recipient event", () => workflow(async (tx) => {
  const result = await sendChatMessage({receiverId:recipient,body:"B1 synthetic message"});
  expect(result).toMatchObject({ok:true});
  expect(await tx.select({id:internalChatMessages.id}).from(internalChatMessages)
    .where(eq(internalChatMessages.receiverId,recipient))).toHaveLength(1);
  await assertEvent(tx, recipient, "system", "internal-chat");
}), 45000);

it("Pengumuman publishes to the fixture audience", () => workflow(async (tx) => {
  const [group] = await tx.insert(divisi).values({nama:"B1 Synthetic Division"}).returning({id:divisi.id});
  if (!group) throw new Error("Fixture division was not inserted");
  await tx.update(users).set({divisiId:group.id}).where(eq(users.id,recipient));
  const result = await createAnnouncement({
    title:"B1 synthetic announcement",description:"Fixture only",startDate:date,endDate:date,
    audience:{all:false,divisiIds:[group.id]},status:"published",
  });
  expect(result).toMatchObject({ok:true});
  const events = await tx.select().from(notificationEvents).where(eq(notificationEvents.userId,recipient));
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({entityType:"announcement",entityId:result.data.id});
}), 45000);

it("Disposisi creates the assignment and transitions the incoming letter", () => workflow(async (tx) => {
  const letter = crypto.randomUUID();
  await tx.insert(suratMasuk).values({
    id:letter,perihal:"B1 synthetic letter",pengirim:"B1",tanggalSurat:date,tanggalDiterima:date,jenisSurat:"pemberitahuan",
  });
  expect(await createDisposisi({suratMasukId:letter,kepadaUserId:recipient})).toMatchObject({ok:true});
  const [row] = await tx.select({status:suratMasuk.status}).from(suratMasuk).where(eq(suratMasuk.id,letter));
  expect(row?.status).toBe("diproses");
  const events = await tx.select({type:notificationEvents.type}).from(notificationEvents).where(eq(notificationEvents.userId,recipient));
  expect(events).toEqual([{type:"disposisi_baru"}]);
}), 45000);

it("Project adds a member and emits the invitation", () => workflow(async (tx) => {
  const project = crypto.randomUUID();
  await tx.insert(projects).values({id:project,title:"B1 synthetic project",type:"Lainnya",createdBy:actor});
  await tx.insert(projectMembers).values({projectId:project,userId:actor,role:"owner",addedBy:actor});
  expect(await addProjectMembers(project,{userIds:[recipient],role:"member"})).toMatchObject({ok:true});
  await assertEvent(tx, recipient, "project_invitation", "project-invitation");
}), 45000);

it("Honorarium submits a synthetic batch to finance and emits the transition", () => workflow(async (tx) => {
  const batchId = crypto.randomUUID();
  await tx.insert(honorariumBatches).values({
    id:batchId,documentNumber:"B1-fixture",periodStart:date,periodEnd:date,generatedBy:actor,
  });
  expect(await submitHonorariumBatchToFinance(batchId)).toMatchObject({ok:true});
  const [batch] = await tx.select({status:honorariumBatches.status}).from(honorariumBatches)
    .where(eq(honorariumBatches.id,batchId));
  expect(batch?.status).toBe("dikirim_ke_keuangan");
  await assertEvent(tx, recipient, "honorarium_status", "honorarium-status");
}), 45000);
