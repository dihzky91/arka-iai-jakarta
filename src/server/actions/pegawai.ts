"use server";

import { and, asc, desc, eq, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";
import { revalidatePath, updateTag } from "next/cache";
import { RBAC_CACHE_TAG } from "@/lib/rbac/capabilities";
import { db } from "@/server/db";
import { writeAuditLog } from "@/server/lib/audit";
import {
  users,
  account,
  session as sessionTable,
  pegawaiBiodata,
  pegawaiKeluarga,
  pegawaiKelengkapan,
  pegawaiKesehatan,
  pegawaiPendidikan,
  pegawaiPernyataanIntegritas,
  pegawaiRiwayatPekerjaan,
  divisi,
  auditLog,
  userInvitations,
  pejabatPenandatangan,
  suratKeluar,
  suratMasuk,
  disposisi,
  notifications,
  notificationEvents,
  notificationPushSubscriptions,
  notificationPushDeliveries,
  attendanceNotificationRollouts,
  absensiKaryawan,
  attendanceDaySnapshots,
  attendanceGroupMemberships,
  attendanceRosterDays,
} from "@/server/db/schema";
import { auth, type AuthSession } from "@/server/auth";
import { env } from "@/lib/env";
import {
  pegawaiCreateSchema,
  pegawaiUpdateSchema,
  pegawaiDeleteSchema,
  biodataSchema,
  keluargaCreateSchema,
  keluargaUpdateSchema,
  keluargaDeleteSchema,
  pendidikanCreateSchema,
  pendidikanUpdateSchema,
  pendidikanDeleteSchema,
  pekerjaanCreateSchema,
  pekerjaanUpdateSchema,
  pekerjaanDeleteSchema,
  kesehatanSchema,
  integritasSchema,
  kelengkapanSchema,
} from "@/lib/validators/pegawai.schema";
import { requireCapability, requirePermission, requireSession, getCurrentUserAccess } from "./auth";
import { employeeExists, employeeIdentity } from "@/server/lib/employee-identity";
import { inviteUser } from "./invitations";
import {
  isPerformanceAccount,
  PROTECTED_ACCOUNT_MESSAGE,
} from "@/server/lib/performance/account-protection";

/**
 * Otorisasi untuk aksi sub-entitas pegawai.
 * Admin / super admin / user dengan capability pegawai:manage boleh edit siapa saja.
 * Pegawai biasa hanya boleh edit data miliknya sendiri.
 */
async function requirePegawaiSubEntityAccess(
  targetUserId: string,
): Promise<AuthSession> {
  const session = await requireSession();
  const access = await getCurrentUserAccess();
  if (!await employeeExists(targetUserId)) throw new Error("Pegawai tidak ditemukan.");

  if (access?.isSuperAdmin) return session;
  if (access?.capabilities.includes("pegawai:manage")) return session;

  if (session.user.id === targetUserId) return session;

  throw new Error("Forbidden: tidak ada akses untuk mengubah data pegawai lain.");
}

export type PegawaiListRow = {
  id: string;
  namaLengkap: string;
  email: string;
  emailPribadi: string | null;
  noHp: string | null;
  qrContactUrl: string | null;
  role: "admin" | "staff" | "pejabat" | "viewer" | null;
  divisiId: number | null;
  divisiNama: string | null;
  jabatan: string | null;
  levelJabatan: string | null;
  jenisPegawai: string | null;
  tanggalMasuk: string | null;
  isActive: boolean | null;
  createdAt: Date | null;
  updatedAt: Date | null;
  biodataUpdatedAt: Date | null;
};

export async function listPegawai(options?: {
  cursor?: string;
  limit?: number;
}): Promise<{ rows: PegawaiListRow[]; nextCursor: string | null; total: number }> {
  await requirePermission("pegawai", "view");

  const limit = options?.limit ?? 200;
  const cursorDate = options?.cursor ? new Date(options.cursor) : undefined;

  // Total count
  const totalRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users).where(employeeIdentity());
  const total = Number(totalRows[0]?.count ?? 0);

  const rows = await db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      emailPribadi: users.emailPribadi,
      noHp: users.noHp,
      qrContactUrl: users.qrContactUrl,
      role: users.role,
      divisiId: users.divisiId,
      divisiNama: divisi.nama,
      jabatan: users.jabatan,
      levelJabatan: users.levelJabatan,
      jenisPegawai: users.jenisPegawai,
      tanggalMasuk: users.tanggalMasuk,
      isActive: users.isActive,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
      biodataUpdatedAt: pegawaiBiodata.updatedAt,
    })
    .from(users)
    .leftJoin(divisi, eq(users.divisiId, divisi.id))
    .leftJoin(pegawaiBiodata, eq(pegawaiBiodata.userId, users.id))
    .where(and(employeeIdentity(), cursorDate ? lt(users.createdAt, cursorDate) : undefined))
    .orderBy(desc(users.createdAt))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, -1) : rows;
  const nextCursor = hasMore
    ? (data[data.length - 1]!.createdAt?.toISOString() ?? null)
    : null;

  return { rows: data, nextCursor, total };
}

/**
 * Optimized version: fetches pegawai list WITH biodata in a single query
 * instead of N+1 individual getPegawaiById calls.
 */
