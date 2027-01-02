// @vitest-environment node
// Integrasi ke Neon arka-development; semua perubahan di-ROLLBACK.
// Jalankan: PERF_DEV_DB=1 npx vitest run src/__tests__/server/performance-bulk-postgres.test.ts
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PerformanceActor } from "@/server/lib/performance/access";

vi.mock("@/server/actions/auth", () => ({ requireSession: vi.fn() }));

describe.skipIf(process.env.PERF_DEV_DB !== "1")("rekap dan langkah massal (Neon development)", () => {
  let db: typeof import("@/server/db").db;
  let schema: typeof import("@/server/db/schema");
  let service: typeof import("@/server/lib/performance/service");

  beforeAll(async () => {
    process.loadEnvFile(".env.local");
    if (!new URL(process.env.DATABASE_URL!).hostname.startsWith("ep-tiny-cell-biyvto5n")) {
      throw new Error("Bukan database arka-development.");
    }
    db = (await import("@/server/db")).db;
    schema = await import("@/server/db/schema");
    service = await import("@/server/lib/performance/service");
  });

  const rollback = new Error("rollback");

  it("semua berhasil atau semua batal, dan nilai awal tetap dari pengajuan pertama", { timeout: 120_000 }, async () => {
    const penilai: PerformanceActor = { userId: "ib-penilai", peran: "penilai" };
    const reviewer: PerformanceActor = { userId: "ib-reviewer", peran: "reviewer" };
    const mengetahui: PerformanceActor = { userId: "ib-mengetahui", peran: "mengetahui" };
    await db.transaction(async (tx) => {
      await tx.update(schema.performanceAccess).set({ isActive: false });
      await tx.insert(schema.users).values(["ib-penilai", "ib-reviewer", "ib-mengetahui", "ib-s1", "ib-s2", "ib-s3"].map((id) => ({
        id, namaLengkap: `Sintetis ${id}`, email: `${id}@example.invalid`, accountKind: "employee" as const, isActive: true,
      })));
      await tx.insert(schema.performanceAccess).values([penilai, reviewer, mengetahui]);
      const items = (["tugas", "perilaku"] as const).map((bagian) => ({ bagian, uraian: bagian, bobotBp: 10000 }));
      for (const subjectUserId of ["ib-s1", "ib-s2", "ib-s3"]) {
        const draft = await service.saveTemplateDraft(tx, penilai, { subjectUserId, items });
        await service.activateTemplate(tx, penilai, draft.id);
      }
      const period = await service.createPeriod(tx, penilai, { tahun: 2098, triwulan: 1 });
      const overview = (actor = penilai) => service.getOverview(tx, actor, String(period.id));
      expect((await overview()).startable.map((row) => row.id)).toEqual(expect.arrayContaining(["ib-s1", "ib-s2", "ib-s3"]));
      expect((await overview(reviewer)).startable).toEqual([]);

      const ids: string[] = [];
      for (const subjectUserId of ["ib-s1", "ib-s2"]) {
        ids.push((await service.createAssessment(tx, penilai, { periodId: period.id, subjectUserId })).id);
      }
      expect((await overview()).startable.map((row) => row.id)).not.toContain("ib-s1");
      const row = async (id: string) => (await overview()).rows.find((entry) => entry.id === id)!;
      const step = async (id: string) => ({ assessmentId: id, revision: (await row(id)).revision });
      const steps = () => Promise.all(ids.map(step));
      const save = async (actor: PerformanceActor, id: string, nilai: number) =>
        service.saveScores(tx, actor, {
          ...(await step(id)),
          scores: (await row(id)).items.map((item) => ({ itemId: item.id, nilai, catatan: item.bagian === "tugas" ? "Kutip 'uji'" : null })),
        });

      // Satu belum lengkap: tidak ada yang berubah, dan namanya disebut.
      await save(penilai, ids[0]!, 75);
      await expect(tx.transaction(async (inner) => service.submitAssessments(inner, penilai, await steps())))
        .rejects.toThrow("Sintetis ib-s2: Masih ada kriteria");
      expect((await overview()).rows.map((entry) => entry.status)).toEqual(["draft", "draft"]);

      await save(penilai, ids[1]!, 60);
      const saved = await row(ids[1]!);
      expect(saved).toMatchObject({ totalTugas: "60.00", totalPerilaku: "60.00" });
      expect(saved.items.find((item) => item.bagian === "tugas")!.catatan).toBe("Kutip 'uji'");
      await expect(service.submitAssessments(tx, reviewer, await steps())).rejects.toThrow("Forbidden");
      expect(await service.submitAssessments(tx, penilai, await steps())).toMatchObject({ count: 2, firstInQueue: true });

      await save(reviewer, ids[0]!, 85);
      await service.returnAssessment(tx, reviewer, { ...(await step(ids[0]!)), alasan: "Mohon diperiksa" });
      expect(await service.submitAssessments(tx, penilai, [await step(ids[0]!)])).toMatchObject({ count: 1, firstInQueue: false });
      const again = await row(ids[0]!);
      expect(Object.values(again.nilaiAwal)).toEqual([75, 75]);
      expect(again.items.map((item) => item.nilai)).toEqual([85, 85]);

      expect(await service.approveAssessment(tx, reviewer, await step(ids[0]!))).toMatchObject({ firstInQueue: true });
      expect(await service.approveAssessment(tx, reviewer, await step(ids[1]!))).toMatchObject({ firstInQueue: false });
      const stale = await steps();
      await save(mengetahui, ids[1]!, 65);
      await expect(tx.transaction((inner) => service.acknowledgeAssessments(inner, mengetahui, stale))).rejects.toThrow("sudah diubah");
      expect(await service.acknowledgeAssessments(tx, mengetahui, await steps())).toMatchObject({ count: 2 });
      expect((await overview()).rows.map((entry) => entry.status)).toEqual(["acknowledged", "acknowledged"]);
      const detail = await service.getAssessment(tx, ids[1]!);
      expect(detail).toMatchObject({ acknowledgerNama: "Sintetis ib-mengetahui", reviewerNama: "Sintetis ib-reviewer" });
      expect(detail.events.filter((event) => event.aksi === "acknowledged")).toHaveLength(1);
      throw rollback;
    }).catch((error) => {
      if (error !== rollback) throw error;
    });
  });
});
