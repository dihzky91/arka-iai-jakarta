"use server";

import { cache } from "react";
import { and, asc, count, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, type DBTransaction } from "@/server/db";
import { writeAuditLog, writeAuditLogReturningId } from "@/server/lib/audit";
import {
  announcementReads,
  announcements,
  divisi,
  jadwalAdminJaga,
  jadwalUjian,
  kelasUjian,
  pengawas,
  penugasanPengawas,
  users,
  type AnnouncementAttachment,
  type AnnouncementAudience,
  type AnnouncementLinkedSchedule,
} from "@/server/db/schema";
import {
  buildNotificationEventKey,
  emitNotificationBulk,
  revalidateNotificationPaths,
} from "@/server/lib/notifications";
import type {
  LinkedAdminJagaScheduleRow,
  LinkedPengawasScheduleRow,
} from "@/lib/announcements/schedulePdf";
import { getStorageProvider } from "@/lib/storage";
import { safeDeleteStorageByUrls } from "@/lib/storage/cleanup";
import { prepareUploadPayload } from "@/lib/storage/utils";
import { enforceUploadRateLimit } from "@/lib/rate-limit/upload-guard";
import {
  announcementCreateSchema,
  announcementDeleteSchema,
  announcementDuplicateSchema,
  announcementGetReadersSchema,
  announcementAcknowledgeSchema,
  announcementMarkReadSchema,
  announcementUploadFileSchema,
  announcementUpdateSchema,
} from "@/lib/validators/announcement.schema";
import { sanitizeAnnouncementHtml } from "@/lib/html/announcementHtml";
import { requirePermission, requireSession } from "./auth";

export type AnnouncementInboxRow = {
  id: string;
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  audience: AnnouncementAudience;
  attachments: AnnouncementAttachment[];
  linkedSchedule: AnnouncementLinkedSchedule | null;
  createdBy: string;
  createdByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  readAt: Date | null;
  acknowledgedAt: Date | null;
  isRead: boolean;
  isAcknowledged: boolean;
  needsAcknowledgement: boolean;
  isPinned: boolean;
  requiresAck: boolean;
};

export type AnnouncementManageRow = {
  id: string;
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  audience: AnnouncementAudience;
  attachments: AnnouncementAttachment[];
  linkedSchedule: AnnouncementLinkedSchedule | null;
  createdBy: string;
  createdByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  readCount: number;
  acknowledgedCount: number;
  isPinned: boolean;
  requiresAck: boolean;
  status: "draft" | "published";
};

export type AnnouncementReaderRow = {
  userId: string;
  namaLengkap: string | null;
  readAt: Date;
  acknowledgedAt: Date | null;
};