export async function listPegawaiWithBiodata(options?: {
  cursor?: string;
  limit?: number;
}): Promise<{
  rows: (PegawaiListRow & { biodata: typeof pegawaiBiodata.$inferSelect | null })[];
  nextCursor: string | null;
  total: number;
}> {
  await requirePermission("pegawai", "view");

  const limit = options?.limit ?? 200;
  const cursorDate = options?.cursor ? new Date(options.cursor) : undefined;

  const totalRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users).where(employeeIdentity());
  const total = Number(totalRows[0]?.count ?? 0);

  const rows = await db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      emailPribadi: users.emailPribadi,
      noHp: users.noHp,
      qrContactUrl: users.qrContactUrl,
      role: users.role,
      divisiId: users.divisiId,
      divisiNama: divisi.nama,
      jabatan: users.jabatan,
      levelJabatan: users.levelJabatan,
      jenisPegawai: users.jenisPegawai,
      tanggalMasuk: users.tanggalMasuk,
      isActive: users.isActive,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
      biodataUpdatedAt: pegawaiBiodata.updatedAt,
      // Biodata fields
      biodataId: pegawaiBiodata.id,
      biodataUserId: pegawaiBiodata.userId,
      noKtp: pegawaiBiodata.noKtp,
      gender: pegawaiBiodata.gender,
      statusPernikahan: pegawaiBiodata.statusPernikahan,
      tempatLahir: pegawaiBiodata.tempatLahir,
      tanggalLahir: pegawaiBiodata.tanggalLahir,
      alamatTinggal: pegawaiBiodata.alamatTinggal,
      kodePos: pegawaiBiodata.kodePos,
      provinsi: pegawaiBiodata.provinsi,
      kotaKabupaten: pegawaiBiodata.kotaKabupaten,
      alamatKtp: pegawaiBiodata.alamatKtp,
    })
    .from(users)
    .leftJoin(divisi, eq(users.divisiId, divisi.id))
    .leftJoin(pegawaiBiodata, eq(pegawaiBiodata.userId, users.id))
    .where(and(employeeIdentity(), cursorDate ? lt(users.createdAt, cursorDate) : undefined))
    .orderBy(desc(users.createdAt))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, -1) : rows;
  const nextCursor = hasMore
    ? (data[data.length - 1]!.createdAt?.toISOString() ?? null)
    : null;

  const result = data.map((row) => ({
    id: row.id,
    namaLengkap: row.namaLengkap,
    email: row.email,
    emailPribadi: row.emailPribadi,
    noHp: row.noHp,
    qrContactUrl: row.qrContactUrl,
    role: row.role,
    divisiId: row.divisiId,
    divisiNama: row.divisiNama,
    jabatan: row.jabatan,
    levelJabatan: row.levelJabatan,
    jenisPegawai: row.jenisPegawai,
    tanggalMasuk: row.tanggalMasuk,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    biodataUpdatedAt: row.biodataUpdatedAt,
    biodata: row.biodataId
      ? {
          id: row.biodataId,
          userId: row.biodataUserId!,
          noKtp: row.noKtp,
          gender: row.gender,
          statusPernikahan: row.statusPernikahan,
          tempatLahir: row.tempatLahir,
          tanggalLahir: row.tanggalLahir,
          alamatTinggal: row.alamatTinggal,
          kodePos: row.kodePos,
          provinsi: row.provinsi,
          kotaKabupaten: row.kotaKabupaten,
          alamatKtp: row.alamatKtp,
          updatedAt: row.biodataUpdatedAt,
        }
      : null,
  }));

  return { rows: result, nextCursor, total };
}

export async function getPegawaiById(id: string) {
  await requirePegawaiSubEntityAccess(id);
  const [user] = await db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      emailPribadi: users.emailPribadi,
      noHp: users.noHp,
      qrContactUrl: users.qrContactUrl,
      role: users.role,
      divisiId: users.divisiId,
      divisiNama: divisi.nama,
      jabatan: users.jabatan,
      levelJabatan: users.levelJabatan,
      jenisPegawai: users.jenisPegawai,
      tanggalMasuk: users.tanggalMasuk,
      isActive: users.isActive,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .leftJoin(divisi, eq(users.divisiId, divisi.id))
    .where(eq(users.id, id));
  const [biodata] = await db
    .select()
    .from(pegawaiBiodata)
    .where(eq(pegawaiBiodata.userId, id));
  return { user: user ?? null, biodata: biodata ?? null };
}

// Sentinel placeholder untuk kolom account.password sebelum user mengaktivasi.
// Sengaja BUKAN format hash valid sehingga semua percobaan sign-in akan gagal
// sampai user men-set kata sandi via email aktivasi.
const PENDING_INVITE_PASSWORD = "PENDING_INVITE";

