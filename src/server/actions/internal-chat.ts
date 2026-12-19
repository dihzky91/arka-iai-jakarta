"use server";

import { and, asc, count, desc, eq, gte, ilike, ne, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  divisi,
  internalChatMessages,
  kelasPelatihan,
  projects,
  suratKeluar,
  suratMasuk,
  users,
} from "@/server/db/schema";
import { getCurrentUserAccess, requireSession } from "@/server/actions/auth";
import { isProjectAdmin, projectVisibilityCondition } from "@/server/lib/project-visibility";
import {
  buildNotificationEventKey,
  emitNotification,
  revalidateNotificationPaths,
} from "@/server/lib/notifications";
import { getStorageProvider } from "@/lib/storage";
import { sanitizeFileName } from "@/lib/storage/utils";
import { enforceUploadRateLimit } from "@/lib/rate-limit/upload-guard";

const CHAT_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const CHAT_ALLOWED_MIME_PREFIXES = [
  "image/",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument",
  "application/vnd.ms-excel",
  "text/plain",
];

export type ChatContact = {
  id: string;
  namaLengkap: string;
  avatarUrl: string | null;
  jabatan: string | null;
  divisiNama: string | null;
  unreadCount: number;
  lastMessage: string | null;
  lastMessageAt: string | null;
};

export type ChatMessageItem = {
  id: string;
  senderId: string;
  receiverId: string;
  body: string;
  attachmentUrl: string | null;
  attachmentName: string | null;
  attachmentType: string | null;
  replyToId: string | null;
  replyToPreview: string | null;
  editedAt: string | null;
  reactions: Record<string, string[]>;
  isRead: boolean;
  createdAt: string;
};

export async function countUnreadChatMessages(): Promise<number> {
  const session = await requireSession();
  const [row] = await db
    .select({ total: count() })
    .from(internalChatMessages)
    .where(
      and(
        eq(internalChatMessages.receiverId, session.user.id),
        eq(internalChatMessages.isRead, false),
      ),
    );
  return Number(row?.total ?? 0);
}

export async function getChatContacts(): Promise<{
  currentUserId: string;
  contacts: ChatContact[];
}> {
  const session = await requireSession();
  const me = session.user.id;

  const [activeUsers, recentMessages] = await Promise.all([
    db
      .select({
        id: users.id,
        namaLengkap: users.namaLengkap,
        avatarUrl: users.avatarUrl,
        jabatan: users.jabatan,
        divisiNama: divisi.nama,
      })
      .from(users)
      .leftJoin(divisi, eq(users.divisiId, divisi.id))
      .where(and(eq(users.isActive, true), ne(users.id, me)))
      .orderBy(asc(users.namaLengkap)),
    db
      .select({
        senderId: internalChatMessages.senderId,
        receiverId: internalChatMessages.receiverId,
        body: internalChatMessages.body,
        attachmentName: internalChatMessages.attachmentName,
        isRead: internalChatMessages.isRead,
        createdAt: internalChatMessages.createdAt,
      })
      .from(internalChatMessages)
      .where(
        or(
          eq(internalChatMessages.senderId, me),
          eq(internalChatMessages.receiverId, me),
        ),
      )
      .orderBy(desc(internalChatMessages.createdAt))
      .limit(300),
  ]);

  const unreadByPeer = new Map<string, number>();
  const lastByPeer = new Map<string, { body: string; at: string }>();

  for (const msg of recentMessages) {
    const peerId = msg.senderId === me ? msg.receiverId : msg.senderId;
    if (!lastByPeer.has(peerId)) {
      const preview =
        msg.body.trim() || (msg.attachmentName ? `📎 ${msg.attachmentName}` : "Lampiran");
      lastByPeer.set(peerId, {
        body: preview,
        at: msg.createdAt.toISOString(),
      });
    }
    if (msg.receiverId === me && !msg.isRead) {
      unreadByPeer.set(peerId, (unreadByPeer.get(peerId) ?? 0) + 1);
    }
  }

  const contacts: ChatContact[] = activeUsers
    .map((u) => {
      const last = lastByPeer.get(u.id);
      return {
        id: u.id,
        namaLengkap: u.namaLengkap,
        avatarUrl: u.avatarUrl,
        jabatan: u.jabatan,
        divisiNama: u.divisiNama,
        unreadCount: unreadByPeer.get(u.id) ?? 0,
        lastMessage: last?.body ?? null,
        lastMessageAt: last?.at ?? null,
      };
    })
    .sort((a, b) => {
      if (a.lastMessageAt && b.lastMessageAt) {
        return b.lastMessageAt.localeCompare(a.lastMessageAt);
      }
      if (a.lastMessageAt) return -1;
      if (b.lastMessageAt) return 1;
      return a.namaLengkap.localeCompare(b.namaLengkap);
    });

  return { currentUserId: me, contacts };
}