function getTodayJakarta(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function normalizeAudience(input: AnnouncementAudience): AnnouncementAudience {
  const roles = Array.from(new Set(input.roles));
  const divisiIds = Array.from(new Set(input.divisiIds));
  return { all: input.all, roles, divisiIds };
}

function normalizeAttachments(
  attachments: AnnouncementAttachment[] | null | undefined,
): AnnouncementAttachment[] {
  if (!Array.isArray(attachments)) return [];
  return attachments.filter((item) => !!item?.fileName && !!item?.url);
}

function normalizeLinkedSchedule(
  input: AnnouncementLinkedSchedule | null | undefined,
): AnnouncementLinkedSchedule | null {
  if (!input) return null;
  const kelasIds = Array.from(
    new Set((input.kelasIds ?? []).map((id) => id.trim()).filter(Boolean)),
  );
  if (kelasIds.length === 0) return null;
  if (!input.includePengawas && !input.includeAdminJaga) return null;
  return {
    kelasIds,
    includePengawas: Boolean(input.includePengawas),
    includeAdminJaga: Boolean(input.includeAdminJaga),
  };
}

async function notifyAnnouncementPublished(
  params: {
    announcementId: string;
    title: string;
    startDate: string;
    audience: AnnouncementAudience;
    requiresAck: boolean;
    linkedSchedule: AnnouncementLinkedSchedule | null;
    publishVersion: string;
  },
  tx: DBTransaction,
) {
  const {
    announcementId,
    title,
    startDate,
    audience,
    requiresAck,
    linkedSchedule,
    publishVersion,
  } = params;
  const scheduledUserRoles = new Map<string, Set<"pengawas" | "admin_jaga">>();

  const registerScheduledUser = (
    userId: string | null | undefined,
    role: "pengawas" | "admin_jaga",
  ) => {
    if (!userId) return;
    const set = scheduledUserRoles.get(userId) ?? new Set<"pengawas" | "admin_jaga">();
    set.add(role);
    scheduledUserRoles.set(userId, set);
  };

  if (linkedSchedule?.includePengawas) {
    const pengawasAssignees = await tx
      .select({ userId: pengawas.userId })
      .from(penugasanPengawas)
      .innerJoin(jadwalUjian, eq(penugasanPengawas.ujianId, jadwalUjian.id))
      .innerJoin(pengawas, eq(penugasanPengawas.pengawasId, pengawas.id))
      .where(
        and(
          inArray(jadwalUjian.kelasId, linkedSchedule.kelasIds),
          gte(jadwalUjian.tanggalUjian, startDate),
        ),
      );

    for (const row of pengawasAssignees) {
      registerScheduledUser(row.userId, "pengawas");
    }
  }

  if (linkedSchedule?.includeAdminJaga) {
    const adminAssignees = await tx
      .select({ userId: pengawas.userId })
      .from(jadwalAdminJaga)
      .innerJoin(pengawas, eq(jadwalAdminJaga.pengawasId, pengawas.id))
      .where(
        and(
          inArray(jadwalAdminJaga.kelasId, linkedSchedule.kelasIds),
          gte(jadwalAdminJaga.tanggal, startDate),
        ),
      );

    for (const row of adminAssignees) {
      registerScheduledUser(row.userId, "admin_jaga");
    }
  }

  const activeUsers = await tx
    .select({
      id: users.id,
      role: users.role,
      divisiId: users.divisiId,
    })
    .from(users)
    .where(eq(users.isActive, true));

  const targetUserIds = new Set<string>();
  for (const user of activeUsers) {
    if (canAccessAnnouncement(audience, user.role, user.divisiId)) {
      targetUserIds.add(user.id);
    }
  }
  for (const userId of scheduledUserRoles.keys()) {
    targetUserIds.add(userId);
  }

  if (targetUserIds.size === 0) return;

  const eventKey = buildNotificationEventKey(
    "announcement-publish",
    announcementId,
    publishVersion,
  );

  const notificationItems = Array.from(targetUserIds).map((userId) => {
    const roles = scheduledUserRoles.get(userId);
    if (roles && roles.size > 0) {
      const roleLabel =
        roles.has("pengawas") && roles.has("admin_jaga")
          ? "Pengawas Ujian & Admin Jaga"
          : roles.has("pengawas")
            ? "Pengawas Ujian"
            : "Admin Jaga";
      return {
        userId,
        type: "system" as const,
        title: "Jadwal Tugas Baru",
        message: `Anda terjadwal sebagai **${roleLabel}** pada **${title}**.`,
        entitasType: "announcement",
        entitasId: announcementId,
        eventKey,
        legacyAlwaysInApp: true,
      };
    }

    return {
      userId,
      type: "system" as const,
      title: linkedSchedule ? "Pengumuman Jadwal Baru" : "Pengumuman Baru",
      message: `${requiresAck ? "Wajib konfirmasi baca: " : ""}**${title}**`,
      entitasType: "announcement",
      entitasId: announcementId,
      eventKey,
      legacyAlwaysInApp: true,
    };
  });

  await emitNotificationBulk(notificationItems, tx);
}

function canAccessAnnouncement(
  audience: AnnouncementAudience,
  role: string | null | undefined,
  divisiId: number | null | undefined,
): boolean {
  if (audience.all) return true;
  if (role && audience.roles.includes(role as "admin" | "staff" | "pejabat" | "viewer")) {
    return true;
  }
  if (typeof divisiId === "number" && audience.divisiIds.includes(divisiId)) {
    return true;
  }
  return false;
}

export async function listAnnouncementInbox(): Promise<AnnouncementInboxRow[]> {
  const session = await requirePermission("announcement", "view");
  const today = getTodayJakarta();
  const userRole = (session.user as { role?: string }).role ?? null;

  const [userRow] = await db
    .select({ divisiId: users.divisiId })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  const rows = await db
    .select({
      id: announcements.id,
      title: announcements.title,
      description: announcements.description,
      startDate: announcements.startDate,
      endDate: announcements.endDate,
      audience: announcements.audience,
      attachments: announcements.attachments,
      linkedSchedule: announcements.linkedSchedule,
      createdBy: announcements.createdBy,
      createdByName: users.namaLengkap,
      createdAt: announcements.createdAt,
      updatedAt: announcements.updatedAt,
      isPinned: announcements.isPinned,
      requiresAck: announcements.requiresAck,
      readAt: announcementReads.readAt,
      acknowledgedAt: announcementReads.acknowledgedAt,
    })
    .from(announcements)
    .leftJoin(users, eq(announcements.createdBy, users.id))
    .leftJoin(
      announcementReads,
      and(
        eq(announcementReads.announcementId, announcements.id),
        eq(announcementReads.userId, session.user.id),
      ),
    )
    .where(
      and(
        eq(announcements.status, "published"),
        lte(announcements.startDate, today),
        gte(announcements.endDate, today),
      ),
    )
    .orderBy(
      desc(announcements.isPinned),
      desc(announcements.startDate),
      desc(announcements.createdAt),
    );

  return rows
    .filter((row) =>
      canAccessAnnouncement(row.audience, userRole, userRow?.divisiId ?? null),
    )
    .map((row) => ({
      ...row,
      attachments: normalizeAttachments(row.attachments),
      linkedSchedule: normalizeLinkedSchedule(row.linkedSchedule),
      readAt: row.readAt ?? null,
      acknowledgedAt: row.acknowledgedAt ?? null,
      isRead: !!row.readAt,
      isAcknowledged: !!row.acknowledgedAt,
      needsAcknowledgement: !!row.requiresAck && !row.acknowledgedAt,
    }));
}

export const countUnreadAnnouncements = cache(async (): Promise<number> => {
  try {
    const session = await requirePermission("announcement", "view");
    const today = getTodayJakarta();
    const userRole = (session.user as { role?: string }).role ?? null;
    const sessionDivisiId = (session.user as { divisiId?: number | null }).divisiId;

    let userDivisiId: number | null;
    if (sessionDivisiId !== undefined) {
      userDivisiId = sessionDivisiId;
    } else {
      const [userRow] = await db
        .select({ divisiId: users.divisiId })
        .from(users)
        .where(eq(users.id, session.user.id))
        .limit(1);
      userDivisiId = userRow?.divisiId ?? null;
    }

    // Lightweight query: only fetch fields needed for count logic
    const rows = await db
      .select({
        audience: announcements.audience,
        requiresAck: announcements.requiresAck,
        readAt: announcementReads.readAt,
        acknowledgedAt: announcementReads.acknowledgedAt,
      })
      .from(announcements)
      .leftJoin(
        announcementReads,
        and(
          eq(announcementReads.announcementId, announcements.id),
          eq(announcementReads.userId, session.user.id),
        ),
      )
      .where(
        and(
          eq(announcements.status, "published"),
          lte(announcements.startDate, today),
          gte(announcements.endDate, today),
        ),
      );

    return rows.filter(
      (row) =>
        canAccessAnnouncement(row.audience, userRole, userDivisiId) &&
        (!row.readAt || (row.requiresAck && !row.acknowledgedAt)),
    ).length;
  } catch {
    return 0;
  }
});

export async function listAnnouncementManage(): Promise<AnnouncementManageRow[]> {
  await requirePermission("announcement", "manage");
  const rows = await db
    .select({
      id: announcements.id,
      title: announcements.title,
      description: announcements.description,
      startDate: announcements.startDate,
      endDate: announcements.endDate,
      audience: announcements.audience,
      attachments: announcements.attachments,
      linkedSchedule: announcements.linkedSchedule,
      createdBy: announcements.createdBy,
      createdByName: users.namaLengkap,
      createdAt: announcements.createdAt,
      updatedAt: announcements.updatedAt,
      isPinned: announcements.isPinned,
      requiresAck: announcements.requiresAck,
      status: announcements.status,
      readCount: count(announcementReads.userId),
      acknowledgedCount:
        sql<number>`count(*) filter (where ${announcementReads.acknowledgedAt} is not null)::int`.as(
          "acknowledged_count",
        ),
    })
    .from(announcements)
    .leftJoin(users, eq(announcements.createdBy, users.id))
    .leftJoin(announcementReads, eq(announcementReads.announcementId, announcements.id))
    .groupBy(
      announcements.id,
      announcements.title,
      announcements.description,
      announcements.startDate,
      announcements.endDate,
      announcements.audience,
      announcements.attachments,
      announcements.linkedSchedule,
      announcements.isPinned,
      announcements.status,
      announcements.createdBy,
      users.namaLengkap,
      announcements.createdAt,
      announcements.updatedAt,
      announcements.requiresAck,
    )
    .orderBy(desc(announcements.isPinned), desc(announcements.createdAt));

  return rows.map((row) => ({
    ...row,
    attachments: normalizeAttachments(row.attachments),
    linkedSchedule: normalizeLinkedSchedule(row.linkedSchedule),
    readCount: Number(row.readCount) || 0,
    acknowledgedCount: Number(row.acknowledgedCount) || 0,
    status: row.status as "draft" | "published",
  }));
}

export async function createAnnouncement(data: unknown) {
  const session = await requirePermission("announcement", "create");
  const parsed = announcementCreateSchema.parse(data);
  const audience = normalizeAudience(parsed.audience);
  const linkedSchedule = normalizeLinkedSchedule(parsed.linkedSchedule);

  const row = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(announcements)
      .values({
        id: crypto.randomUUID(),
        title: parsed.title,
        description: sanitizeAnnouncementHtml(parsed.description),
        startDate: parsed.startDate,
        endDate: parsed.endDate,
        audience,
        attachments: normalizeAttachments(parsed.attachments),
        linkedSchedule,
        isPinned: parsed.isPinned,
        requiresAck: parsed.requiresAck,
        status: parsed.status,
        createdBy: session.user.id,
      })
      .returning();

    if (!inserted) throw new Error("Gagal membuat pengumuman.");

    const auditId = await writeAuditLogReturningId(
      {
        userId: session.user.id,
        aksi: "CREATE_ANNOUNCEMENT",
        entitasType: "announcement",
        entitasId: inserted.id,
        detail: { title: parsed.title, status: parsed.status },
      },
      tx,
    );

    if (parsed.status === "published") {
      await notifyAnnouncementPublished(
        {
          announcementId: inserted.id,
          title: parsed.title,
          startDate: parsed.startDate,
          audience,
          requiresAck: parsed.requiresAck,
          linkedSchedule,
          publishVersion: String(auditId),
        },
        tx,
      );
    }

    return inserted;
  });

  revalidatePath("/pengumuman");
  revalidatePath("/dashboard");
  if (parsed.status === "published") {
    revalidateNotificationPaths();
  }
  return { ok: true as const, data: row };
}

