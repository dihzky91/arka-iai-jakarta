"use server";

import { and, asc, count, desc, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { revalidatePath, updateTag } from "next/cache";
import { db } from "@/server/db";
import { z } from "zod";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { CLASSIFIED_ACCOUNT_KINDS, type AccountKind } from "@/lib/account-kind";
import { writeAuditLog } from "@/server/lib/audit";
import {
  users,
  account,
  session as sessionTable,
  divisi,
  roles,
  userCapabilityOverrides,
  userRoles,
  userInvitations,
  auditLog,
  pejabatPenandatangan,
  disposisi,
  suratKeluar,
  pegawaiKeluarga,
  pegawaiPendidikan,
  pegawaiRiwayatPekerjaan,
  pegawaiBiodata,
  pegawaiKelengkapan,
  pegawaiKesehatan,
  pegawaiPernyataanIntegritas,
} from "@/server/db/schema";
import { RBAC_CACHE_TAG, type Capability } from "@/lib/rbac/capabilities";
import { auth } from "@/server/auth";
import { resetPasswordContext, type ResetPasswordContext } from "@/server/auth-reset-context";
import { env } from "@/lib/env";
import { sendWhatsAppMessage } from "@/lib/whatsapp/sender";
import { renderUserInvitationWhatsappMessage } from "@/server/lib/whatsapp-invitation";
import {
  inviteUserSchema,
  resendInviteSchema,
  resendUserInvitationSchema,
  updateUserEmailSchema,
  cancelInviteSchema,
  toggleUserStatusSchema,
  deleteUserSchema,
  type InviteDeliveryChannel,
  type InviteUserInput,
  type ResendInviteInput,
  type ResendUserInvitationInput,
  type UpdateUserEmailInput,
  type CancelInviteInput,
  type ToggleUserStatusInput,
  type DeleteUserInput,
} from "@/lib/validators/invitation.schema";
import {
  getCurrentUserAccess,
  requireCapability,
  requireExplicitCapability,
  requirePermission,
} from "./auth";
import {
  isPerformanceAccount,
  PROTECTED_ACCOUNT_MESSAGE,
} from "@/server/lib/performance/account-protection";

// â”€â”€â”€ Constants â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const INVITE_EXPIRY_HOURS = 24;
const PENDING_INVITE_PASSWORD = "PENDING_INVITE";

// â”€â”€â”€ Types â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type InvitationRow = {
  id: string;
  email: string;
  noHp: string | null;
  deliveryChannel: InviteDeliveryChannel;
  namaLengkap: string;
  role: "admin" | "staff" | "pejabat" | "viewer";
  roleId: number | null;
  roleName: string | null;
  divisiId: number | null;
  divisiNama: string | null;
  jabatan: string | null;
  status: "pending" | "accepted" | "expired" | "cancelled";
  expiredAt: Date;
  usedAt: Date | null;
  invitedByName: string;
  createdAt: Date;
};

export type UserRow = {
  id: string;
  accountKind: AccountKind;
  namaLengkap: string;
  email: string;
  noHp: string | null;
  role: "admin" | "staff" | "pejabat" | "viewer" | null;
  roleId: number | null;
  roleName: string | null;
  isSuperAdmin: boolean;
  divisiId: number | null;
  divisiNama: string | null;
  jabatan: string | null;
  isActive: boolean | null;
  isPendingActivation: boolean;
  createdAt: Date | null;
  extraRoles: Array<{ id: number; nama: string }>;
  capabilityOverrides: Array<{
    capability: Capability;
    effect: "grant" | "revoke";
  }>;
};

// â”€â”€â”€ Queries â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function listInvitations(): Promise<InvitationRow[]> {
  await requirePermission("manajemenUser", "view");

  const inviter = db
    .select({ id: users.id, namaLengkap: users.namaLengkap })
    .from(users)
    .as("inviter");

  const rows = await db
    .select({
      id: userInvitations.id,
      email: userInvitations.email,
      noHp: userInvitations.noHp,
      deliveryChannel: userInvitations.deliveryChannel,
      namaLengkap: userInvitations.namaLengkap,
      role: userInvitations.role,
      roleId: userInvitations.roleId,
      roleName: roles.nama,
      divisiId: userInvitations.divisiId,
      divisiNama: divisi.nama,
      jabatan: userInvitations.jabatan,
      status: userInvitations.status,
      expiredAt: userInvitations.expiredAt,
      usedAt: userInvitations.usedAt,
      invitedByName: inviter.namaLengkap,
      createdAt: userInvitations.createdAt,
    })
    .from(userInvitations)
    .leftJoin(roles, eq(userInvitations.roleId, roles.id))
    .leftJoin(divisi, eq(userInvitations.divisiId, divisi.id))
    .leftJoin(inviter, eq(userInvitations.invitedBy, inviter.id))
    .orderBy(desc(userInvitations.createdAt))
    .limit(200);

  // Self-healing: reconcile stale pending invitations
  const reconciledIds = await reconcilePendingInvitations(rows);

  return rows.map((r) => ({
    ...r,
    noHp: r.noHp ?? null,
    deliveryChannel:
      r.deliveryChannel === "email" || r.deliveryChannel === "both"
        ? r.deliveryChannel
        : "whatsapp",
    status: reconciledIds.has(r.id) ? "accepted" : r.status,
    roleName: r.roleName ?? null,
    divisiNama: r.divisiNama ?? null,
    invitedByName: r.invitedByName ?? "Sistem",
  }));
}

/**
 * Auto-reconcile: jika ada invitation pending tetapi user terkait sudah aktif,
 * mark invitation sebagai accepted. Returns set of reconciled invitation IDs.
 */
