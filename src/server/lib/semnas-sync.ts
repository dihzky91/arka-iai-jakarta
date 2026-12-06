import { and, eq, isNotNull, or } from "drizzle-orm";
import { db } from "@/server/db";
import {
  projectActivityLog,
  projectMembers,
  projects,
  projectSpeakers,
  projectTasks,
  users,
} from "@/server/db/schema";
import { env } from "@/lib/env";
import { sanitizeAnnouncementHtml } from "@/lib/html/announcementHtml";
import {
  buildDefaultSemnasTasks,
  mapSemnasEventToProjectFields,
  type SemnasEventDeletedInput,
  type SemnasEventSnapshotInput,
} from "@/lib/semnas-webhook";

async function resolveAdminUsers() {
  const admins = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(or(eq(users.role, "admin"), eq(users.isSuperAdmin, true)));

  return admins;
}

async function resolveSystemActorId(fallbackActorId?: string): Promise<string> {
  if (fallbackActorId) return fallbackActorId;

  if (env.SEMNAS_SYSTEM_USER_ID) {
    const [configured] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, env.SEMNAS_SYSTEM_USER_ID))
      .limit(1);
    if (configured) return configured.id;
  }

  const admins = await resolveAdminUsers();
  if (admins[0]) return admins[0].id;

  const [anyUser] = await db.select({ id: users.id }).from(users).limit(1);
  if (!anyUser) {
    throw new Error("Tidak ada user di ARKA untuk menjadi pembuat project Semnas.");
  }
  return anyUser.id;
}

async function syncSemnasSpeakers(
  projectId: string,
  speakers: SemnasEventSnapshotInput["speakers"],
) {
  // Hapus speaker lama yang berasal dari Semnas lalu insert ulang versi terbaru
  await db
    .delete(projectSpeakers)
    .where(
      and(
        eq(projectSpeakers.projectId, projectId),
        isNotNull(projectSpeakers.semnasSpeakerId),
      ),
    );

  if (speakers.length === 0) return;

  const now = new Date();
  await db.insert(projectSpeakers).values(
    speakers.map((s) => {
      const topicParts = [s.title, s.institution].filter(Boolean);
      return {
        projectId,
        nama: s.name.trim().slice(0, 255),
        email: s.email?.trim() ? s.email.trim().slice(0, 255) : null,
        topik: topicParts.length > 0 ? topicParts.join(" — ").slice(0, 255) : null,
        isExternal: true,
        semnasSpeakerId: s.id,
        createdAt: now,
        updatedAt: now,
      };
    }),
  );
}

export type SemnasSyncResult = {
  projectId: string;
  action: "created" | "updated" | "cancelled" | "ignored";
};