export async function updateAnnouncement(data: unknown) {
  const session = await requirePermission("announcement", "update");
  const parsed = announcementUpdateSchema.parse(data);
  const audience = normalizeAudience(parsed.audience);
  const nextAttachments = normalizeAttachments(parsed.attachments);
  const linkedSchedule = normalizeLinkedSchedule(parsed.linkedSchedule);

  const txResult = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        attachments: announcements.attachments,
        status: announcements.status,
      })
      .from(announcements)
      .where(eq(announcements.id, parsed.id))
      .for("update");

    if (!existing) return null;

    const [updated] = await tx
      .update(announcements)
      .set({
        title: parsed.title,
        description: sanitizeAnnouncementHtml(parsed.description),
        startDate: parsed.startDate,
        endDate: parsed.endDate,
        audience,
        attachments: nextAttachments,
        linkedSchedule,
        isPinned: parsed.isPinned,
        requiresAck: parsed.requiresAck,
        status: parsed.status,
        updatedAt: new Date(),
      })
      .where(eq(announcements.id, parsed.id))
      .returning();

    if (!updated) return null;

    const auditId = await writeAuditLogReturningId(
      {
        userId: session.user.id,
        aksi: "UPDATE_ANNOUNCEMENT",
        entitasType: "announcement",
        entitasId: updated.id,
        detail: { title: parsed.title, status: parsed.status },
      },
      tx,
    );

    const becamePublished =
      existing.status === "draft" && parsed.status === "published";
    if (becamePublished) {
      await notifyAnnouncementPublished(
        {
          announcementId: updated.id,
          title: parsed.title,
          startDate: parsed.startDate,
          audience,
          requiresAck: parsed.requiresAck,
          linkedSchedule,
          publishVersion: String(auditId),
        },
        tx,
      );
    }

    return {
      row: updated,
      existingAttachments: existing.attachments ?? [],
      becamePublished,
    };
  });

  if (!txResult) {
    return { ok: false as const, error: "Pengumuman tidak ditemukan." };
  }

  const nextUrlSet = new Set(nextAttachments.map((item) => item.url));
  const removedUrls = txResult.existingAttachments
    .map((item) => item.url)
    .filter((url) => !nextUrlSet.has(url));
  if (removedUrls.length > 0) {
    await safeDeleteStorageByUrls(removedUrls);
  }

  revalidatePath("/pengumuman");
  revalidatePath("/dashboard");
  if (txResult.becamePublished) {
    revalidateNotificationPaths();
  }
  return { ok: true as const, data: txResult.row };
}