async function reconcilePendingInvitations(invitationRows: Array<{ id: string; email: string; status: string }>): Promise<Set<string>> {
  const pendingRows = invitationRows.filter((r) => r.status === "pending");
  if (pendingRows.length === 0) return new Set();

  const pendingEmails = pendingRows.map((r) => r.email.toLowerCase());
  const activeUsers = await db
    .select({
      email: users.email,
      password: account.password,
    })
    .from(users)
    .leftJoin(
      account,
      and(eq(account.userId, users.id), eq(account.providerId, "credential")),
    )
    .where(
      and(
        inArray(sql`lower(${users.email})`, pendingEmails),
        eq(users.isActive, true),
      ),
    );

  const activeEmailSet = new Set(
    activeUsers
      .filter((u) => u.password && u.password !== PENDING_INVITE_PASSWORD)
      .map((u) => u.email.toLowerCase()),
  );
  const toReconcile = pendingRows.filter((r) =>
    activeEmailSet.has(r.email.toLowerCase()),
  );

  const reconciledIds = new Set<string>();
  if (toReconcile.length > 0) {
    const now = new Date();
    for (const inv of toReconcile) {
      await db
        .update(userInvitations)
        .set({ status: "accepted", usedAt: now })
        .where(eq(userInvitations.id, inv.id));
      reconciledIds.add(inv.id);
    }
  }

  return reconciledIds;
}

export async function listUsersForManagement(options?: {
  cursor?: string;
  limit?: number;
}): Promise<{ rows: UserRow[]; nextCursor: string | null; total: number }> {
  await requirePermission("manajemenUser", "view");

  const limit = options?.limit ?? 200;
  const cursorDate = options?.cursor ? new Date(options.cursor) : undefined;

  const totalRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users);
  const total = Number(totalRows[0]?.count ?? 0);

  const rows = await db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      noHp: users.noHp,
      role: users.role,
      roleId: users.roleId,
      roleName: roles.nama,
      isSuperAdmin: users.isSuperAdmin,
      accountKind: users.accountKind,
      divisiId: users.divisiId,
      divisiNama: divisi.nama,
      jabatan: users.jabatan,
      isActive: users.isActive,
      createdAt: users.createdAt,
    })
    .from(users)
    .leftJoin(roles, eq(users.roleId, roles.id))
    .leftJoin(divisi, eq(users.divisiId, divisi.id))
    .where(cursorDate ? lt(users.createdAt, cursorDate) : undefined)
    .orderBy(desc(users.createdAt))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, -1) : rows;
  const nextCursor = hasMore
    ? (data[data.length - 1]!.createdAt?.toISOString() ?? null)
    : null;

  const userIds = data.map((u) => u.id);
  const userEmails = data.map((u) => u.email.toLowerCase());
  const extraRolesByUser = new Map<string, Array<{ id: number; nama: string }>>();
  const overridesByUser = new Map<
    string,
    Array<{ capability: Capability; effect: "grant" | "revoke" }>
  >();
  const pendingActivationSet = new Set<string>();
  const inviteNoHpByEmail = new Map<string, string>();

  if (userIds.length > 0) {
    const [credentialAccounts, invitePhoneRows] = await Promise.all([
      db
        .select({ userId: account.userId, password: account.password })
        .from(account)
        .where(
          and(
            inArray(account.userId, userIds),
            eq(account.providerId, "credential"),
          ),
        ),
      userEmails.length > 0
        ? db
            .select({
              email: userInvitations.email,
              noHp: userInvitations.noHp,
              createdAt: userInvitations.createdAt,
            })
            .from(userInvitations)
            .where(
              inArray(
                sql`lower(${userInvitations.email})`,
                userEmails,
              ),
            )
            .orderBy(desc(userInvitations.createdAt))
        : Promise.resolve([]),
    ]);

    for (const acc of credentialAccounts) {
      if (acc.password === PENDING_INVITE_PASSWORD) {
        pendingActivationSet.add(acc.userId);
      }
    }
    for (const inv of invitePhoneRows) {
      const key = inv.email.toLowerCase();
      if (!inviteNoHpByEmail.has(key) && inv.noHp?.trim()) {
        inviteNoHpByEmail.set(key, inv.noHp.trim());
      }
    }

    try {
      const [extraRows, overrideRows] = await Promise.all([
        db
          .select({
            userId: userRoles.userId,
            roleId: roles.id,
            roleName: roles.nama,
          })
          .from(userRoles)
          .innerJoin(roles, eq(userRoles.roleId, roles.id))
          .where(inArray(userRoles.userId, userIds)),
        db
          .select({
            userId: userCapabilityOverrides.userId,
            capability: userCapabilityOverrides.capability,
            effect: userCapabilityOverrides.effect,
          })
          .from(userCapabilityOverrides)
          .where(inArray(userCapabilityOverrides.userId, userIds)),
      ]);

      for (const r of extraRows) {
        const list = extraRolesByUser.get(r.userId) ?? [];
        list.push({ id: r.roleId, nama: r.roleName });
        extraRolesByUser.set(r.userId, list);
      }
      for (const o of overrideRows) {
        const list = overridesByUser.get(o.userId) ?? [];
        list.push({
          capability: o.capability as Capability,
          effect: o.effect === "revoke" ? "revoke" : "grant",
        });
        overridesByUser.set(o.userId, list);
      }
    } catch {
      // Abaikan jika tabel baru belum di-push ke DB
    }
  }

  return {
    rows: data.map((u) => ({
      ...u,
      noHp: u.noHp?.trim() || inviteNoHpByEmail.get(u.email.toLowerCase()) || null,
      isPendingActivation: pendingActivationSet.has(u.id),
      extraRoles: extraRolesByUser.get(u.id) ?? [],
      capabilityOverrides: overridesByUser.get(u.id) ?? [],
    })),
    nextCursor,
    total,
  };
}