export async function syncProjectFromSemnasSnapshot(
  snapshot: SemnasEventSnapshotInput,
  options: { actorUserId?: string; source?: "webhook" | "manual_sync" } = {},
): Promise<SemnasSyncResult> {
  const mapped = mapSemnasEventToProjectFields(snapshot);
  const actorId = await resolveSystemActorId(options.actorUserId);
  const now = new Date();

  const [existing] = await db
    .select({
      id: projects.id,
      title: projects.title,
      startDate: projects.startDate,
      endDate: projects.endDate,
      lokasi: projects.lokasi,
    })
    .from(projects)
    .where(eq(projects.semnasEventId, snapshot.id))
    .limit(1);

  if (!existing) {
    const cleanDescription = snapshot.descriptionHtml?.trim()
      ? sanitizeAnnouncementHtml(snapshot.descriptionHtml)
      : null;

    const [created] = await db
      .insert(projects)
      .values({
        title: mapped.title,
        type: "Seminar",
        description: cleanDescription,
        startDate: mapped.startDate,
        endDate: mapped.endDate,
        waktuMulai: mapped.waktuMulai,
        waktuSelesai: mapped.waktuSelesai,
        lokasi: mapped.lokasi,
        tipePelaksanaan: mapped.tipePelaksanaan,
        skpMode: mapped.skpMode,
        skp: mapped.skp,
        maxPeserta: mapped.maxPeserta,
        priceMember: mapped.priceMember,
        priceNonMember: mapped.priceNonMember,
        status: "not_started",
        semnasEventId: mapped.semnasEventId,
        semnasEventSlug: mapped.semnasEventSlug,
        semnasLastSyncedAt: now,
        semnasSnapshot: mapped.semnasSnapshot,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: projects.id });

    const projectId = created!.id;

    // 1. Tambahkan semua admin sebagai anggota awal project
    const admins = await resolveAdminUsers();
    const memberIds = Array.from(new Set([actorId, ...admins.map((a) => a.id)]));
    if (memberIds.length > 0) {
      await db
        .insert(projectMembers)
        .values(
          memberIds.map((userId) => ({
            projectId,
            userId,
            role: "owner",
            addedBy: actorId,
            addedAt: now,
          })),
        )
        .onConflictDoNothing();
    }

    // 2. Buat daftar task default koordinasi internal
    const defaultTasks = buildDefaultSemnasTasks(mapped.startDate);
    await db.insert(projectTasks).values(
      defaultTasks.map((t) => ({
        projectId,
        title: t.title,
        description: t.description,
        status: "todo" as const,
        dueDate: t.dueDate,
        relatedEntityType: t.relatedEntityType,
        relatedEntityId: t.relatedEntityId,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
      })),
    );

    // 3. Sinkronkan narasumber dari Semnas
    await syncSemnasSpeakers(projectId, snapshot.speakers);

    // 4. Catat activity log
    await db.insert(projectActivityLog).values({
      projectId,
      userId: actorId,
      action: "semnas_project_created",
      description:
        options.source === "manual_sync"
          ? `Project dibuat via sinkronisasi manual dari Semnas JKT (Event #${snapshot.id}).`
          : `Project dibuat otomatis dari Semnas JKT (Event #${snapshot.id}).`,
      createdAt: now,
    });

    return { projectId, action: "created" };
  }

  // Update hanya field yang dimiliki Semnas; status, task, file, tim internal tetap aman.
  await db
    .update(projects)
    .set({
      title: mapped.title,
      startDate: mapped.startDate,
      endDate: mapped.endDate,
      waktuMulai: mapped.waktuMulai,
      waktuSelesai: mapped.waktuSelesai,
      lokasi: mapped.lokasi,
      tipePelaksanaan: mapped.tipePelaksanaan,
      skpMode: mapped.skpMode,
      skp: mapped.skp,
      maxPeserta: mapped.maxPeserta,
      priceMember: mapped.priceMember,
      priceNonMember: mapped.priceNonMember,
      semnasEventSlug: mapped.semnasEventSlug,
      semnasLastSyncedAt: now,
      semnasSnapshot: mapped.semnasSnapshot,
      updatedAt: now,
    })
    .where(eq(projects.id, existing.id));

  await syncSemnasSpeakers(existing.id, snapshot.speakers);

  const changes: string[] = [];
  if (existing.title !== mapped.title) {
    changes.push(`judul → "${mapped.title}"`);
  }
  if (existing.startDate !== mapped.startDate || existing.endDate !== mapped.endDate) {
    changes.push(`jadwal → ${mapped.startDate ?? "-"} s/d ${mapped.endDate ?? "-"}`);
  }
  if ((existing.lokasi ?? null) !== (mapped.lokasi ?? null)) {
    changes.push(`lokasi → "${mapped.lokasi ?? "-"}"`);
  }

  if (changes.length > 0 || options.source === "manual_sync") {
    await db.insert(projectActivityLog).values({
      projectId: existing.id,
      userId: actorId,
      action: "semnas_project_synced",
      description:
        changes.length > 0
          ? `Sinkronisasi dari Semnas JKT memperbarui: ${changes.join(", ")}.`
          : `Sinkronisasi manual data & metrik dari Semnas JKT selesai.`,
      createdAt: now,
    });
  }

  return { projectId: existing.id, action: "updated" };
}

export async function cancelProjectFromSemnasDeleted(
  deleted: SemnasEventDeletedInput,
  options: { actorUserId?: string } = {},
): Promise<SemnasSyncResult | null> {
  const [existing] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.semnasEventId, deleted.id))
    .limit(1);

  if (!existing) return null;

  const actorId = await resolveSystemActorId(options.actorUserId);
  const now = new Date();

  await db
    .update(projects)
    .set({
      status: "cancelled",
      semnasLastSyncedAt: now,
      updatedAt: now,
    })
    .where(eq(projects.id, existing.id));

  await db.insert(projectActivityLog).values({
    projectId: existing.id,
    userId: actorId,
    action: "semnas_event_deleted",
    description: `Event "${deleted.title}" (#${deleted.id}) dihapus di Semnas JKT. Status project diubah menjadi Dibatalkan (arsip & file ARKA tetap dipertahankan).`,
    createdAt: now,
  });

  return { projectId: existing.id, action: "cancelled" };
}