export async function deleteAnnouncement(input: unknown) {
  const session = await requirePermission("announcement", "delete");
  const parsed = announcementDeleteSchema.parse(input);

  const [existing] = await db
    .select({
      id: announcements.id,
      title: announcements.title,
      attachments: announcements.attachments,
    })
    .from(announcements)
    .where(eq(announcements.id, parsed.id))
    .limit(1);

  if (!existing) return { ok: false as const, error: "Pengumuman tidak ditemukan." };

  await db.delete(announcements).where(eq(announcements.id, parsed.id));
  await safeDeleteStorageByUrls((existing.attachments ?? []).map((item) => item.url));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "DELETE_ANNOUNCEMENT",
    entitasType: "announcement",
    entitasId: parsed.id,
    detail: { title: existing.title },
  });

  revalidatePath("/pengumuman");
  revalidatePath("/dashboard");
  return { ok: true as const };
}

export async function duplicateAnnouncement(input: unknown) {
  const session = await requirePermission("announcement", "create");
  const parsed = announcementDuplicateSchema.parse(input);

  const [source] = await db
    .select()
    .from(announcements)
    .where(eq(announcements.id, parsed.id))
    .limit(1);

  if (!source) return { ok: false as const, error: "Pengumuman tidak ditemukan." };

  const today = getTodayJakarta();
  const [row] = await db
    .insert(announcements)
    .values({
      id: crypto.randomUUID(),
      title: `${source.title} (Salinan)`,
      description: source.description,
      startDate: today,
      endDate: today,
      audience: source.audience,
      attachments: source.attachments,
      linkedSchedule: source.linkedSchedule,
      isPinned: false,
      requiresAck: source.requiresAck,
      status: "draft",
      createdBy: session.user.id,
    })
    .returning();

  if (!row) return { ok: false as const, error: "Gagal menduplikat pengumuman." };

  await writeAuditLog({
    userId: session.user.id,
    aksi: "DUPLICATE_ANNOUNCEMENT",
    entitasType: "announcement",
    entitasId: row.id,
    detail: { sourceId: source.id, title: row.title },
  });

  revalidatePath("/pengumuman");
  return { ok: true as const, data: row };
}

