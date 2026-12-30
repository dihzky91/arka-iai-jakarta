// @vitest-environment node
// Integrasi ke Neon arka-development; semua perubahan di-ROLLBACK. Membutuhkan migrasi 0104.
// Jalankan: PERF_DEV_DB=1 npx vitest run src/__tests__/server/performance-access-postgres.test.ts
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/server/actions/auth", () => ({ requireSession: vi.fn() }));

describe.skipIf(process.env.PERF_DEV_DB !== "1")("pengaturan akses Performance 2.0 (Neon development)", () => {
  let db: typeof import("@/server/db").db;
  let schema: typeof import("@/server/db/schema");
  let admin: typeof import("@/server/lib/performance/access-admin");
  let service: typeof import("@/server/lib/performance/service");

  beforeAll(async () => {
    process.loadEnvFile(".env.local");
    if (!new URL(process.env.DATABASE_URL!).hostname.startsWith("ep-tiny-cell-biyvto5n")) {
      throw new Error("Bukan database arka-development.");
    }
    db = (await import("@/server/db")).db;
    schema = await import("@/server/db/schema");
    admin = await import("@/server/lib/performance/access-admin");
    service = await import("@/server/lib/performance/service");
  });

  const rollback = new Error("rollback");
  const alasan = "Pengujian sintetis";

  it("menunjuk, mengganti, mencabut, dan menolak akun yang tidak layak", { timeout: 120_000 }, async () => {
    const { users, performanceAccess } = schema;
    await db.transaction(async (tx) => {
      await tx.update(performanceAccess).set({ isActive: false });
      const user = (id: string, extra: Partial<typeof users.$inferInsert> = {}) =>
        ({ id, namaLengkap: `Sintetis ${id}`, email: `${id}@example.invalid`, accountKind: "employee" as const, isActive: true, ...extra });
      await tx.insert(users).values([
        user("ia-super", { accountKind: "system", isSuperAdmin: true }), user("ia-super2", { accountKind: "system", isSuperAdmin: true }),
        user("ia-a"), user("ia-b"), user("ia-subjek"), user("ia-nonaktif", { isActive: false }), user("ia-sistem", { accountKind: "system" }),
      ]);
      const assign = (peran: "penilai" | "reviewer" | "mengetahui" | "pemantau", userId: string) =>
        admin.assignAccess(tx, "ia-super", { peran, userId, alasan });
      const holders = async () =>
        (await admin.listAccess(tx, false)).holders.map((row) => `${row.peran}:${row.userId}`).sort();

      await assign("penilai", "ia-a");
      await expect(assign("reviewer", "ia-a")).rejects.toThrow("sudah memegang");
      await assign("penilai", "ia-b");
      expect(await holders()).toEqual(["penilai:ia-b"]);

      await assign("pemantau", "ia-super");
      await assign("pemantau", "ia-super2");
      expect(await holders()).toEqual(["pemantau:ia-super", "pemantau:ia-super2", "penilai:ia-b"]);
      await expect(assign("pemantau", "ia-a")).rejects.toThrow("hanya untuk super admin");
      await expect(assign("reviewer", "ia-nonaktif")).rejects.toThrow("tidak aktif");
      await expect(assign("reviewer", "ia-sistem")).rejects.toThrow("bukan pegawai");

      const items = (["tugas", "perilaku"] as const).map((bagian) => ({ bagian, uraian: "Kriteria", bobotBp: 10000 }));
      const penilai = { userId: "ia-b", peran: "penilai" as const };
      const draft = await service.saveTemplateDraft(tx, penilai, { subjectUserId: "ia-subjek", items });
      await service.activateTemplate(tx, penilai, draft.id);
      const period = await service.createPeriod(tx, penilai, { tahun: 2099, triwulan: 3 });
      await service.createAssessment(tx, penilai, { periodId: period.id, subjectUserId: "ia-subjek" });
      await expect(assign("reviewer", "ia-subjek")).rejects.toThrow("belum selesai");

      // Cabut akses membuka kunci akun; peran yang sama dapat ditunjuk lagi.
      await admin.revokeAccess(tx, "ia-super", { userId: "ia-b", alasan });
      await expect(admin.revokeAccess(tx, "ia-super", { userId: "ia-b", alasan })).rejects.toThrow("tidak memegang");
      await tx.update(users).set({ email: "ia-b2@example.invalid" }).where(eq(users.id, "ia-b"));
      await assign("reviewer", "ia-b");

      const { history, candidates } = await admin.listAccess(tx, true);
      expect(history.slice(0, 3).map((row) => row.aksi)).toEqual(["access_granted", "access_revoked", "access_granted"]);
      expect(history[0]!.detail).toMatchObject({ nama: "Sintetis ia-b", peran: "reviewer", alasan });
      expect(candidates.map((row) => row.id)).not.toContain("ia-sistem");
      const audit = await tx.select().from(schema.auditLog).where(eq(schema.auditLog.userId, "ia-super"));
      expect(audit.length).toBeGreaterThan(4);
      expect(audit.every((row) => row.detail === null)).toBe(true);
      throw rollback;
    }).catch((error) => {
      if (error !== rollback) throw error;
    });
  });
});