export async function createPegawai(data: unknown) {
  const parsed = pegawaiCreateSchema.parse(data);
  const session = await requirePermission("pegawai", "create");
  if (!parsed.roleId && parsed.role !== "staff") {
    await requireCapability("users:manage");
    if (parsed.role === "admin" && session.user.isSuperAdmin !== true) {
      return { ok: false as const, error: "Hanya super admin yang dapat menetapkan role admin." };
    }
  }

  // Pastikan email belum dipakai (selain unique constraint DB).
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, parsed.email))
    .limit(1);

  if (existing.length > 0) {
    return {
      ok: false as const,
      error: "Email tersebut sudah dipakai oleh pegawai lain.",
    };
  }

  // Jika roleId disediakan, gunakan inviteUser untuk unified flow
  // (membuat userInvitations record, account, dan kirim email).
  // Jika tidak, fallback ke flow lama (legacy role string).
  if (parsed.roleId) {
    const inviteResult = await inviteUser({
      email: parsed.email,
      namaLengkap: parsed.namaLengkap,
      roleId: parsed.roleId,
      divisiId: parsed.divisiId,
      jabatan: parsed.jabatan,
      noHp: parsed.noHp ?? undefined,
      deliveryChannel: parsed.noHp ? "whatsapp" : "email",
      accountKind: "employee",
    });

    if (!inviteResult.ok) {
      return { ok: false as const, error: inviteResult.error };
    }

    // Update field tambahan yang tidak dihandle inviteUser
    const hasExtraFields =
      parsed.emailPribadi || parsed.noHp || parsed.levelJabatan ||
      parsed.jenisPegawai || parsed.tanggalMasuk;

    if (hasExtraFields) {
      await db
        .update(users)
        .set({
          emailPribadi: parsed.emailPribadi ?? null,
          noHp: parsed.noHp ?? null,
          levelJabatan: parsed.levelJabatan ?? null,
          jenisPegawai: parsed.jenisPegawai ?? null,
          tanggalMasuk: parsed.tanggalMasuk ?? null,
        })
        .where(eq(users.email, parsed.email));
    }

    // Audit log khusus pegawai (di atas INVITE_USER yang ditulis inviteUser)
    await writeAuditLog({
      userId: session.user.id,
      aksi: "CREATE_PEGAWAI",
      entitasType: "users",
      entitasId: inviteResult.data.id,
      detail: {
        email: parsed.email,
        namaLengkap: parsed.namaLengkap,
        roleId: parsed.roleId,
        inviteSent: inviteResult.inviteSent,
        viaUnifiedFlow: true,
      },
    });

    revalidatePath("/pegawai");
    return { ok: true as const, inviteSent: inviteResult.inviteSent };
  }

  // ── Fallback: flow lama tanpa roleId (legacy) ──
  // Buat user row + account dalam satu transaction.
  const row = await db.transaction(async (tx) => {
    const userId = crypto.randomUUID();
    const [userRow] = await tx
      .insert(users)
      .values({ id: userId, ...parsed, accountKind: "employee" })
      .returning();

    await tx.insert(account).values({
      id: crypto.randomUUID(),
      accountId: userId,
      providerId: "credential",
      userId,
      password: PENDING_INVITE_PASSWORD,
    });

    return userRow!;
  });

  // Side effects di luar transaction (email, audit log)
  let inviteSent = true;
  try {
    await auth.api.requestPasswordReset({
      body: {
        email: parsed.email,
        redirectTo: `${env.BETTER_AUTH_URL}/reset-password?invite=1`,
      },
    });
  } catch (err) {
    inviteSent = false;
    console.error("[createPegawai] Gagal kirim invite email:", err);
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "CREATE_PEGAWAI",
    entitasType: "users",
    entitasId: row.id,
    detail: {
      email: parsed.email,
      namaLengkap: parsed.namaLengkap,
      inviteSent,
      viaUnifiedFlow: false,
    },
  });

  revalidatePath("/pegawai");
  return { ok: true as const, data: row, inviteSent };
}