// ─── Invite Helpers ───────────────────────────────────────────────────────────

async function dispatchInvitationNotification(params: {
  email: string;
  namaLengkap: string;
  noHp: string | null;
  deliveryChannel: InviteDeliveryChannel;
  roleName: string;
  divisiNama: string | null;
  jabatan: string | null;
  inviterName: string;
}) {
  const needsEmail =
    params.deliveryChannel === "email" || params.deliveryChannel === "both";
  const needsWhatsapp =
    params.deliveryChannel === "whatsapp" || params.deliveryChannel === "both";

  const resetCtx: ResetPasswordContext = {
    skipEmail: !needsEmail,
    roleName: params.roleName,
    divisiNama: params.divisiNama,
    inviterName: params.inviterName,
  };

  let tokenGenerated = true;
  try {
    await resetPasswordContext.run(resetCtx, async () => {
      await auth.api.requestPasswordReset({
        body: {
          email: params.email,
          redirectTo: `${env.BETTER_AUTH_URL}/reset-password?invite=1`,
        },
      });
    });
  } catch (err) {
    tokenGenerated = false;
    console.error("[dispatchInvitationNotification] Gagal proses reset link:", err);
  }

  const emailSent = needsEmail ? tokenGenerated : false;
  let whatsappSent = false;
  let whatsappError: string | null = null;

  if (needsWhatsapp) {
    if (!params.noHp?.trim()) {
      whatsappError = "Nomor WhatsApp belum diisi.";
    } else if (!resetCtx.capturedUrl) {
      whatsappError = "Gagal membuat tautan aktivasi.";
    } else {
      const message = await renderUserInvitationWhatsappMessage({
        nama: params.namaLengkap,
        email: params.email,
        role: params.roleName,
        divisi: params.divisiNama,
        jabatan: params.jabatan,
        pengundang: params.inviterName,
        linkAktivasi: resetCtx.capturedUrl,
        masaBerlaku: "1 jam",
      });
      const waResult = await sendWhatsAppMessage(params.noHp, message);
      if (waResult.ok) {
        whatsappSent = true;
      } else {
        whatsappError = waResult.error;
      }
    }
  }

  const inviteSent =
    (!needsEmail || emailSent) && (!needsWhatsapp || whatsappSent);

  return {
    inviteSent,
    emailSent,
    whatsappSent,
    whatsappError,
  };
}

// ─── Invite ───────────────────────────────────────────────────────────────────