export async function getChatThread(
  peerUserId: string,
  since?: string,
): Promise<ChatMessageItem[]> {
  const session = await requireSession();
  const me = session.user.id;

  // Inclusive timestamp boundary avoids dropping messages sharing a millisecond.
  // The client deduplicates by ID and periodically reconciles the full window.
  const cursor = since ? z.string().datetime().parse(since) : null;
  const rows = await db
    .select()
    .from(internalChatMessages)
    .where(
      and(
        or(
          and(
            eq(internalChatMessages.senderId, me),
            eq(internalChatMessages.receiverId, peerUserId),
          ),
          and(
            eq(internalChatMessages.senderId, peerUserId),
            eq(internalChatMessages.receiverId, me),
          ),
        ),
        cursor ? gte(internalChatMessages.createdAt, new Date(cursor)) : undefined,
      ),
    )
    .orderBy(desc(internalChatMessages.createdAt), desc(internalChatMessages.id))
    .limit(80);

  const hasUnread = rows.some((r) => r.receiverId === me && !r.isRead);
  if (hasUnread) {
    await db
      .update(internalChatMessages)
      .set({ isRead: true, readAt: new Date() })
      .where(
        and(
          eq(internalChatMessages.senderId, peerUserId),
          eq(internalChatMessages.receiverId, me),
          eq(internalChatMessages.isRead, false),
        ),
      );
  }

  return rows.reverse().map((r) => ({
    id: r.id,
    senderId: r.senderId,
    receiverId: r.receiverId,
    body: r.body,
    attachmentUrl: r.attachmentUrl ?? null,
    attachmentName: r.attachmentName ?? null,
    attachmentType: r.attachmentType ?? null,
    replyToId: r.replyToId ?? null,
    replyToPreview: r.replyToPreview ?? null,
    editedAt: r.editedAt ? r.editedAt.toISOString() : null,
    reactions: r.reactions ?? {},
    isRead: r.isRead,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function uploadChatAttachment(formData: FormData) {
  const session = await requireSession();

  try {
    enforceUploadRateLimit(session.user.id);
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Terlalu banyak upload.",
    };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false as const, error: "File lampiran tidak ditemukan." };
  }
  if (file.size > CHAT_ATTACHMENT_MAX_BYTES) {
    return { ok: false as const, error: "Ukuran file maksimal 5 MB." };
  }

  const mime = file.type || "application/octet-stream";
  const allowed = CHAT_ALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p));
  if (!allowed) {
    return {
      ok: false as const,
      error: "Format file tidak didukung. Gunakan gambar, PDF, Word, Excel, atau TXT.",
    };
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const storage = getStorageProvider();
    const safeName = sanitizeFileName(file.name);
    const uploaded = await storage.upload({
      body: buffer,
      fileName: `${Date.now()}-${safeName}`,
      contentType: mime,
      folder: "internal-chat",
    });

    return {
      ok: true as const,
      url: uploaded.url,
      name: file.name,
      type: mime,
    };
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal mengunggah lampiran.",
    };
  }
}

const sendMessageSchema = z
  .object({
    receiverId: z.string().min(1),
    body: z.string().trim().max(2000).default(""),
    attachmentUrl: z.string().url().optional().nullable(),
    attachmentName: z.string().max(255).optional().nullable(),
    attachmentType: z.string().max(100).optional().nullable(),
    replyToId: z.string().optional().nullable(),
    replyToPreview: z.string().max(200).optional().nullable(),
  })
  .refine((v) => v.body.length > 0 || Boolean(v.attachmentUrl), {
    message: "Pesan atau lampiran tidak boleh kosong.",
  });