export async function markAnnouncementAsRead(input: unknown) {
  const session = await requirePermission("announcement", "view");
  const parsed = announcementMarkReadSchema.parse(input);
  const today = getTodayJakarta();
  const role = (session.user as { role?: string }).role ?? null;

  const [userRow] = await db
    .select({ divisiId: users.divisiId })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  const [announcement] = await db
    .select({
      id: announcements.id,
      audience: announcements.audience,
      startDate: announcements.startDate,
      endDate: announcements.endDate,
    })
    .from(announcements)
    .where(eq(announcements.id, parsed.id))
    .limit(1);

  if (!announcement) return { ok: false as const, error: "Pengumuman tidak ditemukan." };
  if (announcement.startDate > today || announcement.endDate < today) {
    return { ok: false as const, error: "Pengumuman tidak aktif." };
  }
  if (!canAccessAnnouncement(announcement.audience, role, userRow?.divisiId ?? null)) {
    return { ok: false as const, error: "Anda tidak memiliki akses ke pengumuman ini." };
  }

  await db
    .insert(announcementReads)
    .values({ announcementId: parsed.id, userId: session.user.id, readAt: new Date() })
    .onConflictDoNothing();

  revalidatePath("/pengumuman");
  revalidatePath("/dashboard");
  return { ok: true as const };
}

