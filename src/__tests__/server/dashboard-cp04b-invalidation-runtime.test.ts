import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * CP04B-REV-01 — regression runtime (bukan guard statis): memanggil handler/action sungguhan dengan
 * dependensi di-mock dan memeriksa mekanisme invalidasi yang dipakai per konteks.
 * `updateTag` pada mock melempar error di luar Server Action, meniru Next 16.
 */
const h = vi.hoisted(() => ({
  ctx: { inAction: false },
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
  sync: vi.fn(),
  cancel: vi.fn(),
  dbInserts: [] as unknown[],
  existingLog: [] as unknown[],
  requireProjectMember: vi.fn(),
  requireCapability: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("next/cache", () => ({
  updateTag: (tag: string) => {
    if (!h.ctx.inAction) throw new Error("updateTag can only be called from within a Server Action");
    h.updateTag(tag);
  },
  revalidateTag: h.revalidateTag,
  revalidatePath: h.revalidatePath,
}));
vi.mock("@/lib/env", () => ({
  env: {
    SEMNAS_WEBHOOK_SECRET: "test-secret", SEMNAS_API_BASE_URL: "https://semnas.invalid",
    SEMNAS_INTERNAL_API_KEY: "k", SEMNAS_SYSTEM_USER_ID: "",
  },
}));
vi.mock("@/server/db", () => {
  const select = () => {
    const chain: Record<string, unknown> = {};
    chain.from = () => chain; chain.where = () => chain;
    chain.limit = () => Promise.resolve(h.existingLog);
    return chain;
  };
  const insert = () => ({
    values: (v: unknown) => { h.dbInserts.push(v); return { onConflictDoUpdate: async () => undefined }; },
  });
  return { db: { select, insert } };
});
vi.mock("@/server/lib/semnas-sync", () => ({
  syncProjectFromSemnasSnapshot: h.sync,
  cancelProjectFromSemnasDeleted: h.cancel,
}));
vi.mock("@/server/actions/_project-shared", () => ({
  isAdminSession: () => true,
  requireProjectMember: h.requireProjectMember,
  uuidSchema: { parse: (v: string) => v },
}));
vi.mock("@/server/actions/auth", () => ({ requireCapability: h.requireCapability }));

import { POST } from "@/app/api/integrations/semnas/webhook/route";
import { syncAllEventsFromSemnas, syncSingleProjectFromSemnas } from "@/server/actions/project-integrations-semnas";
import { signSemnasWebhookPayload } from "@/lib/semnas-webhook";

const snapshot = { id: 7, slug: "s", title: "Seminar", isPublished: true };
function webhookRequest(eventType: "event.created" | "event.updated" | "event.deleted", deliveryId = "d-1") {
  const data = eventType === "event.deleted" ? { id: 7, slug: "s", title: "Seminar" } : snapshot;
  const rawBody = JSON.stringify({ version: "1.0", eventType, deliveryId, occurredAt: new Date().toISOString(), data });
  const timestamp = String(Math.floor(Date.now() / 1000));
  return new Request("https://arka.test/api/integrations/semnas/webhook", {
    method: "POST",
    headers: { "x-semnas-timestamp": timestamp, "x-semnas-signature": signSemnasWebhookPayload("test-secret", timestamp, rawBody) },
    body: rawBody,
  });
}
const tagsRevalidated = () => h.revalidateTag.mock.calls.map(([tag, profile]) => [tag, profile]);

beforeEach(() => {
  vi.clearAllMocks();
  h.ctx.inAction = false;
  h.dbInserts.length = 0;
  h.existingLog = [];
});

describe("CP04B-REV-01 — webhook Semnas (Route Handler)", () => {
  it("event.created/updated yang menulis: revalidateTag(agenda & projects, expire 0); tidak memakai updateTag", async () => {
    h.sync.mockResolvedValue({ projectId: "p1", action: "created" });
    const res = await POST(webhookRequest("event.created"));
    expect(res.status).toBe(200);
    expect(tagsRevalidated()).toEqual(expect.arrayContaining([["dashboard-agenda", { expire: 0 }], ["dashboard-projects", { expire: 0 }]]));
    expect(h.updateTag).not.toHaveBeenCalled();
  });

  it("event.deleted yang membatalkan project juga membersihkan cache", async () => {
    h.cancel.mockResolvedValue({ projectId: "p1", action: "cancelled" });
    const res = await POST(webhookRequest("event.deleted", "d-2"));
    expect(res.status).toBe(200);
    expect(tagsRevalidated()).toHaveLength(2);
  });

  it("aksi 'ignored' (tidak ada tulisan) tidak membersihkan cache", async () => {
    h.cancel.mockResolvedValue(null);
    expect((await POST(webhookRequest("event.deleted", "d-3"))).status).toBe(200);
    expect(h.revalidateTag).not.toHaveBeenCalled();
  });

  it("sinkronisasi gagal di tengah jalan (mungkin sebagian tertulis): cache tetap dibersihkan dan respons 500", async () => {
    h.sync.mockRejectedValue(new Error("boom"));
    const res = await POST(webhookRequest("event.updated", "d-4"));
    expect(res.status).toBe(500);
    expect(h.revalidateTag).toHaveBeenCalledTimes(2);
  });

  it("pengiriman duplikat yang sudah diproses tidak menulis dan tidak membersihkan cache", async () => {
    h.existingLog = [{ id: 1, projectId: "p1", status: "processed" }];
    const res = await POST(webhookRequest("event.updated", "d-5"));
    expect(await res.json()).toMatchObject({ action: "duplicate" });
    expect(h.sync).not.toHaveBeenCalled();
    expect(h.revalidateTag).not.toHaveBeenCalled();
  });

  it("tanda tangan tidak valid ditolak tanpa efek", async () => {
    const req = webhookRequest("event.created", "d-6");
    const bad = new Request(req.url, { method: "POST", headers: { "x-semnas-timestamp": "1", "x-semnas-signature": "x" }, body: await req.text() });
    expect((await POST(bad)).status).toBe(401);
    expect(h.sync).not.toHaveBeenCalled();
    expect(h.revalidateTag).not.toHaveBeenCalled();
  });
});

describe("CP04B-REV-01 — sinkronisasi manual Semnas (Server Action)", () => {
  beforeEach(() => {
    h.ctx.inAction = true;
    h.requireProjectMember.mockResolvedValue({ session: { user: { id: "u1" } } });
    h.requireCapability.mockResolvedValue({ user: { id: "u1" } });
    vi.stubGlobal("fetch", h.fetch);
  });

  it("syncSingleProjectFromSemnas memakai updateTag untuk agenda dan projects, termasuk saat sinkronisasi melempar", async () => {
    h.existingLog = [{ semnasEventId: 7 }];
    h.fetch.mockResolvedValue({ ok: true, json: async () => ({ ok: true, event: snapshot }) });
    h.sync.mockResolvedValue({ projectId: "p1", action: "updated" });
    expect((await syncSingleProjectFromSemnas("p1")).ok).toBe(true);
    expect(h.updateTag.mock.calls.map(([t]) => t).sort()).toEqual(["dashboard-agenda", "dashboard-projects"]);
    expect(h.revalidateTag).not.toHaveBeenCalled();

    h.updateTag.mockClear();
    h.sync.mockRejectedValue(new Error("partial"));
    expect((await syncSingleProjectFromSemnas("p1")).ok).toBe(false);
    expect(h.updateTag).toHaveBeenCalledTimes(2);
  });

  it("syncAllEventsFromSemnas membersihkan cache setelah loop, juga bila loop gagal di tengah", async () => {
    h.fetch.mockResolvedValue({ ok: true, json: async () => ({ ok: true, events: [snapshot, { ...snapshot, id: 8 }] }) });
    h.sync.mockResolvedValueOnce({ projectId: "a", action: "created" }).mockResolvedValueOnce({ projectId: "b", action: "updated" });
    const res = await syncAllEventsFromSemnas();
    expect(res).toMatchObject({ ok: true, created: 1, updated: 1 });
    expect(h.updateTag).toHaveBeenCalledTimes(2);

    h.updateTag.mockClear();
    h.sync.mockResolvedValueOnce({ projectId: "a", action: "created" }).mockRejectedValueOnce(new Error("mid-loop"));
    expect((await syncAllEventsFromSemnas()).ok).toBe(false);
    expect(h.updateTag).toHaveBeenCalledTimes(2);
  });
});