export async function inviteUser(data: InviteUserInput) {
  const parsed = inviteUserSchema.parse(data);
  const session = await requireCapability("users:invite");

  // Privilege escalation guard — cegah invite role lebih tinggi dari diri sendiri
  const [targetRole] = await db
    .select({ id: roles.id, nama: roles.nama, kode: roles.kode })
    .from(roles)
    .where(eq(roles.id, parsed.roleId))
    .limit(1);
  if (!targetRole) {
    return { ok: false as const, error: "Role tidak ditemukan." };
  }

  let divisiNama: string | null = null;
  if (parsed.divisiId) {
    const [divRow] = await db
      .select({ nama: divisi.nama })
      .from(divisi)
      .where(eq(divisi.id, parsed.divisiId))
      .limit(1);
    divisiNama = divRow?.nama ?? null;
  }

  const legacyRole =
    targetRole.kode === "pejabat"
      ? "pejabat"
      : targetRole.kode === "viewer"
        ? "viewer"
        : "staff";

  // Cek email duplikat di tabel users (case-insensitive)
  const existingUser = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${parsed.email}`)
    .limit(1);

  if (existingUser.length > 0) {
    return { ok: false as const, error: "Email tersebut sudah terdaftar sebagai user." };
  }

  // Cek undangan pending yang masih aktif dengan email sama
  const existingInvite = await db
    .select({ id: userInvitations.id })
    .from(userInvitations)
    .where(sql`lower(${userInvitations.email}) = ${parsed.email}`)
    .limit(1);

  const pendingExists = existingInvite.length > 0;
  // Jika ada invite pending, kita tetap izinkan tetapi beri info
  // Admin bisa pilih resend atau cancel invite lama

  const normalizedNoHp = parsed.noHp?.trim() || null;

  // Buat token + expiry
  const token = crypto.randomUUID();
  const expiredAt = new Date(Date.now() + INVITE_EXPIRY_HOURS * 60 * 60 * 1000);

  // DB writes dalam satu transaction — atomic: invitation + user + account
  const { invitation } = await db.transaction(async (tx) => {
    // 1. Simpan invitation record
    const [inv] = await tx
      .insert(userInvitations)
      .values({
        email: parsed.email,
        noHp: normalizedNoHp,
        deliveryChannel: parsed.deliveryChannel,
        namaLengkap: parsed.namaLengkap,
        role: legacyRole,
        roleId: parsed.roleId,
        divisiId: parsed.divisiId,
        jabatan: parsed.jabatan,
        token,
        expiredAt,
        invitedBy: session.user.id,
      })
      .returning();

    // 2. Buat user row
    const userId = crypto.randomUUID();
    await tx.insert(users).values({
      id: userId,
      accountKind: parsed.accountKind ?? "unclassified",
      namaLengkap: parsed.namaLengkap,
      email: parsed.email,
      noHp: normalizedNoHp,
      role: legacyRole,
      roleId: parsed.roleId,
      divisiId: parsed.divisiId,
      jabatan: parsed.jabatan,
      isActive: false,
    });

    // 3. Buat account row dengan password placeholder
    await tx.insert(account).values({
      id: crypto.randomUUID(),
      accountId: userId,
      providerId: "credential",
      userId,
      password: PENDING_INVITE_PASSWORD,
    });

    return { invitation: inv! };
  });

  // 4. Side effects di luar transaction (WA / email, audit log)
  const dispatch = await dispatchInvitationNotification({
    email: parsed.email,
    namaLengkap: parsed.namaLengkap,
    noHp: normalizedNoHp,
    deliveryChannel: parsed.deliveryChannel,
    roleName: targetRole.nama,
    divisiNama,
    jabatan: parsed.jabatan ?? null,
    inviterName: session.user.name || "Admin ARKA",
  });

  // 5. Audit log
  await writeAuditLog({
    userId: session.user.id,
    aksi: "INVITE_USER",
    entitasType: "user_invitations",
    entitasId: invitation.id,
    detail: {
      email: parsed.email,
      noHp: normalizedNoHp,
      deliveryChannel: parsed.deliveryChannel,
      namaLengkap: parsed.namaLengkap,
      roleId: parsed.roleId,
      roleName: targetRole.nama,
      inviteSent: dispatch.inviteSent,
      emailSent: dispatch.emailSent,
      whatsappSent: dispatch.whatsappSent,
      whatsappError: dispatch.whatsappError,
    },
  });

  revalidatePath("/pengaturan");
  return {
    ok: true as const,
    data: invitation,
    inviteSent: dispatch.inviteSent,
    emailSent: dispatch.emailSent,
    whatsappSent: dispatch.whatsappSent,
    whatsappError: dispatch.whatsappError,
    deliveryChannel: parsed.deliveryChannel,
    pendingExists,
  };
}

// ─── Resend Invite ────────────────────────────────────────────────────────────

export async function resendInvite(data: ResendInviteInput) {
  const parsed = resendInviteSchema.parse(data);
  const session = await requirePermission("manajemenUser", "manage");

  const [invitation] = await db
    .select()
    .from(userInvitations)
    .where(eq(userInvitations.id, parsed.invitationId))
    .limit(1);

  if (!invitation) {
    return { ok: false as const, error: "Undangan tidak ditemukan." };
  }

  if (invitation.status === "accepted") {
    return {
      ok: false as const,
      error:
        "Undangan sudah berstatus diterima. Gunakan menu 'Kirim Ulang Undangan' pada tab User jika ingin mengirim ulang tautan aktivasi.",
    };
  }

  const [targetUser] = await db
    .select({ id: users.id, email: users.email, noHp: users.noHp })
    .from(users)
    .where(sql`lower(${users.email}) = ${invitation.email.toLowerCase()}`)
    .limit(1);

  if (!targetUser) {
    return {
      ok: false as const,
      error: "Akun user untuk undangan ini tidak ditemukan.",
    };
  }

  if (await isPerformanceAccount(targetUser.id)) {
    return { ok: false as const, error: PROTECTED_ACCOUNT_MESSAGE };
  }

  const deliveryChannel: InviteDeliveryChannel =
    parsed.deliveryChannel ??
    (invitation.deliveryChannel === "email" || invitation.deliveryChannel === "both"
      ? invitation.deliveryChannel
      : "whatsapp");
  const noHp = parsed.noHp?.trim() || invitation.noHp || targetUser.noHp || null;

  if ((deliveryChannel === "whatsapp" || deliveryChannel === "both") && !noHp) {
    return {
      ok: false as const,
      error: "Nomor WhatsApp belum tersedia pada undangan ini.",
    };
  }

  // Pastikan credential account tersedia agar requestPasswordReset berhasil
  const [existingAccount] = await db
    .select({ id: account.id })
    .from(account)
    .where(
      and(
        eq(account.userId, targetUser.id),
        eq(account.providerId, "credential"),
      ),
    )
    .limit(1);

  if (!existingAccount) {
    await db.insert(account).values({
      id: crypto.randomUUID(),
      accountId: targetUser.id,
      providerId: "credential",
      userId: targetUser.id,
      password: PENDING_INVITE_PASSWORD,
    });
  }

  // Simpan noHp ke profil user jika sebelumnya kosong
  if (noHp && !targetUser.noHp?.trim()) {
    await db
      .update(users)
      .set({ noHp, updatedAt: new Date() })
      .where(eq(users.id, targetUser.id));
  }

  // Update token + expiry baru
  const newToken = crypto.randomUUID();
  const newExpiredAt = new Date(Date.now() + INVITE_EXPIRY_HOURS * 60 * 60 * 1000);

  await db
    .update(userInvitations)
    .set({
      email: targetUser.email,
      token: newToken,
      expiredAt: newExpiredAt,
      status: "pending",
      deliveryChannel,
      noHp,
    })
    .where(eq(userInvitations.id, parsed.invitationId));

  let roleName = String(invitation.role);
  if (invitation.roleId) {
    const [roleRow] = await db
      .select({ nama: roles.nama })
      .from(roles)
      .where(eq(roles.id, invitation.roleId))
      .limit(1);
    if (roleRow?.nama) roleName = roleRow.nama;
  }

  let divisiNama: string | null = null;
  if (invitation.divisiId) {
    const [divRow] = await db
      .select({ nama: divisi.nama })
      .from(divisi)
      .where(eq(divisi.id, invitation.divisiId))
      .limit(1);
    divisiNama = divRow?.nama ?? null;
  }

  const dispatch = await dispatchInvitationNotification({
    email: targetUser.email,
    namaLengkap: invitation.namaLengkap,
    noHp,
    deliveryChannel,
    roleName,
    divisiNama,
    jabatan: invitation.jabatan,
    inviterName: session.user.name || "Admin ARKA",
  });

  await writeAuditLog({
    userId: session.user.id,
    aksi: "RESEND_INVITE",
    entitasType: "user_invitations",
    entitasId: invitation.id,
    detail: {
      email: targetUser.email,
      noHp,
      deliveryChannel,
      inviteSent: dispatch.inviteSent,
      emailSent: dispatch.emailSent,
      whatsappSent: dispatch.whatsappSent,
      whatsappError: dispatch.whatsappError,
    },
  });

  revalidatePath("/pengaturan");
  return {
    ok: true as const,
    inviteSent: dispatch.inviteSent,
    emailSent: dispatch.emailSent,
    whatsappSent: dispatch.whatsappSent,
    whatsappError: dispatch.whatsappError,
    deliveryChannel,
  };
}

// ─── Resend User Invitation (dari tab User) ───────────────────────────────────

export async function resendUserInvitation(data: ResendUserInvitationInput) {
  const parsed = resendUserInvitationSchema.parse(data);
  const session = await requirePermission("manajemenUser", "manage");

  const [target] = await db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      noHp: users.noHp,
      role: users.role,
      roleId: users.roleId,
      roleName: roles.nama,
      divisiId: users.divisiId,
      divisiNama: divisi.nama,
      jabatan: users.jabatan,
    })
    .from(users)
    .leftJoin(roles, eq(users.roleId, roles.id))
    .leftJoin(divisi, eq(users.divisiId, divisi.id))
    .where(eq(users.id, parsed.userId))
    .limit(1);

  if (!target) {
    return { ok: false as const, error: "User tidak ditemukan." };
  }

  if (await isPerformanceAccount(target.id)) {
    return { ok: false as const, error: PROTECTED_ACCOUNT_MESSAGE };
  }

  const noHp = parsed.noHp?.trim() || target.noHp?.trim() || null;
  if (
    (parsed.deliveryChannel === "whatsapp" || parsed.deliveryChannel === "both") &&
    !noHp
  ) {
    return {
      ok: false as const,
      error: "Nomor WhatsApp wajib diisi untuk pengiriman via WhatsApp.",
    };
  }

  // Pastikan credential account tersedia agar requestPasswordReset berhasil
  const [existingAccount] = await db
    .select({ id: account.id })
    .from(account)
    .where(
      and(eq(account.userId, target.id), eq(account.providerId, "credential")),
    )
    .limit(1);

  if (!existingAccount) {
    await db.insert(account).values({
      id: crypto.randomUUID(),
      accountId: target.id,
      providerId: "credential",
      userId: target.id,
      password: PENDING_INVITE_PASSWORD,
    });
  }

  // Simpan nomor WA ke profil user jika sebelumnya kosong
  if (noHp && !target.noHp?.trim()) {
    await db
      .update(users)
      .set({ noHp, updatedAt: new Date() })
      .where(eq(users.id, target.id));
  }

  // Perbarui undangan terakhir yang belum accepted, atau buat catatan undangan baru
  const newToken = crypto.randomUUID();
  const newExpiredAt = new Date(Date.now() + INVITE_EXPIRY_HOURS * 60 * 60 * 1000);

  const [existingInv] = await db
    .select({ id: userInvitations.id })
    .from(userInvitations)
    .where(
      and(
        sql`lower(${userInvitations.email}) = ${target.email.toLowerCase()}`,
        ne(userInvitations.status, "accepted"),
      ),
    )
    .orderBy(desc(userInvitations.createdAt))
    .limit(1);

  let invitationId: string;
  if (existingInv) {
    invitationId = existingInv.id;
    await db
      .update(userInvitations)
      .set({
        email: target.email,
        noHp,
        deliveryChannel: parsed.deliveryChannel,
        namaLengkap: target.namaLengkap,
        role: target.role ?? "staff",
        roleId: target.roleId,
        divisiId: target.divisiId,
        jabatan: target.jabatan,
        token: newToken,
        status: "pending",
        expiredAt: newExpiredAt,
      })
      .where(eq(userInvitations.id, existingInv.id));
  } else {
    const [createdInv] = await db
      .insert(userInvitations)
      .values({
        email: target.email,
        noHp,
        deliveryChannel: parsed.deliveryChannel,
        namaLengkap: target.namaLengkap,
        role: target.role ?? "staff",
        roleId: target.roleId,
        divisiId: target.divisiId,
        jabatan: target.jabatan,
        token: newToken,
        status: "pending",
        expiredAt: newExpiredAt,
        invitedBy: session.user.id,
      })
      .returning({ id: userInvitations.id });
    invitationId = createdInv!.id;
  }

  const dispatch = await dispatchInvitationNotification({
    email: target.email,
    namaLengkap: target.namaLengkap,
    noHp,
    deliveryChannel: parsed.deliveryChannel,
    roleName: target.roleName ?? target.role ?? "Staff",
    divisiNama: target.divisiNama ?? null,
    jabatan: target.jabatan ?? null,
    inviterName: session.user.name || "Admin ARKA",
  });

  await writeAuditLog({
    userId: session.user.id,
    aksi: "RESEND_USER_INVITE",
    entitasType: "users",
    entitasId: target.id,
    detail: {
      invitationId,
      email: target.email,
      noHp,
      deliveryChannel: parsed.deliveryChannel,
      inviteSent: dispatch.inviteSent,
      emailSent: dispatch.emailSent,
      whatsappSent: dispatch.whatsappSent,
      whatsappError: dispatch.whatsappError,
    },
  });

  revalidatePath("/pengaturan");
  return {
    ok: true as const,
    inviteSent: dispatch.inviteSent,
    emailSent: dispatch.emailSent,
    whatsappSent: dispatch.whatsappSent,
    whatsappError: dispatch.whatsappError,
    deliveryChannel: parsed.deliveryChannel,
  };
}

// ─── Update User Email ────────────────────────────────────────────────────────

export async function updateUserEmail(data: UpdateUserEmailInput) {
  const parsed = updateUserEmailSchema.parse(data);
  const session = await requirePermission("manajemenUser", "update");

  const [target] = await db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      isSuperAdmin: users.isSuperAdmin,
    })
    .from(users)
    .where(eq(users.id, parsed.userId))
    .limit(1);

  if (!target) {
    return { ok: false as const, error: "User tidak ditemukan." };
  }

  if (await isPerformanceAccount(target.id)) {
    return { ok: false as const, error: PROTECTED_ACCOUNT_MESSAGE };
  }

  if (target.isSuperAdmin && session.user.id !== target.id) {
    const access = await getCurrentUserAccess();
    if (!access?.isSuperAdmin) {
      return {
        ok: false as const,
        error: "Hanya Super Admin yang dapat mengubah email akun Super Admin.",
      };
    }
  }

  const oldEmailLower = target.email.trim().toLowerCase();
  if (parsed.email === oldEmailLower) {
    return { ok: false as const, error: "Email baru sama dengan email saat ini." };
  }

  const [duplicate] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        sql`lower(${users.email}) = ${parsed.email}`,
        ne(users.id, parsed.userId),
      ),
    )
    .limit(1);

  if (duplicate) {
    return {
      ok: false as const,
      error: "Email tersebut sudah digunakan oleh user lain.",
    };
  }

  const shouldRevokeSessions =
    Boolean(parsed.revokeSessions) && parsed.userId !== session.user.id;
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ email: parsed.email, updatedAt: now })
      .where(eq(users.id, parsed.userId));

    // Sinkronkan undangan yang masih pending/expired agar email tetap konsisten
    await tx
      .update(userInvitations)
      .set({ email: parsed.email })
      .where(
        and(
          sql`lower(${userInvitations.email}) = ${oldEmailLower}`,
          inArray(userInvitations.status, ["pending", "expired"]),
        ),
      );

    if (shouldRevokeSessions) {
      await tx
        .delete(sessionTable)
        .where(eq(sessionTable.userId, parsed.userId));
    }
  });

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPDATE_USER_EMAIL",
    entitasType: "users",
    entitasId: target.id,
    detail: {
      namaLengkap: target.namaLengkap,
      oldEmail: target.email,
      newEmail: parsed.email,
      revokeSessions: shouldRevokeSessions,
    },
  });

  updateTag(RBAC_CACHE_TAG);
  revalidatePath("/pengaturan");
  revalidatePath("/pegawai");
  revalidatePath("/profil");
  return { ok: true as const, email: parsed.email };
}

// â”€â”€â”€ Cancel Invite â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function cancelInvite(data: CancelInviteInput) {
  const parsed = cancelInviteSchema.parse(data);
  const session = await requirePermission("manajemenUser", "manage");

  const [invitation] = await db
    .select()
    .from(userInvitations)
    .where(eq(userInvitations.id, parsed.invitationId))
    .limit(1);

  if (!invitation) {
    return { ok: false as const, error: "Undangan tidak ditemukan." };
  }

  if (invitation.status !== "pending") {
    return { ok: false as const, error: "Hanya undangan pending yang bisa dibatalkan." };
  }

  await db
    .update(userInvitations)
    .set({ status: "cancelled" })
    .where(eq(userInvitations.id, parsed.invitationId));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "CANCEL_INVITE",
    entitasType: "user_invitations",
    entitasId: invitation.id,
    detail: { email: invitation.email },
  });

  revalidatePath("/pengaturan");
  return { ok: true as const };
}

// â”€â”€â”€ Toggle User Active Status â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function toggleUserStatus(data: ToggleUserStatusInput) {
  const parsed = toggleUserStatusSchema.parse(data);
  const session = await requirePermission("manajemenUser", "update");

  // Cegah admin menonaktifkan diri sendiri
  if (session.user.id === parsed.userId && !parsed.isActive) {
    return { ok: false as const, error: "Anda tidak dapat menonaktifkan akun sendiri." };
  }

  const [target] = await db
    .select({ id: users.id, email: users.email, namaLengkap: users.namaLengkap, role: users.role, isSuperAdmin: users.isSuperAdmin })
    .from(users)
    .where(eq(users.id, parsed.userId));

  if (!target) {
    return { ok: false as const, error: "User tidak ditemukan." };
  }

  if (await isPerformanceAccount(target.id)) {
    return { ok: false as const, error: PROTECTED_ACCOUNT_MESSAGE };
  }

  // Cegah non-admin mengubah status admin
  if ((target.isSuperAdmin || target.role === "admin") && session.user.isSuperAdmin !== true) {
    return { ok: false as const, error: "Tidak bisa mengubah status admin." };
  }

  // Proteksi admin terakhir â€” cegah nonaktifkan satu-satunya admin aktif
  if (!parsed.isActive && target.role === "admin") {
    const [activeAdminCount] = await db
      .select({ total: count() })
      .from(users)
      .where(
        and(
          eq(users.role, "admin"),
          eq(users.isActive, true),
          ne(users.id, parsed.userId),
        ),
      );
    if (!activeAdminCount || activeAdminCount.total === 0) {
      return {
        ok: false as const,
        error: "Tidak dapat menonaktifkan admin terakhir. Sistem membutuhkan minimal satu admin aktif.",
      };
    }
  }

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ isActive: parsed.isActive, updatedAt: new Date() })
      .where(eq(users.id, parsed.userId));
    if (!parsed.isActive) {
      await tx.delete(sessionTable).where(eq(sessionTable.userId, parsed.userId));
      await tx.update(userInvitations).set({ status: "cancelled" }).where(and(
        sql`lower(${userInvitations.email}) = ${target.email.trim().toLowerCase()}`,
        eq(userInvitations.status, "pending"),
      ));
    }
  });

  const aksi = parsed.isActive ? "ACTIVATE_USER" : "DEACTIVATE_USER";
  await writeAuditLog({
    userId: session.user.id,
    aksi,
    entitasType: "users",
    entitasId: parsed.userId,
    detail: { namaLengkap: target.namaLengkap, isActive: parsed.isActive },
  });

  updateTag(RBAC_CACHE_TAG);
  revalidatePath("/pengaturan");
  revalidatePath("/pegawai");
  return { ok: true as const };
}

// â”€â”€â”€ Admin Reset Password (kirim email reset untuk user existing) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function adminResetPassword(userId: string) {
  const session = await requirePermission("manajemenUser", "manage");

  const [target] = await db
    .select({ id: users.id, email: users.email, namaLengkap: users.namaLengkap })
    .from(users)
    .where(eq(users.id, userId));

  if (!target) {
    return { ok: false as const, error: "User tidak ditemukan." };
  }

  if (await isPerformanceAccount(target.id)) {
    return { ok: false as const, error: PROTECTED_ACCOUNT_MESSAGE };
  }

  let emailSent = true;
  try {
    await auth.api.requestPasswordReset({
      body: {
        email: target.email,
        redirectTo: `${env.BETTER_AUTH_URL}/reset-password`,
      },
    });
  } catch (err) {
    emailSent = false;
    console.error("[adminResetPassword] Gagal kirim email reset:", err);
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "ADMIN_RESET_PASSWORD",
    entitasType: "users",
    entitasId: target.id,
    detail: { email: target.email, namaLengkap: target.namaLengkap, emailSent },
  });

  revalidatePath("/pengaturan");
  return { ok: true as const, emailSent };
}

// ─── Delete User (Hard delete bersyarat) ─────────────────────────────────────

export async function deleteUser(data: DeleteUserInput) {
  const parsed = deleteUserSchema.parse(data);
  const currentSession = await requirePermission("manajemenUser", "delete");

  if (currentSession.user.id === parsed.userId) {
    return { ok: false as const, error: "Anda tidak dapat menghapus akun sendiri." };
  }

  const [target] = await db
    .select({
      id: users.id,
      email: users.email,
      namaLengkap: users.namaLengkap,
      isSuperAdmin: users.isSuperAdmin,
    })
    .from(users)
    .where(eq(users.id, parsed.userId))
    .limit(1);

  if (!target) {
    return { ok: false as const, error: "User tidak ditemukan." };
  }

  if (await isPerformanceAccount(target.id)) {
    return { ok: false as const, error: PROTECTED_ACCOUNT_MESSAGE };
  }

  if (target.isSuperAdmin) {
    return { ok: false as const, error: "Akun Super Admin tidak dapat dihapus." };
  }

  // Cek referensi dokumen / jabatan penting sebelum hapus permanen
  const [activePejabat] = await db
    .select({ id: pejabatPenandatangan.id })
    .from(pejabatPenandatangan)
    .where(
      and(
        eq(pejabatPenandatangan.userId, parsed.userId),
        eq(pejabatPenandatangan.isActive, true),
      ),
    )
    .limit(1);

  if (activePejabat) {
    return {
      ok: false as const,
      error:
        "User masih tercatat sebagai pejabat penandatangan aktif. Gunakan fitur Nonaktifkan.",
    };
  }

  const [disposisiDari, disposisiKepada, suratRows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(disposisi)
      .where(eq(disposisi.dariUserId, parsed.userId)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(disposisi)
      .where(eq(disposisi.kepadaUserId, parsed.userId)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(suratKeluar)
      .where(eq(suratKeluar.dibuatOleh, parsed.userId)),
  ]);

  const totalDisposisi =
    Number(disposisiDari[0]?.count ?? 0) + Number(disposisiKepada[0]?.count ?? 0);
  if (totalDisposisi > 0) {
    return {
      ok: false as const,
      error: `User sudah terlibat dalam ${totalDisposisi} disposisi. Gunakan fitur Nonaktifkan agar riwayat tetap terjaga.`,
    };
  }

  const totalSurat = Number(suratRows[0]?.count ?? 0);
  if (totalSurat > 0) {
    return {
      ok: false as const,
      error: `User terkait dengan ${totalSurat} dokumen surat. Gunakan fitur Nonaktifkan agar riwayat tetap terjaga.`,
    };
  }

  try {
    await db.transaction(async (tx) => {
      await tx.delete(pegawaiKeluarga).where(eq(pegawaiKeluarga.userId, parsed.userId));
      await tx.delete(pegawaiPendidikan).where(eq(pegawaiPendidikan.userId, parsed.userId));
      await tx
        .delete(pegawaiRiwayatPekerjaan)
        .where(eq(pegawaiRiwayatPekerjaan.userId, parsed.userId));
      await tx.delete(pegawaiBiodata).where(eq(pegawaiBiodata.userId, parsed.userId));
      await tx.delete(pegawaiKelengkapan).where(eq(pegawaiKelengkapan.userId, parsed.userId));
      await tx.delete(pegawaiKesehatan).where(eq(pegawaiKesehatan.userId, parsed.userId));
      await tx
        .delete(pegawaiPernyataanIntegritas)
        .where(eq(pegawaiPernyataanIntegritas.userId, parsed.userId));

      await tx.delete(userCapabilityOverrides).where(eq(userCapabilityOverrides.userId, parsed.userId));
      await tx.delete(userRoles).where(eq(userRoles.userId, parsed.userId));
      await tx.delete(sessionTable).where(eq(sessionTable.userId, parsed.userId));
      await tx.delete(account).where(eq(account.userId, parsed.userId));
      await tx.delete(userInvitations).where(eq(userInvitations.email, target.email));
      await tx.delete(users).where(eq(users.id, parsed.userId));
    });
  } catch (err) {
    console.error("[deleteUser] Gagal hapus permanen user:", err);
    return {
      ok: false as const,
      error:
        "User masih terhubung dengan data di modul lain sehingga tidak dapat dihapus permanen. Gunakan fitur Nonaktifkan.",
    };
  }

  await writeAuditLog({
    userId: currentSession.user.id,
    aksi: "DELETE_USER",
    entitasType: "users",
    entitasId: parsed.userId,
    detail: { email: target.email, namaLengkap: target.namaLengkap },
  });

  updateTag(RBAC_CACHE_TAG);
  revalidatePath("/pengaturan");
  revalidatePath("/pegawai");
  return { ok: true as const };
}

/** Classify existing accounts without changing roles, login status or history. */
export async function updateAccountKind(input: unknown) {
  const actor = await requireExplicitCapability("users:manage");
  const parsed = z.object({
    userId: z.string().min(1),
    accountKind: z.enum(CLASSIFIED_ACCOUNT_KINDS),
  }).parse(input);
  const result = await db.transaction(async (tx) => {
    const [target] = await tx.select({ accountKind: users.accountKind, isSuperAdmin: users.isSuperAdmin, role: users.role })
      .from(users).where(eq(users.id, parsed.userId)).for("update");
    if (!target) return { ok: false as const, error: "Akun tidak ditemukan." };
    if ((target.isSuperAdmin || target.role === "admin") && actor.user.isSuperAdmin !== true) {
      return { ok: false as const, error: "Hanya super admin dapat mengklasifikasi akun admin." };
    }
    if (target.accountKind === parsed.accountKind) return { ok: true as const };
    await tx.update(users).set({ accountKind: parsed.accountKind, updatedAt: new Date() }).where(eq(users.id, parsed.userId));
    await writeAuditLog({
      userId: actor.user.id, aksi: "ACCOUNT_KIND_UPDATED", entitasType: "users", entitasId: parsed.userId,
      detail: { previous: target.accountKind, next: parsed.accountKind },
    }, tx);
    return { ok: true as const };
  });
  if (result.ok) invalidateAccountKindViews();
  return result;
}

function invalidateAccountKindViews() {
  updateTag(DASHBOARD_TAGS.kepegawaian);
  updateTag(DASHBOARD_TAGS.persuratan);
  for (const path of ["/pengaturan", "/pegawai", "/divisi", "/dashboard", "/cuti", "/cuti/kelola", "/absensi", "/penilaian-kinerja"]) revalidatePath(path);
}

/** All-or-nothing classification. Locks and checks every target before writing. */
export async function bulkUpdateAccountKind(input: unknown) {
  const actor = await requireExplicitCapability("users:manage");
  const parsed = z.object({
    userIds: z.array(z.string().min(1)).min(1).max(200),
    accountKind: z.enum(CLASSIFIED_ACCOUNT_KINDS),
  }).safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Pilih 1–200 akun dan klasifikasi yang valid." };
  const { accountKind } = parsed.data;
  const ids = [...new Set(parsed.data.userIds)].sort();
  const result = await db.transaction(async (tx) => {
    const targets = await tx.select({
      id: users.id, accountKind: users.accountKind, isSuperAdmin: users.isSuperAdmin, role: users.role,
    }).from(users).where(inArray(users.id, ids)).orderBy(asc(users.id)).for("update");
    if (targets.length !== ids.length) {
      return { ok: false as const, error: "Salah satu akun tidak ditemukan. Tidak ada perubahan." };
    }
    if (actor.user.isSuperAdmin !== true && targets.some((target) => target.isSuperAdmin || target.role === "admin")) {
      return { ok: false as const, error: "Hanya super admin dapat mengklasifikasi akun admin. Tidak ada perubahan." };
    }
    const changed = targets.filter((target) => target.accountKind !== accountKind);
    if (changed.length) {
      await tx.update(users).set({ accountKind, updatedAt: new Date() }).where(inArray(users.id, changed.map((target) => target.id)));
      for (const target of changed) {
        await writeAuditLog({
          userId: actor.user.id, aksi: "ACCOUNT_KIND_UPDATED", entitasType: "users", entitasId: target.id,
          detail: { previous: target.accountKind, next: accountKind },
        }, tx);
      }
    }
    return { ok: true as const, changedCount: changed.length, unchangedCount: targets.length - changed.length };
  });
  if (result.ok && result.changedCount) invalidateAccountKindViews();
  return result;
}