export async function updatePegawai(data: unknown) {
  const parsed = pegawaiUpdateSchema.parse(data);
  const session = await requirePermission("pegawai", "update");

  const [existing] = await db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      isSuperAdmin: users.isSuperAdmin,
      isActive: users.isActive,
    })
    .from(users)
    .where(and(eq(users.id, parsed.id), employeeIdentity()))
    .limit(1);

  if (!existing) {
    return { ok: false as const, error: "Pegawai tidak ditemukan." };
  }

  if (parsed.role !== existing.role) {
    await requireCapability("users:manage");
  }
  const editingAdminAccess =
    (parsed.role !== existing.role && (parsed.role === "admin" || existing.role === "admin")) ||
    (parsed.isActive === false && (existing.isSuperAdmin || existing.role === "admin"));
  if (editingAdminAccess && session.user.isSuperAdmin !== true) {
    return { ok: false as const, error: "Hanya super admin yang dapat mengubah akses admin." };
  }
  if (parsed.isActive === false && existing.id === session.user.id) {
    return { ok: false as const, error: "Anda tidak dapat menonaktifkan akun sendiri." };
  }

  const normalizedEmail = parsed.email.trim().toLowerCase();
  const [duplicate] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        sql`lower(${users.email}) = ${normalizedEmail}`,
        ne(users.id, parsed.id),
      ),
    )
    .limit(1);

  if (duplicate) {
    return { ok: false as const, error: "Email sudah digunakan." };
  }

  if ((normalizedEmail !== existing.email.trim().toLowerCase() || parsed.isActive !== existing.isActive) &&
    await isPerformanceAccount(existing.id)) {
    return { ok: false as const, error: PROTECTED_ACCOUNT_MESSAGE };
  }

  try {
    const oldEmailLower = existing.email.trim().toLowerCase();
    const row = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(users)
        .set({
          namaLengkap: parsed.namaLengkap,
          email: normalizedEmail,
          emailPribadi: parsed.emailPribadi,
          noHp: parsed.noHp,
          role: parsed.role,
          divisiId: parsed.divisiId,
          jabatan: parsed.jabatan,
          levelJabatan: parsed.levelJabatan,
          jenisPegawai: parsed.jenisPegawai,
          tanggalMasuk: parsed.tanggalMasuk,
          isActive: parsed.isActive,
          updatedAt: new Date(),
        })
        .where(and(eq(users.id, parsed.id), employeeIdentity()))
        .returning();

      if (updated?.isActive === false) {
        await tx.delete(sessionTable).where(eq(sessionTable.userId, updated.id));
        if (existing.isActive !== false) {
          await tx.update(userInvitations).set({ status: "cancelled" }).where(and(
            sql`lower(${userInvitations.email}) = ${oldEmailLower}`,
            eq(userInvitations.status, "pending"),
          ));
        }
      }

      if (oldEmailLower !== normalizedEmail) {
        await tx
          .update(userInvitations)
          .set({ email: normalizedEmail })
          .where(
            and(
              sql`lower(${userInvitations.email}) = ${oldEmailLower}`,
              inArray(userInvitations.status, ["pending", "expired"]),
            ),
          );
      }

      return updated;
    });

    if (!row) {
      return { ok: false as const, error: "Pegawai tidak ditemukan." };
    }

    await writeAuditLog({
      userId: session.user.id,
      aksi: "UPDATE_PEGAWAI",
      entitasType: "users",
      entitasId: row.id,
      detail: {
        email: normalizedEmail,
        ...(oldEmailLower !== normalizedEmail ? { oldEmail: existing.email } : {}),
        namaLengkap: parsed.namaLengkap,
      },
    });

    updateTag(RBAC_CACHE_TAG);
    revalidatePath("/pegawai");
    revalidatePath("/pengaturan");
    return { ok: true as const, data: row };
  } catch (err) {
    if (err instanceof Error && err.message.includes("unique")) {
      return { ok: false as const, error: "Email sudah digunakan." };
    }
    throw err;
  }
}

