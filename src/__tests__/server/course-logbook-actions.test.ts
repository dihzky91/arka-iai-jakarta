import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  selects: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  where: vi.fn(),
  del: vi.fn(),
}));
vi.mock("@/server/actions/auth", () => ({ getCourseLogbookAccess: mocks.access }));
vi.mock("@/server/db", () => {
  const chain = {
    from: vi.fn(() => chain),
    leftJoin: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    where: vi.fn((condition) => { mocks.where(condition); return chain; }),
    orderBy: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    offset: vi.fn(() => chain),
    then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
  };
  return { db: { select: () => { mocks.selects(); return chain; }, insert: mocks.insert, update: mocks.update, delete: mocks.del } };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/lib/notifications", () => ({ buildNotificationEventKey: vi.fn(), emitNotification: vi.fn(), emitNotificationBulk: vi.fn(), revalidateNotificationPaths: vi.fn() }));
vi.mock("@/server/lib/audit", () => ({ writeAuditLog: vi.fn(), writeAuditLogReturningId: vi.fn() }));
vi.mock("@/lib/storage", () => ({ getStorageProvider: vi.fn() }));
vi.mock("@/lib/rate-limit/upload-guard", () => ({ enforceUploadRateLimit: vi.fn() }));

import { createWeekendLogbookEntry, getWeekendBriefingWorkspace, resolveWeekendLogbookFollowup, setWeekendBriefingPic, createWeekendComment, saveWeekendBriefingSummary, deleteWeekendLogbookEntry, acknowledgeWeekendBriefing } from "@/server/actions/jadwal-ujian/catatanWeekend";
const session = { user: { id: "user-test" } };
const input = { weekendStartDate: "2026-12-14", periodType: "weekdays" as const, eventDate: "2026-12-16", kategori: "lainnya" as const, deskripsi: "Catatan sintetis", status: "perlu_followup" as const };

describe("course logbook server guards and queries", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.access.mockResolvedValue({session, canWrite: false, canManage: false}); });
  it("rejects all viewer mutations before DB access", async () => {
    const result = await Promise.all([
      createWeekendLogbookEntry(input),
      resolveWeekendLogbookFollowup({entryId: "entry"}),
      setWeekendBriefingPic({weekendStartDate: "2026-12-19", picUserId: "pic"}),
      createWeekendComment({weekendStartDate: "2026-12-14", content: "Test"}),
      saveWeekendBriefingSummary({weekendStartDate: "2026-12-14", summaryNote: "Test"}),
      deleteWeekendLogbookEntry("entry"),
      acknowledgeWeekendBriefing({weekendStartDate: "2026-12-19"}),
    ]);
    expect(result.every(r => !r.ok)).toBe(true);
    expect(mocks.selects).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("rejects invalid and out-of-period dates before creating a briefing", async () => {
    mocks.access.mockResolvedValue({session, canWrite: true, canManage: false});
    expect((await createWeekendLogbookEntry({...input,eventDate:"2026-12-19"})).ok).toBe(false);
    expect((await createWeekendLogbookEntry({...input,eventDate:"2026-02-31"})).ok).toBe(false);
    expect(mocks.selects).not.toHaveBeenCalled();
  });
  it("rejects weekdays PIC and confirmation and contributor PIC changes", async () => {
    mocks.access.mockResolvedValue({session, canWrite: true, canManage: false});
    expect((await setWeekendBriefingPic({weekendStartDate:"2026-12-19",picUserId:"p"})).ok).toBe(false);
    mocks.access.mockResolvedValue({session, canWrite: true, canManage: true});
    expect((await setWeekendBriefingPic({weekendStartDate:"2026-12-14",periodType:"weekdays",picUserId:"p"})).ok).toBe(false);
    expect((await acknowledgeWeekendBriefing({weekendStartDate:"2026-12-14",periodType:"weekdays"})).ok).toBe(false);
    expect(mocks.selects).not.toHaveBeenCalled();
  });
  it("queries only weekdays and unresolved older entries, no DB mutations or PIC lookup on empty read", async () => {
    const result = await getWeekendBriefingWorkspace("2026-12-16", "weekdays");
    expect(result).toMatchObject({periodType:"weekdays",weekendStartDate:"2026-12-14",weekendEndDate:"2026-12-18",picUser:null,acks:[],carriedFollowups:[]});
    const conditions = mocks.where.mock.calls.map(([condition]) => new PgDialect().sqlToQuery(condition));
    expect(conditions.some(q => q.sql.includes("period_type") && q.sql.includes("status") && q.sql.includes("<") && q.params.includes("weekdays") && q.params.includes("perlu_followup") && q.params.includes("2026-12-14"))).toBe(true);
    expect(conditions.some(q => q.sql.includes("pic_user_id"))).toBe(false);
    expect(mocks.selects).toHaveBeenCalledTimes(6);
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