export async function acknowledgeAnnouncement(input: unknown) {
  const session = await requirePermission("announcement", "view");
  const parsed = announcementAcknowledgeSchema.parse(input);
  const today = getTodayJakarta();
  const role = (session.user as { role?: string }).role ?? null;

  const [userRow] = await db
    .select({ divisiId: users.divisiId })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  const [announcement] = await db
    .select({
      id: announcements.id,
      audience: announcements.audience,
      startDate: announcements.startDate,
      endDate: announcements.endDate,
      requiresAck: announcements.requiresAck,
    })
    .from(announcements)
    .where(eq(announcements.id, parsed.id))
    .limit(1);

  if (!announcement) return { ok: false as const, error: "Pengumuman tidak ditemukan." };
  if (announcement.startDate > today || announcement.endDate < today) {
    return { ok: false as const, error: "Pengumuman tidak aktif." };
  }
  if (!canAccessAnnouncement(announcement.audience, role, userRow?.divisiId ?? null)) {
    return { ok: false as const, error: "Anda tidak memiliki akses ke pengumuman ini." };
  }
  if (!announcement.requiresAck) {
    return { ok: false as const, error: "Pengumuman ini tidak memerlukan konfirmasi baca." };
  }

  await db
    .insert(announcementReads)
    .values({
      announcementId: parsed.id,
      userId: session.user.id,
      readAt: new Date(),
      acknowledgedAt: new Date(),
    })
    .onConflictDoNothing();

  await db
    .update(announcementReads)
    .set({ acknowledgedAt: new Date() })
    .where(
      and(
        eq(announcementReads.announcementId, parsed.id),
        eq(announcementReads.userId, session.user.id),
        sql`${announcementReads.acknowledgedAt} IS NULL`,
      ),
    );

  revalidatePath("/pengumuman");
  revalidatePath("/dashboard");
  return { ok: true as const };
}

export async function markAllAnnouncementsAsRead() {
  const session = await requirePermission("announcement", "view");
  const inbox = await listAnnouncementInbox();
  const unread = inbox.filter((row) => !row.isRead);
  if (unread.length === 0) return { ok: true as const, count: 0 };

  await db
    .insert(announcementReads)
    .values(
      unread.map((row) => ({
        announcementId: row.id,
        userId: session.user.id,
        readAt: new Date(),
      })),
    )
    .onConflictDoNothing();

  revalidatePath("/pengumuman");
  revalidatePath("/dashboard");
  return { ok: true as const, count: unread.length };
}

export async function getAnnouncementReaders(
  input: unknown,
): Promise<{ ok: true; data: AnnouncementReaderRow[] } | { ok: false; error: string }> {
  await requirePermission("announcement", "manage");
  const parsed = announcementGetReadersSchema.parse(input);

  const rows = await db
    .select({
      userId: announcementReads.userId,
      namaLengkap: users.namaLengkap,
      readAt: announcementReads.readAt,
      acknowledgedAt: announcementReads.acknowledgedAt,
    })
    .from(announcementReads)
    .leftJoin(users, eq(announcementReads.userId, users.id))
    .where(eq(announcementReads.announcementId, parsed.id))
    .orderBy(asc(announcementReads.readAt));

  return { ok: true as const, data: rows };
}

export async function getAnnouncementAudienceOptions() {
  await requireSession();
  return db.select({ id: divisi.id, nama: divisi.nama }).from(divisi).orderBy(asc(divisi.nama));
}

export type AnnouncementScheduleClassOption = {
  id: string;
  namaKelas: string;
  program: string;
  tipe: string;
  mode: string;
  jumlahUjian: number;
  jumlahAdminJaga: number;
  isAnnounced: boolean;
};

export async function getAnnouncedScheduleClassIds(): Promise<string[]> {
  await requireSession();
  const today = getTodayJakarta();
  const rows = await db
    .select({ linkedSchedule: announcements.linkedSchedule })
    .from(announcements)
    .where(
      and(
        eq(announcements.status, "published"),
        gte(announcements.endDate, today),
        sql`${announcements.linkedSchedule} is not null`,
      ),
    );

  const ids = new Set<string>();
  for (const row of rows) {
    const linked = normalizeLinkedSchedule(row.linkedSchedule);
    if (!linked) continue;
    for (const kelasId of linked.kelasIds) {
      ids.add(kelasId);
    }
  }
  return Array.from(ids);
}

export async function getAnnouncementScheduleClassOptions(): Promise<
  AnnouncementScheduleClassOption[]