export async function deletePegawai(data: unknown) {
  const parsed = pegawaiDeleteSchema.parse(data);
  const session = await requirePermission("pegawai", "delete");

  if (session.user.id === parsed.id) {
    return {
      ok: false as const,
      error: "Akun yang sedang aktif tidak dapat dihapus.",
    };
  }

  const [target] = await db
    .select({ id: users.id, namaLengkap: users.namaLengkap, email: users.email })
    .from(users)
    .where(and(eq(users.id, parsed.id), employeeIdentity()));

  if (!target) {
    return { ok: false as const, error: "Pegawai tidak ditemukan." };
  }

  if (await isPerformanceAccount(target.id)) {
    return { ok: false as const, error: PROTECTED_ACCOUNT_MESSAGE };
  }

  // ── Validasi referensi sebelum hard delete ──

  // 1. Cek pejabat penandatangan aktif
  const [activePejabat] = await db
    .select({ id: pejabatPenandatangan.id })
    .from(pejabatPenandatangan)
    .where(
      and(
        eq(pejabatPenandatangan.userId, parsed.id),
        eq(pejabatPenandatangan.isActive, true),
      ),
    )
    .limit(1);

  // 2. Cek disposisi (sebagai pengirim atau penerima)
  const disposisiRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(disposisi)
    .where(eq(disposisi.dariUserId, parsed.id));
  const disposisiKepadaRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(disposisi)
    .where(eq(disposisi.kepadaUserId, parsed.id));
  const disposisiCount = disposisiRows[0]?.count ?? 0;
  const disposisiKepadaCount = disposisiKepadaRows[0]?.count ?? 0;

  // 3. Cek surat keluar (sebagai pembuat atau penyetuju)
  const suratKeluarRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(suratKeluar)
    .where(eq(suratKeluar.dibuatOleh, parsed.id));
  const suratKeluarCount = suratKeluarRows[0]?.count ?? 0;

  // 4. Cek surat keputusan (sebagai pembuat, di surat_keluar)
  const suratKeputusanRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(suratKeluar)
    .where(and(eq(suratKeluar.dibuatOleh, parsed.id), eq(suratKeluar.jenisSurat, "keputusan")));
  const suratKeputusanCount = suratKeputusanRows[0]?.count ?? 0;

  // 5. Cek surat MoU (sebagai pembuat, di surat_keluar)
  const suratMouRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(suratKeluar)
    .where(and(eq(suratKeluar.dibuatOleh, parsed.id), eq(suratKeluar.jenisSurat, "mou")));
  const suratMouCount = suratMouRows[0]?.count ?? 0;

  // 6. F2-REV-05: Cek riwayat snapshot absensi (retensi immutable sesuai persetujuan pemilik)
  const attendanceSnapshotRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(attendanceDaySnapshots)
    .where(eq(attendanceDaySnapshots.userId, parsed.id));
  const attendanceSnapshotCount = attendanceSnapshotRows[0]?.count ?? 0;

  const linkedSnapshotAttendanceRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(absensiKaryawan)
    .where(
      and(
        eq(absensiKaryawan.userId, parsed.id),
        isNotNull(absensiKaryawan.attendanceSnapshotId),
      ),
    );
  const linkedSnapshotAttendanceCount =
    linkedSnapshotAttendanceRows[0]?.count ?? 0;

  if (activePejabat) {
    return {
      ok: false as const,
      error:
        "Pegawai masih tercatat sebagai pejabat penandatangan aktif. Nonaktifkan pejabat terlebih dahulu, atau gunakan Nonaktifkan Pegawai.",
    };
  }

  const totalDisposisi = Number(disposisiCount) + Number(disposisiKepadaCount);
  if (totalDisposisi > 0) {
    return {
      ok: false as const,
      error: `Pegawai terlibat dalam ${totalDisposisi} disposisi. Hapus permanen diblokir. Gunakan Nonaktifkan Pegawai.`,
    };
  }

  const totalSurat = Number(suratKeluarCount);
  if (totalSurat > 0) {
    return {
      ok: false as const,
      error: `Pegawai terkait dengan ${totalSurat} dokumen surat. Hapus permanen diblokir. Gunakan Nonaktifkan Pegawai.`,
    };
  }

  const totalSnapshots =
    Number(attendanceSnapshotCount) + Number(linkedSnapshotAttendanceCount);
  if (totalSnapshots > 0) {
    return {
      ok: false as const,
      error: `Pegawai memiliki riwayat snapshot absensi (${Math.max(Number(attendanceSnapshotCount), Number(linkedSnapshotAttendanceCount))} catatan). Hapus permanen diblokir. Gunakan Nonaktifkan Pegawai.`,
    };
  }

  // ── Jika aman, lanjut hard delete ──

  // Semua DELETE dalam satu transaction — atomic: semua atau tidak sama sekali.
  const txResult = await db.transaction(async (tx) => {
    // Re-verifikasi snapshot di dalam transaksi setelah lock user (mencegah race pembentukan snapshot)
    const userLockQuery = tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, parsed.id));
    if (typeof (userLockQuery as { for?: unknown }).for === "function") {
      await (userLockQuery as unknown as { for: (mode: "update") => Promise<unknown> }).for("update");
    } else {
      await userLockQuery;
    }

    const [txSnap] = await tx
      .select({ id: attendanceDaySnapshots.id })
      .from(attendanceDaySnapshots)
      .where(eq(attendanceDaySnapshots.userId, parsed.id))
      .limit(1);
    const [txLinkedAbsensi] = await tx
      .select({ id: absensiKaryawan.id })
      .from(absensiKaryawan)
      .where(
        and(
          eq(absensiKaryawan.userId, parsed.id),
          isNotNull(absensiKaryawan.attendanceSnapshotId),
        ),
      )
      .limit(1);
    if (txSnap || txLinkedAbsensi) {
      return {
        ok: false as const,
        error:
          "Pegawai memiliki riwayat snapshot absensi. Hapus permanen diblokir. Gunakan Nonaktifkan Pegawai.",
      };
    }

    // Hapus sub-entitas pegawai
    await tx.delete(pegawaiKeluarga).where(eq(pegawaiKeluarga.userId, parsed.id));
    await tx.delete(pegawaiPendidikan).where(eq(pegawaiPendidikan.userId, parsed.id));
    await tx
      .delete(pegawaiRiwayatPekerjaan)
      .where(eq(pegawaiRiwayatPekerjaan.userId, parsed.id));
    await tx.delete(pegawaiBiodata).where(eq(pegawaiBiodata.userId, parsed.id));
    await tx.delete(pegawaiKelengkapan).where(eq(pegawaiKelengkapan.userId, parsed.id));
    await tx.delete(pegawaiKesehatan).where(eq(pegawaiKesehatan.userId, parsed.id));
    await tx
      .delete(pegawaiPernyataanIntegritas)
      .where(eq(pegawaiPernyataanIntegritas.userId, parsed.id));

    // Bersihkan keanggotaan & roster absensi untuk akun tanpa snapshot
    await tx
      .delete(attendanceRosterDays)
      .where(eq(attendanceRosterDays.userId, parsed.id));
    await tx
      .delete(attendanceGroupMemberships)
      .where(eq(attendanceGroupMemberships.userId, parsed.id));

    // Bersihkan artefak notifikasi & push binding milik akun yang memenuhi syarat hard delete
    const userEventRows = await tx
      .select({ id: notificationEvents.id })
      .from(notificationEvents)
      .where(eq(notificationEvents.userId, parsed.id));
    const userSubRows = await tx
      .select({ id: notificationPushSubscriptions.id })
      .from(notificationPushSubscriptions)
      .where(eq(notificationPushSubscriptions.userId, parsed.id));

    const userEventIds = userEventRows.map((row) => row.id);
    const userSubIds = userSubRows.map((row) => row.id);

    if (userEventIds.length > 0) {
      await tx
        .delete(notificationPushDeliveries)
        .where(inArray(notificationPushDeliveries.eventId, userEventIds));
    }
    if (userSubIds.length > 0) {
      await tx
        .delete(notificationPushDeliveries)
        .where(inArray(notificationPushDeliveries.subscriptionId, userSubIds));
    }
    await tx.delete(notifications).where(eq(notifications.userId, parsed.id));
    await tx
      .delete(notificationPushSubscriptions)
      .where(eq(notificationPushSubscriptions.userId, parsed.id));
    await tx
      .delete(notificationEvents)
      .where(eq(notificationEvents.userId, parsed.id));
    await tx
      .update(attendanceNotificationRollouts)
      .set({ updatedBy: null })
      .where(eq(attendanceNotificationRollouts.updatedBy, parsed.id));

    // Hapus auth account & invitation records sebelum hapus user
    await tx.delete(account).where(eq(account.userId, parsed.id));
    await tx.delete(userInvitations).where(eq(userInvitations.email, target.email));

    await tx.delete(users).where(eq(users.id, parsed.id));
    return { ok: true as const };
  });

  if (!txResult.ok) {
    return txResult;
  }

  // Side effects di luar transaction
  await writeAuditLog({
    userId: session.user.id,
    aksi: "DELETE_PEGAWAI",
    entitasType: "users",
    entitasId: parsed.id,
    detail: { email: target.email, namaLengkap: target.namaLengkap },
  });

  revalidatePath("/pegawai");
  return { ok: true as const };
}

