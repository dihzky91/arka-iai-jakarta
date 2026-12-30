import "server-only";
import { and, asc, desc, eq, inArray, ne, or } from "drizzle-orm";
import type { AccessAssignInput, AccessRevokeInput } from "@/lib/validators/performance.schema";
import { db, type DB, type DBTransaction } from "@/server/db";
import { performanceAccess, performanceAssessment, performanceEvent, users } from "@/server/db/schema";
import { requirePerformanceAccess } from "./access";
import { canMonitorPerformance, requirePerformanceMonitor } from "./monitor";
import { PerformanceError, record } from "./service";

// Super admin mengatur siapa pemegang akses; pemegang akses hanya melihat daftar dan riwayatnya.

type Executor = DB | DBTransaction;

export async function requireAccessViewer(): Promise<{ canManage: boolean }> {
  if (await canMonitorPerformance()) return { canManage: true };
  await requirePerformanceAccess();
  return { canManage: false };
}

export const requireAccessManager = requirePerformanceMonitor;

/** Peran alur untuk pegawai (atau akun uji); Pemantau hanya untuk super admin. */
const eligible = or(inArray(users.accountKind, ["employee", "test"]), eq(users.isSuperAdmin, true));

export async function listAccess(executor: Executor, canManage: boolean) {
  const holdersQuery = executor
    .select({ userId: performanceAccess.userId, peran: performanceAccess.peran, nama: users.namaLengkap })
    .from(performanceAccess)
    .innerJoin(users, eq(users.id, performanceAccess.userId))
    .where(eq(performanceAccess.isActive, true))
    .orderBy(asc(users.namaLengkap));
  const historyQuery = executor
    .select({
      id: performanceEvent.id,
      aksi: performanceEvent.aksi,
      actorNama: users.namaLengkap,
      detail: performanceEvent.detail,
      createdAt: performanceEvent.createdAt,
    })
    .from(performanceEvent)
    .innerJoin(users, eq(users.id, performanceEvent.actorId))
    .where(inArray(performanceEvent.aksi, ["access_granted", "access_revoked"]))
    .orderBy(desc(performanceEvent.id))
    .limit(100);
  const candidatesQuery = canManage
    ? executor
        .select({ id: users.id, nama: users.namaLengkap, accountKind: users.accountKind, isSuperAdmin: users.isSuperAdmin })
        .from(users)
        .where(and(eq(users.isActive, true), eligible))
        .orderBy(asc(users.namaLengkap))
    : [];
  const [holders, history, candidates] = await Promise.all([holdersQuery, historyQuery, candidatesQuery]);
  return { holders, history, candidates };
}

async function lockActive(tx: DBTransaction) {
  return tx.select({ userId: performanceAccess.userId, peran: performanceAccess.peran }).from(performanceAccess)
    .where(eq(performanceAccess.isActive, true)).for("update");
}

async function deactivate(
  tx: DBTransaction,
  actorId: string,
  holder: Awaited<ReturnType<typeof lockActive>>[number],
  alasan: string,
) {
  const [target] = await tx.select({ nama: users.namaLengkap }).from(users).where(eq(users.id, holder.userId)).limit(1);
  await tx.update(performanceAccess).set({ isActive: false }).where(eq(performanceAccess.userId, holder.userId));
  await record(tx, { userId: actorId }, {
    aksi: "access_revoked",
    entitasId: holder.userId,
    detail: { userId: holder.userId, nama: target!.nama, peran: holder.peran, alasan },
  });
}

/** Menunjuk pemegang peran; pemegang lama peran alur otomatis dicabut dalam transaksi yang sama. */
export async function assignAccess(executor: Executor, actorId: string, input: AccessAssignInput) {
  return executor.transaction(async (tx) => {
    const active = await lockActive(tx);
    const [target] = await tx.select({ id: users.id, nama: users.namaLengkap, isSuperAdmin: users.isSuperAdmin, accountKind: users.accountKind })
      .from(users).where(and(eq(users.id, input.userId), eq(users.isActive, true), eligible)).for("share");
    if (!target) throw new PerformanceError("Akun tidak ditemukan, tidak aktif, atau bukan pegawai.");
    if (input.peran === "pemantau" && !target.isSuperAdmin) {
      throw new PerformanceError("Peran Pemantau hanya untuk super admin.");
    }
    if (input.peran !== "pemantau" && !["employee", "test"].includes(target.accountKind)) {
      throw new PerformanceError("Peran ini hanya untuk akun pegawai.");
    }
    const held = active.find((row) => row.userId === target.id);
    if (held) throw new PerformanceError("Akun ini sudah memegang akses penilaian. Cabut dulu peran lamanya.");
    // Pemegang akses tidak boleh membaca atau mengubah penilaian dirinya yang masih berjalan.
    const [unfinished] = await tx.select({ id: performanceAssessment.id }).from(performanceAssessment)
      .where(and(eq(performanceAssessment.subjectUserId, target.id), ne(performanceAssessment.status, "acknowledged"))).limit(1);
    if (unfinished) throw new PerformanceError("Penilaian untuk orang ini belum selesai, sehingga belum bisa memegang akses.");

    if (input.peran !== "pemantau") {
      const previous = active.find((row) => row.peran === input.peran);
      if (previous) await deactivate(tx, actorId, previous, input.alasan);
    }
    await tx.insert(performanceAccess).values({ userId: target.id, peran: input.peran })
      .onConflictDoUpdate({ target: performanceAccess.userId, set: { peran: input.peran, isActive: true, createdAt: new Date() } });
    await record(tx, { userId: actorId }, {
      aksi: "access_granted",
      entitasId: target.id,
      detail: { userId: target.id, nama: target.nama, peran: input.peran, alasan: input.alasan },
    });
    return { userId: target.id };
  });
}

export async function revokeAccess(executor: Executor, actorId: string, input: AccessRevokeInput) {
  return executor.transaction(async (tx) => {
    const holder = (await lockActive(tx)).find((row) => row.userId === input.userId);
    if (!holder) throw new PerformanceError("Akun ini tidak memegang akses penilaian.");
    await deactivate(tx, actorId, holder, input.alasan);
    return { userId: holder.userId };
  });
}