> {
  await requirePermission("announcement", "manage");
  const today = getTodayJakarta();

  const [kelasRows, ujianCounts, adminJagaCounts, announcedIds] = await Promise.all([
    db
      .select({
        id: kelasUjian.id,
        namaKelas: kelasUjian.namaKelas,
        program: kelasUjian.program,
        tipe: kelasUjian.tipe,
        mode: kelasUjian.mode,
      })
      .from(kelasUjian)
      .orderBy(desc(kelasUjian.createdAt), asc(kelasUjian.namaKelas)),
    db
      .select({
        kelasId: jadwalUjian.kelasId,
        total: sql<number>`count(*)::int`,
      })
      .from(jadwalUjian)
      .where(gte(jadwalUjian.tanggalUjian, today))
      .groupBy(jadwalUjian.kelasId),
    db
      .select({
        kelasId: jadwalAdminJaga.kelasId,
        total: sql<number>`count(*)::int`,
      })
      .from(jadwalAdminJaga)
      .where(gte(jadwalAdminJaga.tanggal, today))
      .groupBy(jadwalAdminJaga.kelasId),
    getAnnouncedScheduleClassIds(),
  ]);

  const ujianMap = new Map(ujianCounts.map((r) => [r.kelasId, Number(r.total) || 0]));
  const adminMap = new Map(adminJagaCounts.map((r) => [r.kelasId, Number(r.total) || 0]));
  const announcedSet = new Set(announcedIds);

  return kelasRows
    .map((k) => ({
      id: k.id,
      namaKelas: k.namaKelas,
      program: k.program,
      tipe: k.tipe,
      mode: k.mode,
      jumlahUjian: ujianMap.get(k.id) ?? 0,
      jumlahAdminJaga: adminMap.get(k.id) ?? 0,
      isAnnounced: announcedSet.has(k.id),
    }))
    .filter((k) => k.jumlahUjian > 0 || k.jumlahAdminJaga > 0);
}

export type AnnouncementLinkedScheduleData = {
  linkedSchedule: AnnouncementLinkedSchedule;
  currentUserId: string;
  pengawasRows: LinkedPengawasScheduleRow[];
  adminJagaRows: LinkedAdminJagaScheduleRow[];
};

export async function getAnnouncementLinkedScheduleData(
  announcementId: string,
): Promise<
  | { ok: true; data: AnnouncementLinkedScheduleData }
  | { ok: false; error: string }