// â”€â”€â”€ Keluarga â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type KeluargaRow = typeof pegawaiKeluarga.$inferSelect;

export async function listKeluarga(userId: string): Promise<KeluargaRow[]> {
  await requirePegawaiSubEntityAccess(userId);
  return db
    .select()
    .from(pegawaiKeluarga)
    .where(eq(pegawaiKeluarga.userId, userId))
    .orderBy(asc(pegawaiKeluarga.createdAt));
}

export async function createKeluarga(data: unknown) {
  const parsed = keluargaCreateSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  const [row] = await db.insert(pegawaiKeluarga).values(parsed).returning();

  await writeAuditLog({
    userId: session.user.id,
    aksi: "CREATE_PEGAWAI_KELUARGA",
    entitasType: "pegawai_keluarga",
    entitasId: String(row!.id),
    detail: { userId: parsed.userId, hubungan: parsed.hubungan, namaAnggota: parsed.namaAnggota },
  });

  revalidatePath("/pegawai");
  return { ok: true as const, data: row! };
}

export async function updateKeluarga(data: unknown) {
  const parsed = keluargaUpdateSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  const [row] = await db
    .update(pegawaiKeluarga)
    .set({ hubungan: parsed.hubungan, namaAnggota: parsed.namaAnggota, tempatLahir: parsed.tempatLahir, tanggalLahir: parsed.tanggalLahir, pekerjaan: parsed.pekerjaan })
    .where(eq(pegawaiKeluarga.id, parsed.id))
    .returning();

  if (!row) return { ok: false as const, error: "Data tidak ditemukan." };

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPDATE_PEGAWAI_KELUARGA",
    entitasType: "pegawai_keluarga",
    entitasId: String(parsed.id),
    detail: { userId: parsed.userId, hubungan: parsed.hubungan, namaAnggota: parsed.namaAnggota },
  });

  revalidatePath("/pegawai");
  return { ok: true as const, data: row };
}

export async function deleteKeluarga(data: unknown) {
  const parsed = keluargaDeleteSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  await db.delete(pegawaiKeluarga).where(eq(pegawaiKeluarga.id, parsed.id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "DELETE_PEGAWAI_KELUARGA",
    entitasType: "pegawai_keluarga",
    entitasId: String(parsed.id),
    detail: { userId: parsed.userId },
  });

  revalidatePath("/pegawai");
  return { ok: true as const };
}

// â”€â”€â”€ Pendidikan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type PendidikanRow = typeof pegawaiPendidikan.$inferSelect;

export async function listPendidikan(userId: string): Promise<PendidikanRow[]> {
  await requirePegawaiSubEntityAccess(userId);
  return db
    .select()
    .from(pegawaiPendidikan)
    .where(eq(pegawaiPendidikan.userId, userId))
    .orderBy(asc(pegawaiPendidikan.tahunMasuk));
}

export async function createPendidikan(data: unknown) {
  const parsed = pendidikanCreateSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  const [row] = await db.insert(pegawaiPendidikan).values(parsed).returning();

  await writeAuditLog({
    userId: session.user.id,
    aksi: "CREATE_PEGAWAI_PENDIDIKAN",
    entitasType: "pegawai_pendidikan",
    entitasId: String(row!.id),
    detail: { userId: parsed.userId, jenjang: parsed.jenjang, namaInstitusi: parsed.namaInstitusi },
  });

  revalidatePath("/pegawai");
  return { ok: true as const, data: row! };
}