export async function sendChatMessage(
  input: z.infer<typeof sendMessageSchema>,
) {
  const session = await requireSession();
  const parsed = sendMessageSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Pesan tidak valid.",
    };
  }

  const {
    receiverId,
    body,
    attachmentUrl,
    attachmentName,
    attachmentType,
    replyToId,
    replyToPreview,
  } = parsed.data;
  if (receiverId === session.user.id) {
    return {
      ok: false as const,
      error: "Tidak dapat mengirim pesan ke diri sendiri.",
    };
  }

  const created = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(internalChatMessages)
      .values({
        senderId: session.user.id,
        receiverId,
        body,
        attachmentUrl: attachmentUrl || null,
        attachmentName: attachmentName || null,
        attachmentType: attachmentType || null,
        replyToId: replyToId || null,
        replyToPreview: replyToPreview || null,
        reactions: {},
        isRead: false,
      })
      .returning();

    if (!inserted) {
      return null;
    }

    const [senderRow] = await tx
      .select({ namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, session.user.id))
      .limit(1);

    const previewText =
      body.length > 0
        ? body.length > 80
          ? `${body.slice(0, 80)}…`
          : body
        : `📎 ${attachmentName ?? "Mengirim lampiran"}`;

    await emitNotification(
      {
        userId: receiverId,
        type: "system",
        title: `Pesan Baru dari ${senderRow?.namaLengkap ?? "Rekan Kerja"}`,
        message: previewText,
        entitasType: "internal_chat",
        entitasId: session.user.id,
        eventKey: buildNotificationEventKey("internal-chat", inserted.id),
        legacyAlwaysInApp: true,
      },
      tx,
    );

    return inserted;
  });

  if (!created) {
    return { ok: false as const, error: "Gagal mengirim pesan." };
  }

  revalidateNotificationPaths();

  return {
    ok: true as const,
    message: {
      id: created.id,
      senderId: created.senderId,
      receiverId: created.receiverId,
      body: created.body,
      attachmentUrl: created.attachmentUrl ?? null,
      attachmentName: created.attachmentName ?? null,
      attachmentType: created.attachmentType ?? null,
      replyToId: created.replyToId ?? null,
      replyToPreview: created.replyToPreview ?? null,
      editedAt: created.editedAt ? created.editedAt.toISOString() : null,
      reactions: created.reactions ?? {},
      isRead: created.isRead,
      createdAt: created.createdAt.toISOString(),
    } satisfies ChatMessageItem,
  };
}

export async function deleteChatMessage(messageId: string) {
  const session = await requireSession();
  const deleted = await db
    .delete(internalChatMessages)
    .where(
      and(
        eq(internalChatMessages.id, messageId),
        eq(internalChatMessages.senderId, session.user.id),
      ),
    )
    .returning({ id: internalChatMessages.id });

  if (deleted.length === 0) {
    return {
      ok: false as const,
      error: "Pesan tidak ditemukan atau bukan milik Anda.",
    };
  }

  return { ok: true as const };
}

export async function editChatMessage(input: {
  messageId: string;
  body: string;
}) {
  const session = await requireSession();
  const trimmed = input.body.trim();
  if (!trimmed || trimmed.length > 2000) {
    return { ok: false as const, error: "Isi pesan tidak valid." };
  }

  const now = new Date();
  const [updated] = await db
    .update(internalChatMessages)
    .set({ body: trimmed, editedAt: now })
    .where(
      and(
        eq(internalChatMessages.id, input.messageId),
        eq(internalChatMessages.senderId, session.user.id),
      ),
    )
    .returning({ id: internalChatMessages.id, body: internalChatMessages.body, editedAt: internalChatMessages.editedAt });

  if (!updated) {
    return { ok: false as const, error: "Pesan tidak ditemukan atau bukan milik Anda." };
  }

  return {
    ok: true as const,
    body: updated.body,
    editedAt: updated.editedAt ? updated.editedAt.toISOString() : now.toISOString(),
  };
}

const ALLOWED_REACTIONS = new Set(["👍", "✅", "🙏"]);

