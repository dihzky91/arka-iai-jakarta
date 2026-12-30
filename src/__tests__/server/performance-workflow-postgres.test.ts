// @vitest-environment node
// Integrasi ke Neon arka-development; semua perubahan di-ROLLBACK.
// Jalankan: PERF_DEV_DB=1 npx vitest run src/__tests__/server/performance-workflow-postgres.test.ts
import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PerformanceActor } from "@/server/lib/performance/access";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/server/actions/auth", () => ({
  requireSession: async () => ({ user: { id: session.userId } }),
}));

const enabled = process.env.PERF_DEV_DB === "1";

describe.skipIf(!enabled)("workflow Performance 2.0 (Neon development)", () => {
  let db: typeof import("@/server/db").db;
  let schema: typeof import("@/server/db/schema");
  let service: typeof import("@/server/lib/performance/service");
  let access: typeof import("@/server/lib/performance/access");

  beforeAll(async () => {
    // Next tidak memuat .env.local pada mode test.
    process.loadEnvFile(".env.local");
    if (!new URL(process.env.DATABASE_URL!).hostname.startsWith("ep-tiny-cell-biyvto5n")) {
      throw new Error("Bukan database arka-development.");
    }
    db = (await import("@/server/db")).db;
    schema = await import("@/server/db/schema");
    service = await import("@/server/lib/performance/service");
    access = await import("@/server/lib/performance/access");
  });

  const rollback = new Error("rollback");

  it("menjalankan alur, menolak pelaku salah, dan mengunci akun", { timeout: 120_000 }, async () => {
    const { users, performanceAccess, performanceEvent } = schema;
    const penilai: PerformanceActor = { userId: "it-penilai", peran: "penilai" };
    const reviewer: PerformanceActor = { userId: "it-reviewer", peran: "reviewer" };
    const mengetahui: PerformanceActor = { userId: "it-mengetahui", peran: "mengetahui" };

    await db.transaction(async (tx) => {
      await tx.update(performanceAccess).set({ isActive: false });
      await tx.insert(users).values(
        ["it-penilai", "it-reviewer", "it-mengetahui", "it-subjek"].map((id) => ({
          id, namaLengkap: `Sintetis ${id}`, email: `${id}@example.invalid`,
          accountKind: "employee" as const, isActive: true,
        })),
      );
      await tx.insert(performanceAccess).values([penilai, reviewer, mengetahui]);

      // Pemegang akses tidak pernah menjadi subjek.
      const subjects = (await service.listSubjects(tx)).map((row) => row.id);
      expect(subjects).toContain("it-subjek");
      expect(subjects).not.toContain("it-penilai");

      const items = [
        { bagian: "tugas" as const, uraian: "Kriteria A", bobotBp: 9000 },
        { bagian: "perilaku" as const, uraian: "Perilaku A", bobotBp: 10000 },
      ];
      const draft = await service.saveTemplateDraft(tx, mengetahui, { subjectUserId: "it-subjek", items });
      await expect(service.activateTemplate(tx, penilai, draft.id)).rejects.toThrow("harus 100%");
      items[0]!.bobotBp = 10000;
      await service.saveTemplateDraft(tx, reviewer, { subjectUserId: "it-subjek", items });
      await service.activateTemplate(tx, penilai, draft.id);

      const period = await service.createPeriod(tx, penilai, { tahun: 2099, triwulan: 4 });
      const input = { periodId: period.id, subjectUserId: "it-subjek" };
      await expect(service.createAssessment(tx, reviewer, input)).rejects.toThrow("Forbidden");
      const { id } = await service.createAssessment(tx, penilai, input);
      await expect(service.createAssessment(tx, penilai, input)).rejects.toThrow("sudah ada");

      const read = () => service.getAssessment(tx, id);
      const scores = async (nilai: number | null) => ({
        assessmentId: id,
        revision: (await read()).revision,
        scores: (await read()).items.map((item) => ({ itemId: item.id, nilai })),
      });
      const step = async () => ({ assessmentId: id, revision: (await read()).revision });

      await expect(service.submitAssessments(tx, penilai, [await step()])).rejects.toThrow("belum dinilai");
      await expect(service.saveScores(tx, reviewer, await scores(70))).rejects.toThrow("Forbidden");
      const stale = await scores(80);
      await service.saveScores(tx, penilai, stale);
      await expect(service.saveScores(tx, penilai, stale)).rejects.toThrow("sudah diubah");
      await service.submitAssessments(tx, penilai, [await step()]);

      await expect(service.saveScores(tx, penilai, await scores(100))).rejects.toThrow("Forbidden");
      await service.returnAssessment(tx, reviewer, { ...(await step()), alasan: "Perlu diperiksa" });
      await service.submitAssessments(tx, penilai, [await step()]);
      await service.saveScores(tx, reviewer, await scores(85));
      await expect(service.acknowledgeAssessments(tx, mengetahui, [await step()])).rejects.toThrow("tidak berlaku");
      await expect(service.approveAssessment(tx, mengetahui, await step())).rejects.toThrow("Forbidden");
      await service.approveAssessment(tx, reviewer, await step());
      await expect(service.saveScores(tx, mengetahui, await scores(null))).rejects.toThrow("tidak boleh dikosongkan");
      await service.saveScores(tx, mengetahui, await scores(90));
      await service.acknowledgeAssessments(tx, mengetahui, [await step()]);

      let current = await read();
      expect(current).toMatchObject({
        status: "acknowledged", totalTugas: "90.00", totalPerilaku: "90.00",
        evaluatorNama: "Sintetis it-penilai", reviewerNama: "Sintetis it-reviewer",
        acknowledgerNama: "Sintetis it-mengetahui",
      });
      await expect(service.saveScores(tx, mengetahui, await scores(10))).rejects.toThrow("tidak berlaku");

      await service.reopenAssessment(tx, reviewer, { ...(await step()), alasan: "Ada yang perlu dikoreksi" });
      current = await read();
      expect(current).toMatchObject({ status: "submitted", reviewerNama: null, acknowledgerNama: null });
      const reopened = current.events.find((event) => event.aksi === "reopened")!;
      expect(reopened.detail).toMatchObject({ previous: { totalTugas: "90.00" } });
      // Nilai asli penilai tetap tersimpan.
      const submitted = current.events.find((event) => event.aksi === "submitted")!;
      expect((submitted.detail as { items: { nilai: number }[] }).items.map((item) => item.nilai)).toEqual([80, 80]);

      // Audit umum tidak memuat nilai.
      const audit = await tx.select().from(schema.auditLog)
        .where(inArray(schema.auditLog.userId, [penilai.userId, reviewer.userId, mengetahui.userId]));
      expect(audit.length).toBeGreaterThan(5);
      expect(audit.every((row) => row.detail === null)).toBe(true);
      const events = await tx.select().from(performanceEvent).where(eq(performanceEvent.assessmentId, id));
      expect(events.length).toBeGreaterThan(5);

      // Trigger 0103: email, status dan undangan akun pelaku terkunci.
      for (const change of [{ email: "ambil-alih@example.invalid" }, { isActive: false }]) {
        await expect(
          tx.transaction((inner) => inner.update(users).set(change).where(eq(users.id, penilai.userId))),
        ).rejects.toThrow();
      }
      await expect(
        tx.transaction((inner) => inner.insert(schema.userInvitations).values({
          id: "it-invite", email: "IT-penilai@example.invalid", namaLengkap: "Sintetis", role: "staff",
          token: "it-token", expiredAt: new Date(Date.now() + 60_000), status: "pending", invitedBy: "it-reviewer",
        } as typeof schema.userInvitations.$inferInsert)),
      ).rejects.toMatchObject({ cause: { message: expect.stringContaining("performance_account_protected") } });
      await tx.update(users).set({ namaLengkap: "Nama boleh berubah" }).where(eq(users.id, penilai.userId));

      throw rollback;
    }).catch((error) => {
      if (error !== rollback) throw error;
    });
  });

  it("hanya akun yang ditugaskan lolos guard, super admin tanpa penugasan tidak", async () => {
    const { users, performanceAccess } = schema;
    const assigned = await db.select().from(performanceAccess).where(eq(performanceAccess.isActive, true));
    for (const row of assigned) {
      session.userId = row.userId;
      await expect(access.requirePerformanceAccess()).resolves.toEqual({ userId: row.userId, peran: row.peran });
    }
    const admins = await db.select({ id: users.id }).from(users).where(eq(users.isSuperAdmin, true));
    expect(admins.length).toBeGreaterThan(0);
    for (const admin of admins.filter(({ id }) => !assigned.some((row) => row.userId === id))) {
      session.userId = admin.id;
      await expect(access.requirePerformanceAccess()).rejects.toThrow("Forbidden");
    }
  });
});