export async function updatePendidikan(data: unknown) {
  const parsed = pendidikanUpdateSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  const [row] = await db
    .update(pegawaiPendidikan)
    .set({ jenjang: parsed.jenjang, namaInstitusi: parsed.namaInstitusi, jurusan: parsed.jurusan, tahunMasuk: parsed.tahunMasuk, tahunLulus: parsed.tahunLulus })
    .where(eq(pegawaiPendidikan.id, parsed.id))
    .returning();

  if (!row) return { ok: false as const, error: "Data tidak ditemukan." };

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPDATE_PEGAWAI_PENDIDIKAN",
    entitasType: "pegawai_pendidikan",
    entitasId: String(parsed.id),
    detail: { userId: parsed.userId, jenjang: parsed.jenjang, namaInstitusi: parsed.namaInstitusi },
  });

  revalidatePath("/pegawai");
  return { ok: true as const, data: row };
}

export async function deletePendidikan(data: unknown) {
  const parsed = pendidikanDeleteSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  await db.delete(pegawaiPendidikan).where(eq(pegawaiPendidikan.id, parsed.id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "DELETE_PEGAWAI_PENDIDIKAN",
    entitasType: "pegawai_pendidikan",
    entitasId: String(parsed.id),
    detail: { userId: parsed.userId },
  });

  revalidatePath("/pegawai");
  return { ok: true as const };
}

// â”€â”€â”€ Pekerjaan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type PekerjaanRow = typeof pegawaiRiwayatPekerjaan.$inferSelect;

export async function listPekerjaan(userId: string): Promise<PekerjaanRow[]> {
  await requirePegawaiSubEntityAccess(userId);
  return db
    .select()
    .from(pegawaiRiwayatPekerjaan)
    .where(eq(pegawaiRiwayatPekerjaan.userId, userId))
    .orderBy(asc(pegawaiRiwayatPekerjaan.tanggalMulai));
}

export async function createPekerjaan(data: unknown) {
  const parsed = pekerjaanCreateSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  const [row] = await db.insert(pegawaiRiwayatPekerjaan).values(parsed).returning();

  await writeAuditLog({
    userId: session.user.id,
    aksi: "CREATE_PEGAWAI_PEKERJAAN",
    entitasType: "pegawai_riwayat_pekerjaan",
    entitasId: String(row!.id),
    detail: { userId: parsed.userId, namaPerusahaan: parsed.namaPerusahaan, jabatan: parsed.jabatan },
  });

  revalidatePath("/pegawai");
  return { ok: true as const, data: row! };
}

export async function updatePekerjaan(data: unknown) {
  const parsed = pekerjaanUpdateSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  const [row] = await db
    .update(pegawaiRiwayatPekerjaan)
    .set({ namaPerusahaan: parsed.namaPerusahaan, jabatan: parsed.jabatan, tanggalMulai: parsed.tanggalMulai, tanggalSelesai: parsed.tanggalSelesai, keterangan: parsed.keterangan })
    .where(eq(pegawaiRiwayatPekerjaan.id, parsed.id))
    .returning();

  if (!row) return { ok: false as const, error: "Data tidak ditemukan." };

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPDATE_PEGAWAI_PEKERJAAN",
    entitasType: "pegawai_riwayat_pekerjaan",
    entitasId: String(parsed.id),
    detail: { userId: parsed.userId, namaPerusahaan: parsed.namaPerusahaan, jabatan: parsed.jabatan },
  });

  revalidatePath("/pegawai");
  return { ok: true as const, data: row };
}

export async function deletePekerjaan(data: unknown) {
  const parsed = pekerjaanDeleteSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  await db.delete(pegawaiRiwayatPekerjaan).where(eq(pegawaiRiwayatPekerjaan.id, parsed.id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "DELETE_PEGAWAI_PEKERJAAN",
    entitasType: "pegawai_riwayat_pekerjaan",
    entitasId: String(parsed.id),
    detail: { userId: parsed.userId },
  });

  revalidatePath("/pegawai");
  return { ok: true as const };
}

// â”€â”€â”€ Kesehatan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type KesehatanRow = typeof pegawaiKesehatan.$inferSelect;

export async function getKesehatan(userId: string): Promise<KesehatanRow | null> {
  await requirePegawaiSubEntityAccess(userId);
  const [row] = await db
    .select()
    .from(pegawaiKesehatan)
    .where(eq(pegawaiKesehatan.userId, userId));
  return row ?? null;
}

export async function upsertKesehatan(data: unknown) {
  const parsed = kesehatanSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  const existing = await db.select().from(pegawaiKesehatan).where(eq(pegawaiKesehatan.userId, parsed.userId));
  const isUpdate = !!existing[0];
  if (isUpdate) {
    const [row] = await db.update(pegawaiKesehatan).set({ ...parsed, updatedAt: new Date() }).where(eq(pegawaiKesehatan.userId, parsed.userId)).returning();

    await writeAuditLog({
      userId: session.user.id,
      aksi: "UPSERT_PEGAWAI_KESEHATAN",
      entitasType: "pegawai_kesehatan",
      entitasId: String(row!.id),
      detail: { userId: parsed.userId, operation: "update" },
    });

    revalidatePath("/pegawai");
    return row!;
  }
  const [row] = await db.insert(pegawaiKesehatan).values(parsed).returning();

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPSERT_PEGAWAI_KESEHATAN",
    entitasType: "pegawai_kesehatan",
    entitasId: String(row!.id),
    detail: { userId: parsed.userId, operation: "create" },
  });

  revalidatePath("/pegawai");
  return row!;
}