export async function toggleChatReaction(input: {
  messageId: string;
  emoji: string;
}) {
  const session = await requireSession();
  if (!ALLOWED_REACTIONS.has(input.emoji)) {
    return { ok: false as const, error: "Reaksi tidak didukung." };
  }

  const [msg] = await db
    .select({
      id: internalChatMessages.id,
      senderId: internalChatMessages.senderId,
      receiverId: internalChatMessages.receiverId,
      reactions: internalChatMessages.reactions,
    })
    .from(internalChatMessages)
    .where(eq(internalChatMessages.id, input.messageId))
    .limit(1);

  if (
    !msg ||
    (msg.senderId !== session.user.id && msg.receiverId !== session.user.id)
  ) {
    return { ok: false as const, error: "Pesan tidak ditemukan." };
  }
  if (msg.senderId === session.user.id) {
    return {
      ok: false as const,
      error: "Tidak dapat memberi reaksi pada pesan sendiri.",
    };
  }

  const nextReactions: Record<string, string[]> = { ...(msg.reactions ?? {}) };
  const currentUsers = new Set(nextReactions[input.emoji] ?? []);
  if (currentUsers.has(session.user.id)) {
    currentUsers.delete(session.user.id);
  } else {
    currentUsers.add(session.user.id);
  }

  if (currentUsers.size === 0) {
    delete nextReactions[input.emoji];
  } else {
    nextReactions[input.emoji] = Array.from(currentUsers);
  }

  await db
    .update(internalChatMessages)
    .set({ reactions: nextReactions })
    .where(eq(internalChatMessages.id, msg.id));

  return { ok: true as const, reactions: nextReactions };
}

export type ChatReferenceItem = {
  id: string;
  category: "Project" | "Kelas" | "Surat Masuk" | "Surat Keluar";
  title: string;
  href: string;
};

export async function searchChatReferences(
  rawQuery: string,
): Promise<ChatReferenceItem[]> {
  const session = await requireSession();
  const q = rawQuery.trim();
  if (q.length < 2) return [];

  // CP-09A: referensi hanya untuk objek yang boleh dilihat pengguna (judul project,
  // perihal surat, nama kelas tidak boleh bocor lewat pencarian chat).
  const access = await getCurrentUserAccess();
  if (!access) return [];
  const isAdmin = isProjectAdmin(access);
  const can = (cap: "projects:view" | "surat_masuk:view" | "surat_keluar:view") =>
    isAdmin || access.capabilities.includes(cap);

  const pattern = `%${q}%`;

  const [projectRows, kelasRows, suratMasukRows, suratKeluarRows] =
    await Promise.all([
      can("projects:view")
        ? db
            .select({ id: projects.id, title: projects.title })
            .from(projects)
            .where(and(ilike(projects.title, pattern), projectVisibilityCondition(session.user.id, isAdmin)))
            .limit(3)
        : Promise.resolve([] as { id: string; title: string }[]),
      // Jadwal kelas bersifat publik di Kalender; perilaku lama dipertahankan.
      db
        .select({ id: kelasPelatihan.id, namaKelas: kelasPelatihan.namaKelas })
        .from(kelasPelatihan)
        .where(ilike(kelasPelatihan.namaKelas, pattern))
        .limit(3),
      can("surat_masuk:view")
        ? db
            .select({ id: suratMasuk.id, perihal: suratMasuk.perihal })
            .from(suratMasuk)
            .where(ilike(suratMasuk.perihal, pattern))
            .limit(3)
        : Promise.resolve([] as { id: string; perihal: string }[]),
      can("surat_keluar:view")
        ? db
            .select({ id: suratKeluar.id, perihal: suratKeluar.perihal })
            .from(suratKeluar)
            .where(ilike(suratKeluar.perihal, pattern))
            .limit(3)
        : Promise.resolve([] as { id: string; perihal: string }[]),
    ]);

  return [
    ...projectRows.map((r) => ({
      id: `project-${r.id}`,
      category: "Project" as const,
      title: r.title,
      href: `/projects/${r.id}`,
    })),
    ...kelasRows.map((r) => ({
      id: `kelas-${r.id}`,
      category: "Kelas" as const,
      title: r.namaKelas,
      href: `/jadwal-otomatis/${r.id}`,
    })),
    ...suratMasukRows.map((r) => ({
      id: `sm-${r.id}`,
      category: "Surat Masuk" as const,
      title: r.perihal,
      href: `/surat-masuk/${r.id}`,
    })),
    ...suratKeluarRows.map((r) => ({
      id: `sk-${r.id}`,
      category: "Surat Keluar" as const,
      title: r.perihal,
      href: `/surat-keluar?highlight=${encodeURIComponent(r.id)}`,
    })),
  ].slice(0, 8);
}

export async function clearChatThread(peerUserId: string) {
  const session = await requireSession();
  const me = session.user.id;

  await db
    .delete(internalChatMessages)
    .where(
      or(
        and(
          eq(internalChatMessages.senderId, me),
          eq(internalChatMessages.receiverId, peerUserId),
        ),
        and(
          eq(internalChatMessages.senderId, peerUserId),
          eq(internalChatMessages.receiverId, me),
        ),
      ),
    );

  return { ok: true as const };
}