> {
  const session = await requirePermission("announcement", "view");
  const role = (session.user as { role?: string }).role ?? null;

  const [announcement] = await db
    .select({
      id: announcements.id,
      audience: announcements.audience,
      linkedSchedule: announcements.linkedSchedule,
      startDate: announcements.startDate,
      status: announcements.status,
    })
    .from(announcements)
    .where(eq(announcements.id, announcementId))
    .limit(1);

  if (!announcement) {
    return { ok: false, error: "Pengumuman tidak ditemukan." };
  }

  const linkedSchedule = normalizeLinkedSchedule(announcement.linkedSchedule);
  if (!linkedSchedule) {
    return { ok: false, error: "Pengumuman ini tidak menautkan jadwal." };
  }

  if (role !== "admin") {
    const [userRow] = await db
      .select({ divisiId: users.divisiId })
      .from(users)
      .where(eq(users.id, session.user.id))
      .limit(1);

    if (
      announcement.status !== "published" ||
      !canAccessAnnouncement(announcement.audience, role, userRow?.divisiId ?? null)
    ) {
      return { ok: false, error: "Anda tidak memiliki akses ke pengumuman ini." };
    }
  }

  let pengawasRows: LinkedPengawasScheduleRow[] = [];
  if (linkedSchedule.includePengawas) {
    const ujianList = await db
      .select({
        ujianId: jadwalUjian.id,
        kelasId: jadwalUjian.kelasId,
        namaKelas: kelasUjian.namaKelas,
        program: kelasUjian.program,
        tanggalUjian: jadwalUjian.tanggalUjian,
        jamMulai: jadwalUjian.jamMulai,
        jamSelesai: jadwalUjian.jamSelesai,
        mataPelajaran: jadwalUjian.mataPelajaran,
      })
      .from(jadwalUjian)
      .innerJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
      .where(
        and(
          inArray(jadwalUjian.kelasId, linkedSchedule.kelasIds),
          gte(jadwalUjian.tanggalUjian, announcement.startDate),
        ),
      )
      .orderBy(
        asc(kelasUjian.namaKelas),
        asc(jadwalUjian.tanggalUjian),
        asc(jadwalUjian.jamMulai),
      );

    const ujianIds = ujianList.map((u) => u.ujianId);
    const assignRows =
      ujianIds.length > 0
        ? await db
            .select({
              ujianId: penugasanPengawas.ujianId,
              pengawasId: penugasanPengawas.pengawasId,
              nama: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as(
                "nama_pengawas",
              ),
              userId: pengawas.userId,
            })
            .from(penugasanPengawas)
            .innerJoin(pengawas, eq(penugasanPengawas.pengawasId, pengawas.id))
            .leftJoin(users, eq(pengawas.userId, users.id))
            .where(inArray(penugasanPengawas.ujianId, ujianIds))
            .orderBy(asc(sql`coalesce(${users.namaLengkap}, ${pengawas.nama})`))
        : [];

    const assignMap = new Map<
      string,
      Array<{ pengawasId: string; nama: string; userId: string | null }>
    >();
    for (const row of assignRows) {
      const list = assignMap.get(row.ujianId) ?? [];
      list.push({
        pengawasId: row.pengawasId,
        nama: row.nama,
        userId: row.userId ?? null,
      });
      assignMap.set(row.ujianId, list);
    }

    pengawasRows = ujianList.map((u) => ({
      ujianId: u.ujianId,
      kelasId: u.kelasId,
      namaKelas: u.namaKelas,
      program: u.program,
      tanggalUjian: u.tanggalUjian,
      jamMulai: u.jamMulai,
      jamSelesai: u.jamSelesai,
      mataPelajaran: (u.mataPelajaran ?? []) as string[],
      pengawasList: assignMap.get(u.ujianId) ?? [],
    }));
  }

  let adminJagaRows: LinkedAdminJagaScheduleRow[] = [];
  if (linkedSchedule.includeAdminJaga) {
    const rawAdminRows = await db
      .select({
        id: jadwalAdminJaga.id,
        kelasId: jadwalAdminJaga.kelasId,
        namaKelas: kelasUjian.namaKelas,
        program: kelasUjian.program,
        tanggal: jadwalAdminJaga.tanggal,
        jamMulai: jadwalAdminJaga.jamMulai,
        jamSelesai: jadwalAdminJaga.jamSelesai,
        materi: jadwalAdminJaga.materi,
        pengawasId: jadwalAdminJaga.pengawasId,
        namaPengawas: sql<string>`coalesce(${users.namaLengkap}, ${pengawas.nama})`.as(
          "nama_pengawas",
        ),
        userId: pengawas.userId,
        catatan: jadwalAdminJaga.catatan,
      })
      .from(jadwalAdminJaga)
      .innerJoin(kelasUjian, eq(jadwalAdminJaga.kelasId, kelasUjian.id))
      .innerJoin(pengawas, eq(jadwalAdminJaga.pengawasId, pengawas.id))
      .leftJoin(users, eq(pengawas.userId, users.id))
      .where(
        and(
          inArray(jadwalAdminJaga.kelasId, linkedSchedule.kelasIds),
          gte(jadwalAdminJaga.tanggal, announcement.startDate),
        ),
      )
      .orderBy(
        asc(kelasUjian.namaKelas),
        asc(jadwalAdminJaga.tanggal),
        asc(jadwalAdminJaga.jamMulai),
        asc(sql`coalesce(${users.namaLengkap}, ${pengawas.nama})`),
      );

    adminJagaRows = rawAdminRows.map((r) => ({
      ...r,
      userId: r.userId ?? null,
    }));
  }

  return {
    ok: true,
    data: {
      linkedSchedule,
      currentUserId: session.user.id,
      pengawasRows,
      adminJagaRows,
    },
  };
}

export async function uploadAnnouncementAttachment(data: unknown) {
  const session = await requirePermission("announcement", "manage");
  const parsed = announcementUploadFileSchema.parse(data);
  enforceUploadRateLimit(session.user.id);
  const prepared = prepareUploadPayload(parsed);

  const storage = getStorageProvider();
  const uploaded = await storage.upload({
    body: prepared.body,
    fileName: prepared.fileName,
    contentType: prepared.contentType,
    folder: "announcements/attachments",
  });

  return {
    ok: true as const,
    data: {
      fileName: uploaded.fileName || prepared.fileName,
      url: uploaded.url,
      contentType: uploaded.contentType || prepared.contentType,
      size: uploaded.size ?? prepared.size,
    } satisfies AnnouncementAttachment,
  };
}