// â”€â”€â”€ Integritas â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type IntegritasRow = typeof pegawaiPernyataanIntegritas.$inferSelect;

export async function getIntegritas(userId: string): Promise<IntegritasRow | null> {
  await requirePegawaiSubEntityAccess(userId);
  const [row] = await db
    .select()
    .from(pegawaiPernyataanIntegritas)
    .where(eq(pegawaiPernyataanIntegritas.userId, userId));
  return row ?? null;
}

export async function upsertIntegritas(data: unknown) {
  const parsed = integritasSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  const existing = await db.select().from(pegawaiPernyataanIntegritas).where(eq(pegawaiPernyataanIntegritas.userId, parsed.userId));
  const isUpdate = !!existing[0];
  if (isUpdate) {
    const [row] = await db.update(pegawaiPernyataanIntegritas).set({ ...parsed }).where(eq(pegawaiPernyataanIntegritas.userId, parsed.userId)).returning();

    await writeAuditLog({
      userId: session.user.id,
      aksi: "UPSERT_PEGAWAI_INTEGRITAS",
      entitasType: "pegawai_pernyataan_integritas",
      entitasId: String(row!.id),
      detail: { userId: parsed.userId, operation: "update" },
    });

    revalidatePath("/pegawai");
    return row!;
  }
  const [row] = await db.insert(pegawaiPernyataanIntegritas).values(parsed).returning();

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPSERT_PEGAWAI_INTEGRITAS",
    entitasType: "pegawai_pernyataan_integritas",
    entitasId: String(row!.id),
    detail: { userId: parsed.userId, operation: "create" },
  });

  revalidatePath("/pegawai");
  return row!;
}

// â”€â”€â”€ Kelengkapan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type KelengkapanRow = typeof pegawaiKelengkapan.$inferSelect;

export async function getKelengkapan(userId: string): Promise<KelengkapanRow | null> {
  await requirePegawaiSubEntityAccess(userId);
  const [row] = await db
    .select()
    .from(pegawaiKelengkapan)
    .where(eq(pegawaiKelengkapan.userId, userId));
  return row ?? null;
}

export async function upsertKelengkapan(data: unknown) {
  const parsed = kelengkapanSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  const existing = await db
    .select()
    .from(pegawaiKelengkapan)
    .where(eq(pegawaiKelengkapan.userId, parsed.userId));

  const isUpdate = !!existing[0];
  if (isUpdate) {
    const [row] = await db
      .update(pegawaiKelengkapan)
      .set({ ...parsed, updatedAt: new Date() })
      .where(eq(pegawaiKelengkapan.userId, parsed.userId))
      .returning();

    await writeAuditLog({
      userId: session.user.id,
      aksi: "UPSERT_PEGAWAI_KELENGKAPAN",
      entitasType: "pegawai_kelengkapan",
      entitasId: String(row!.id),
      detail: { userId: parsed.userId, operation: "update" },
    });

    revalidatePath("/pegawai");
    return row!;
  }

  const [row] = await db.insert(pegawaiKelengkapan).values(parsed).returning();

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPSERT_PEGAWAI_KELENGKAPAN",
    entitasType: "pegawai_kelengkapan",
    entitasId: String(row!.id),
    detail: { userId: parsed.userId, operation: "create" },
  });

  revalidatePath("/pegawai");
  return row!;
}

// â”€â”€â”€ Reference â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function listPegawaiReference() {
  await requireSession();

  return db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      jabatan: users.jabatan,
      divisiId: users.divisiId,
    })
    .from(users)
    .where(inArray(users.role, ["admin", "staff", "pejabat", "viewer"]))
    .orderBy(asc(users.namaLengkap));
}

export async function upsertBiodata(data: unknown) {
  const parsed = biodataSchema.parse(data);
  const session = await requirePegawaiSubEntityAccess(parsed.userId);

  const existing = await db
    .select()
    .from(pegawaiBiodata)
    .where(eq(pegawaiBiodata.userId, parsed.userId));

  const isUpdate = !!existing[0];
  if (isUpdate) {
    const [row] = await db
      .update(pegawaiBiodata)
      .set({ ...parsed, updatedAt: new Date() })
      .where(eq(pegawaiBiodata.userId, parsed.userId))
      .returning();

    await writeAuditLog({
      userId: session.user.id,
      aksi: "UPSERT_PEGAWAI_BIODATA",
      entitasType: "pegawai_biodata",
      entitasId: String(row!.id),
      detail: { userId: parsed.userId, operation: "update" },
    });

    revalidatePath("/pegawai");
    return row!;
  }

  const [row] = await db.insert(pegawaiBiodata).values(parsed).returning();

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPSERT_PEGAWAI_BIODATA",
    entitasType: "pegawai_biodata",
    entitasId: String(row!.id),
    detail: { userId: parsed.userId, operation: "create" },
  });

  revalidatePath("/pegawai");
  return row!;
}
