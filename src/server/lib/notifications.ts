import "server-only";

import { and, eq, gt, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  notificationEvents,
  notificationPushDeliveries,
  notificationPushSubscriptions,
  notifications,
  session as sessionTable,
  users,
  type Notification,
} from "@/server/db/schema";
import { isFeatureEnabledForUser, filterUsersEnabledForFeature } from "@/server/lib/attendance-notification-rollout";
import {
  checkNotificationPreference,
  getEffectiveNotificationPreferencesBatch,
} from "@/server/lib/notification-preferences";
import { sendTemplatedEmail } from "@/lib/email/template-engine";
import { sendEmail } from "@/lib/email";
import type { NotificationType } from "@/lib/notifications";
import {
  APP_TIME_ZONE,
  getTodayIsoInJakarta,
  parseIsoDateInJakarta,
} from "@/lib/utils";

export type NotificationExecutor = DB | DBTransaction;

export const DEFAULT_PUSH_EXPIRY_MS = 24 * 60 * 60 * 1000;

export interface NotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  entitasType?: string;
  entitasId?: string;
}

export interface EmitNotificationInput extends NotificationInput {
  eventKey: string;
  occurredAt?: Date;
  expiresAt?: Date | null;
  /**
   * Penanda producer yang pada baseline sebelum D-02 selalu menulis inbox tanpa cek toggle in-app
   * (chat, pengumuman, tukar jadwal, catatan weekend). Selama gate D-02
   * (`NOTIFICATION_ENFORCE_DIRECT_INAPP_PREF=true`) belum diaktifkan, perilaku inbox existing
   * dipertahankan apa adanya agar rollout `off` tidak mengubah perilaku inbox lama.
   */
  legacyAlwaysInApp?: boolean;
}

export function shouldEnforceDirectProducerInAppPreference(): boolean {
  return (
    (process.env.NOTIFICATION_ENFORCE_DIRECT_INAPP_PREF ?? "")
      .trim()
      .toLowerCase() === "true"
  );
}

export interface EmitNotificationResult {
  eventId: string;
  inboxId: string | null;
  accepted: boolean;
  duplicate: boolean;
  enqueuedPushCount: number;
}

export interface EmitNotificationBulkResult {
  acceptedCount: number;
  duplicateCount: number;
  inboxInsertedCount: number;
  enqueuedPushCount: number;
  events: Array<{
    userId: string;
    eventKey: string;
    eventId: string;
    accepted: boolean;
  }>;
}

export function revalidateNotificationPaths(): void {
  try {
    revalidatePath("/dashboard");
    revalidatePath("/notifikasi");
  } catch {
    // Abaikan ketika dipanggil dari route cron atau test tanpa Next request store.
  }
}

const safeRevalidateNotificationPaths = revalidateNotificationPaths;

/**
 * Membangun event key deterministik per namespace producer + komponen identitas bisnis.
 */
export function buildNotificationEventKey(
  namespace: string,
  ...parts: Array<string | number | null | undefined>
): string {
  const cleanNamespace = namespace.trim();
  const cleanParts = parts
    .filter((part): part is string | number => part !== null && part !== undefined)
    .map((part) => String(part).trim())
    .filter(Boolean);

  if (!cleanNamespace || cleanParts.length === 0) {
    throw new Error("Notification eventKey membutuhkan namespace dan minimal satu komponen kunci.");
  }

  return `${cleanNamespace}:${cleanParts.join(":")}`;
}

async function emitNotificationWithinTx(
  input: EmitNotificationInput,
  tx: NotificationExecutor,
): Promise<EmitNotificationResult> {
  const occurredAt = input.occurredAt ?? new Date();
  const expiresAt =
    input.expiresAt === undefined
      ? new Date(occurredAt.getTime() + DEFAULT_PUSH_EXPIRY_MS)
      : input.expiresAt;
  const candidateEventId = nanoid();

  const [claimedEvent] = await tx
    .insert(notificationEvents)
    .values({
      id: candidateEventId,
      userId: input.userId,
      eventKey: input.eventKey,
      type: input.type,
      entityType: input.entitasType ?? null,
      entityId: input.entitasId ?? null,
      occurredAt,
      expiresAt,
    })
    .onConflictDoNothing({
      target: [notificationEvents.userId, notificationEvents.eventKey],
    })
    .returning({ id: notificationEvents.id });

  if (!claimedEvent) {
    const [existing] = await tx
      .select({ id: notificationEvents.id })
      .from(notificationEvents)
      .where(
        and(
          eq(notificationEvents.userId, input.userId),
          eq(notificationEvents.eventKey, input.eventKey),
        ),
      )
      .limit(1);

    return {
      eventId: existing?.id ?? candidateEventId,
      inboxId: null,
      accepted: false,
      duplicate: true,
      enqueuedPushCount: 0,
    };
  }

  const eventId = claimedEvent.id;

  const [userRows, pref] = await Promise.all([
    tx
      .select({ isActive: users.isActive })
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1),
    checkNotificationPreference(input.userId, input.type, tx),
  ]);

  const isUserActive = userRows[0]?.isActive !== false;
  const shouldInsertInbox =
    input.legacyAlwaysInApp && !shouldEnforceDirectProducerInAppPreference()
      ? true
      : pref.inApp;

  let inboxId: string | null = null;
  if (shouldInsertInbox) {
    const [insertedInbox] = await tx
      .insert(notifications)
      .values({
        id: nanoid(),
        userId: input.userId,
        type: input.type,
        title: input.title,
        message: input.message,
        entitasType: input.entitasType ?? null,
        entitasId: input.entitasId ?? null,
        eventId,
        isRead: false,
        isEmailSent: false,
      })
      .onConflictDoNothing()
      .returning({ id: notifications.id });

    inboxId = insertedInbox?.id ?? null;
  }

  let enqueuedPushCount = 0;
  if (
    isUserActive &&
    pref.push &&
    (await isFeatureEnabledForUser("notification_push", input.userId, tx))
  ) {
    const now = new Date();
    const activeSubs = await tx
      .select({ id: notificationPushSubscriptions.id })
      .from(notificationPushSubscriptions)
      .innerJoin(
        sessionTable,
        eq(sessionTable.id, notificationPushSubscriptions.sessionId),
      )
      .where(
        and(
          eq(notificationPushSubscriptions.userId, input.userId),
          eq(notificationPushSubscriptions.state, "active"),
          isNotNull(notificationPushSubscriptions.endpoint),
          gt(sessionTable.expiresAt, now),
        ),
      );

    if (activeSubs.length > 0) {
      const insertedDeliveries = await tx
        .insert(notificationPushDeliveries)
        .values(
          activeSubs.map((sub) => ({
            id: nanoid(),
            eventId,
            subscriptionId: sub.id,
            state: "pending",
            attemptCount: 0,
            nextAttemptAt: occurredAt,
          })),
        )
        .onConflictDoNothing({
          target: [
            notificationPushDeliveries.eventId,
            notificationPushDeliveries.subscriptionId,
          ],
        })
        .returning({ id: notificationPushDeliveries.id });

      enqueuedPushCount = insertedDeliveries.length;
    }
  }

  return {
    eventId,
    inboxId,
    accepted: true,
    duplicate: false,
    enqueuedPushCount,
  };
}

/**
 * API internal tunggal Notification Engine untuk satu penerima.
 * Menyimpan event dedup, inbox (jika eligible), dan delivery Web Push (jika eligible)
 * dalam satu transaksi atomik.
 */
export async function emitNotification(
  input: EmitNotificationInput,
  executor?: NotificationExecutor,
): Promise<EmitNotificationResult> {
  if (executor) {
    return emitNotificationWithinTx(input, executor);
  }

  const result = await db.transaction((tx) => emitNotificationWithinTx(input, tx));

  if (result.inboxId) {
    safeRevalidateNotificationPaths();
  }

  return result;
}

async function emitNotificationBulkWithinTx(
  items: readonly EmitNotificationInput[],
  tx: NotificationExecutor,
): Promise<EmitNotificationBulkResult> {
  if (items.length === 0) {
    return {
      acceptedCount: 0,
      duplicateCount: 0,
      inboxInsertedCount: 0,
      enqueuedPushCount: 0,
      events: [],
    };
  }

  // Deduplikasi in-memory berdasarkan (userId, eventKey)
  const dedupedItems: EmitNotificationInput[] = [];
  const seenKeys = new Set<string>();
  let inMemoryDuplicates = 0;

  for (const item of items) {
    const composite = `${item.userId}\0${item.eventKey}`;
    if (seenKeys.has(composite)) {
      inMemoryDuplicates += 1;
      continue;
    }
    seenKeys.add(composite);
    dedupedItems.push(item);
  }

  const defaultNow = new Date();
  const prepared = dedupedItems.map((item) => {
    const occurredAt = item.occurredAt ?? defaultNow;
    const expiresAt =
      item.expiresAt === undefined
        ? new Date(occurredAt.getTime() + DEFAULT_PUSH_EXPIRY_MS)
        : item.expiresAt;
    return {
      item,
      eventId: nanoid(),
      occurredAt,
      expiresAt,
    };
  });

  const insertedEvents = await tx
    .insert(notificationEvents)
    .values(
      prepared.map((entry) => ({
        id: entry.eventId,
        userId: entry.item.userId,
        eventKey: entry.item.eventKey,
        type: entry.item.type,
        entityType: entry.item.entitasType ?? null,
        entityId: entry.item.entitasId ?? null,
        occurredAt: entry.occurredAt,
        expiresAt: entry.expiresAt,
      })),
    )
    .onConflictDoNothing({
      target: [notificationEvents.userId, notificationEvents.eventKey],
    })
    .returning({
      id: notificationEvents.id,
      userId: notificationEvents.userId,
      eventKey: notificationEvents.eventKey,
    });

  const claimedKeySet = new Set(
    insertedEvents.map((row) => `${row.userId}\0${row.eventKey}`),
  );
  const claimedEntries = prepared.filter((entry) =>
    claimedKeySet.has(`${entry.item.userId}\0${entry.item.eventKey}`),
  );

  const duplicateCount =
    inMemoryDuplicates + (prepared.length - claimedEntries.length);

  if (claimedEntries.length === 0) {
    return {
      acceptedCount: 0,
      duplicateCount,
      inboxInsertedCount: 0,
      enqueuedPushCount: 0,
      events: [],
    };
  }

  const uniqueUserIds = Array.from(
    new Set(claimedEntries.map((entry) => entry.item.userId)),
  );

  const [userRows, getPref] = await Promise.all([
    tx
      .select({ id: users.id, isActive: users.isActive })
      .from(users)
      .where(inArray(users.id, uniqueUserIds)),
    getEffectiveNotificationPreferencesBatch(uniqueUserIds, tx),
  ]);

  const activeUserSet = new Set(
    userRows.filter((row) => row.isActive !== false).map((row) => row.id),
  );

  const inboxValues: Array<typeof notifications.$inferInsert> = [];
  const pushCandidateEntries: typeof claimedEntries = [];

  const enforceDirectInApp = shouldEnforceDirectProducerInAppPreference();
  for (const entry of claimedEntries) {
    const pref = getPref(entry.item.userId, entry.item.type);
    const shouldInsertInbox =
      entry.item.legacyAlwaysInApp && !enforceDirectInApp ? true : pref.inApp;
    if (shouldInsertInbox) {
      inboxValues.push({
        id: nanoid(),
        userId: entry.item.userId,
        type: entry.item.type,
        title: entry.item.title,
        message: entry.item.message,
        entitasType: entry.item.entitasType ?? null,
        entitasId: entry.item.entitasId ?? null,
        eventId: entry.eventId,
        isRead: false,
        isEmailSent: false,
      });
    }

    if (activeUserSet.has(entry.item.userId) && pref.push) {
      pushCandidateEntries.push(entry);
    }
  }

  let inboxInsertedCount = 0;
  if (inboxValues.length > 0) {
    const insertedInbox = await tx
      .insert(notifications)
      .values(inboxValues)
      .onConflictDoNothing()
      .returning({ id: notifications.id });
    inboxInsertedCount = insertedInbox.length;
  }

  let enqueuedPushCount = 0;
  if (pushCandidateEntries.length > 0) {
    const pushCandidateUserIds = Array.from(
      new Set(pushCandidateEntries.map((entry) => entry.item.userId)),
    );
    const rolloutEligibleUsers = await filterUsersEnabledForFeature(
      "notification_push",
      pushCandidateUserIds,
      tx,
    );

    const eligibleUserList = Array.from(rolloutEligibleUsers);
    if (eligibleUserList.length > 0) {
      const now = new Date();
      const activeSubs = await tx
        .select({
          id: notificationPushSubscriptions.id,
          userId: notificationPushSubscriptions.userId,
        })
        .from(notificationPushSubscriptions)
        .innerJoin(
          sessionTable,
          eq(sessionTable.id, notificationPushSubscriptions.sessionId),
        )
        .where(
          and(
            inArray(notificationPushSubscriptions.userId, eligibleUserList),
            eq(notificationPushSubscriptions.state, "active"),
            isNotNull(notificationPushSubscriptions.endpoint),
            gt(sessionTable.expiresAt, now),
          ),
        );

      const subsByUser = new Map<string, string[]>();
      for (const sub of activeSubs) {
        const list = subsByUser.get(sub.userId);
        if (list) {
          list.push(sub.id);
        } else {
          subsByUser.set(sub.userId, [sub.id]);
        }
      }

      const deliveryValues: Array<typeof notificationPushDeliveries.$inferInsert> = [];
      for (const entry of pushCandidateEntries) {
        if (!rolloutEligibleUsers.has(entry.item.userId)) continue;
        const userSubIds = subsByUser.get(entry.item.userId);
        if (!userSubIds || userSubIds.length === 0) continue;

        for (const subId of userSubIds) {
          deliveryValues.push({
            id: nanoid(),
            eventId: entry.eventId,
            subscriptionId: subId,
            state: "pending",
            attemptCount: 0,
            nextAttemptAt: entry.occurredAt,
          });
        }
      }

      if (deliveryValues.length > 0) {
        const insertedDeliveries = await tx
          .insert(notificationPushDeliveries)
          .values(deliveryValues)
          .onConflictDoNothing({
            target: [
              notificationPushDeliveries.eventId,
              notificationPushDeliveries.subscriptionId,
            ],
          })
          .returning({ id: notificationPushDeliveries.id });
        enqueuedPushCount = insertedDeliveries.length;
      }
    }
  }

  return {
    acceptedCount: claimedEntries.length,
    duplicateCount,
    inboxInsertedCount,
    enqueuedPushCount,
    events: claimedEntries.map((entry) => ({
      userId: entry.item.userId,
      eventKey: entry.item.eventKey,
      eventId: entry.eventId,
      accepted: true,
    })),
  };
}

/**
 * Varian bulk set-based untuk Notification Engine (mis. pengumuman, honorarium, surat masuk).
 */
export async function emitNotificationBulk(
  items: readonly EmitNotificationInput[],
  executor?: NotificationExecutor,
): Promise<EmitNotificationBulkResult> {
  if (executor) {
    return emitNotificationBulkWithinTx(items, executor);
  }

  const result = await db.transaction((tx) =>
    emitNotificationBulkWithinTx(items, tx),
  );

  if (result.inboxInsertedCount > 0) {
    safeRevalidateNotificationPaths();
  }

  return result;
}

/**
 * Claim atomik email kanal engine untuk sebuah event agar replay tidak mengirim email ganda.
 */
export async function claimNotificationEventEmail(
  eventId: string,
): Promise<boolean> {
  const [claimed] = await db
    .update(notificationEvents)
    .set({
      emailState: "claimed",
      emailClaimedAt: new Date(),
    })
    .where(
      and(
        eq(notificationEvents.id, eventId),
        isNull(notificationEvents.emailState),
      ),
    )
    .returning({ id: notificationEvents.id });

  return Boolean(claimed);
}

export async function finalizeNotificationEventEmail(
  eventId: string,
  state: "accepted" | "failed" | "unknown",
): Promise<void> {
  await db
    .update(notificationEvents)
    .set({ emailState: state })
    .where(eq(notificationEvents.id, eventId));

  if (state === "accepted") {
    await db
      .update(notifications)
      .set({ isEmailSent: true })
      .where(eq(notifications.eventId, eventId));
  }
}

/**
 * Menjalankan transport email setelah commit dengan claim atomik per event.
 * Kegagalan transport dicatat sebagai terminal `unknown` (sesuai D-02) agar tidak mengirim ulang pada hasil ambigu.
 */
export async function dispatchNotificationEventEmail(
  eventId: string,
  sendFn: () => Promise<unknown>,
): Promise<"accepted" | "failed" | "unknown" | "skipped"> {
  const claimed = await claimNotificationEventEmail(eventId);
  if (!claimed) return "skipped";

  try {
    const result = await sendFn();
    if (
      result &&
      typeof result === "object" &&
      (("ok" in result && (result as { ok?: unknown }).ok === false) ||
        ("success" in result &&
          (result as { success?: unknown }).success === false))
    ) {
      await finalizeNotificationEventEmail(eventId, "unknown");
      return "unknown";
    }
    await finalizeNotificationEventEmail(eventId, "accepted");
    return "accepted";
  } catch (err) {
    console.error("[notifications] gagal kirim email kanal engine:", err);
    await finalizeNotificationEventEmail(eventId, "unknown").catch(() => null);
    return "unknown";
  }
}

/**
 * @internal Kompatibilitas legacy — gunakan `emitNotification` dengan `eventKey` deterministik.
 */
export async function createNotification(
  input: NotificationInput & { eventKey?: string },
): Promise<Notification> {
  const eventKey =
    input.eventKey ??
    buildNotificationEventKey(
      "legacy-direct",
      input.type,
      input.entitasType ?? "none",
      input.entitasId ?? nanoid(),
    );
  const result = await emitNotification({
    ...input,
    eventKey,
  });

  if (result.inboxId) {
    const [row] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, result.inboxId))
      .limit(1);
    if (row) return row;
  }

  return {
    id: result.inboxId ?? result.eventId,
    userId: input.userId,
    type: input.type,
    title: input.title,
    message: input.message,
    entitasType: input.entitasType ?? null,
    entitasId: input.entitasId ?? null,
    eventId: result.eventId,
    isRead: false,
    isEmailSent: false,
    createdAt: new Date(),
    readAt: null,
  };
}

export async function pruneOldNotifications(daysOld = 90): Promise<number> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - daysOld);

  // Menghapus baris inbox read lama TANPA menghapus jejak dedup di notification_events.
  const result = await db
    .delete(notifications)
    .where(
      and(eq(notifications.isRead, true), lt(notifications.createdAt, cutoff)),
    )
    .returning({ id: notifications.id });

  return result.length;
}

/** @internal */
export async function notifyDisposisiBaru(
  kepadaUserId: string,
  dariNama: string,
  suratPerihal: string,
  disposisiId: string,
  executor?: NotificationExecutor,
): Promise<EmitNotificationResult> {
  return emitNotification(
    {
      userId: kepadaUserId,
      type: "disposisi_baru",
      title: "Disposisi Baru",
      message: `**${dariNama}** mengirim disposisi untuk surat **${suratPerihal}**`,
      entitasType: "disposisi",
      entitasId: disposisiId,
      eventKey: buildNotificationEventKey("disposisi-baru", disposisiId),
    },
    executor,
  );
}

/** @internal */
export async function notifyDisposisiDeadline(
  userId: string,
  suratPerihal: string,
  batasWaktu: Date,
  disposisiId: string,
  options?: { batasWaktuIso?: string; triggerDateJakarta?: string },
): Promise<EmitNotificationResult> {
  const daysLeft = Math.ceil(
    (batasWaktu.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
  );
  const batasKey =
    options?.batasWaktuIso ?? batasWaktu.toISOString().slice(0, 10);
  const triggerDay = options?.triggerDateJakarta ?? getTodayIsoInJakarta();

  return emitNotification({
    userId,
    type: "disposisi_deadline",
    title: "Deadline Disposisi Mendekati",
    message: `Disposisi **"${suratPerihal}"** akan berakhir dalam **${daysLeft} hari**`,
    entitasType: "disposisi",
    entitasId: disposisiId,
    eventKey: buildNotificationEventKey(
      "disposisi-deadline",
      disposisiId,
      batasKey,
      triggerDay,
    ),
  });
}

/** @internal */
export async function emitSuratKeluarApprovalInTx(
  params: {
    pejabatUserId: string;
    pengirimNama: string;
    perihal: string;
    suratId: string;
    prosesViaSimpeg?: boolean;
    tujuan?: string | null;
    transitionId: string;
  },
  tx: NotificationExecutor,
): Promise<() => Promise<void>> {
  const eventKey = buildNotificationEventKey(
    "surat-keluar-approval",
    params.suratId,
    params.transitionId,
  );

  const emitted = await emitNotification(
    {
      userId: params.pejabatUserId,
      type: "surat_keluar_approval",
      title: "Persetujuan Surat Keluar",
      message: `**${params.pengirimNama}** meminta persetujuan surat **${params.perihal}**`,
      entitasType: "surat_keluar",
      entitasId: params.suratId,
      eventKey,
    },
    tx,
  );

  return async () => {
    if (params.prosesViaSimpeg) return;
    const pref = await checkNotificationPreference(
      params.pejabatUserId,
      "surat_keluar_approval",
    );
    if (!pref.email) return;

    const [pejabat] = await db
      .select({ email: users.email, namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, params.pejabatUserId))
      .limit(1);

    if (pejabat?.email) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
      await dispatchNotificationEventEmail(emitted.eventId, () =>
        sendTemplatedEmail("surat_keluar_review", {
          to: pejabat.email,
          toName: pejabat.namaLengkap,
          variables: {
            "recipient.nama": pejabat.namaLengkap,
            "surat.pengirim": params.pengirimNama,
            "surat.perihal": params.perihal,
            "surat.tujuan": params.tujuan ?? "",
            "surat.review_url": `${appUrl}/surat-keluar/review/${params.suratId}`,
          },
        }),
      );
    }
  };
}

/** @internal */
export async function notifySuratKeluarApproval(
  pejabatUserId: string,
  pengirimNama: string,
  perihal: string,
  suratId: string,
  prosesViaSimpeg = false,
  tujuan?: string | null,
  transitionId?: string,
): Promise<void> {
  const postCommitEmail = await db.transaction((tx) =>
    emitSuratKeluarApprovalInTx(
      {
        pejabatUserId,
        pengirimNama,
        perihal,
        suratId,
        prosesViaSimpeg,
        tujuan,
        transitionId: transitionId ?? new Date().toISOString(),
      },
      tx,
    ),
  );
  safeRevalidateNotificationPaths();
  await postCommitEmail();
}

/** @internal */
export async function emitSuratKeluarRevisiInTx(
  params: {
    creatorUserId: string;
    pejabatNama: string;
    perihal: string;
    catatan: string;
    suratId: string;
    transitionId: string;
  },
  tx: NotificationExecutor,
): Promise<() => Promise<void>> {
  const eventKey = buildNotificationEventKey(
    "surat-keluar-revisi",
    params.suratId,
    params.transitionId,
  );

  const emitted = await emitNotification(
    {
      userId: params.creatorUserId,
      type: "surat_keluar_revisi",
      title: "Revisi Surat Keluar Diperlukan",
      message: `**${params.pejabatNama}** meminta revisi **"${params.perihal}"** — ${params.catatan}`,
      entitasType: "surat_keluar",
      entitasId: params.suratId,
      eventKey,
    },
    tx,
  );

  return async () => {
    const pref = await checkNotificationPreference(
      params.creatorUserId,
      "surat_keluar_revisi",
    );
    if (!pref.email) return;

    const [creator] = await db
      .select({ email: users.email, namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, params.creatorUserId))
      .limit(1);

    if (creator?.email) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
      await dispatchNotificationEventEmail(emitted.eventId, () =>
        sendTemplatedEmail("surat_keluar_revisi", {
          to: creator.email,
          toName: creator.namaLengkap,
          variables: {
            "recipient.nama": creator.namaLengkap,
            "pejabat.nama": params.pejabatNama,
            "surat.perihal": params.perihal,
            "catatan.revisi": params.catatan,
            "surat.url": `${appUrl}/surat-keluar`,
          },
        }),
      );
    }
  };
}

/** @internal */
export async function notifySuratKeluarRevisi(
  creatorUserId: string,
  pejabatNama: string,
  perihal: string,
  catatan: string,
  suratId: string,
  transitionId?: string,
): Promise<void> {
  const postCommitEmail = await db.transaction((tx) =>
    emitSuratKeluarRevisiInTx(
      {
        creatorUserId,
        pejabatNama,
        perihal,
        catatan,
        suratId,
        transitionId: transitionId ?? new Date().toISOString(),
      },
      tx,
    ),
  );
  safeRevalidateNotificationPaths();
  await postCommitEmail();
}

/** @internal */
export async function emitSuratKeluarSelesaiInTx(
  params: {
    creatorUserId: string;
    perihal: string;
    nomorSurat: string | null;
    suratId: string;
    transitionId: string;
  },
  tx: NotificationExecutor,
): Promise<() => Promise<void>> {
  const eventKey = buildNotificationEventKey(
    "surat-keluar-selesai",
    params.suratId,
    params.transitionId,
  );

  const emitted = await emitNotification(
    {
      userId: params.creatorUserId,
      type: "surat_keluar_selesai",
      title: "Surat Keluar Selesai",
      message: `Surat **"${params.perihal}"** telah selesai${params.nomorSurat ? ` dengan nomor **${params.nomorSurat}**` : ""}`,
      entitasType: "surat_keluar",
      entitasId: params.suratId,
      eventKey,
    },
    tx,
  );

  return async () => {
    const pref = await checkNotificationPreference(
      params.creatorUserId,
      "surat_keluar_selesai",
    );
    if (!pref.email) return;

    const [creator] = await db
      .select({ email: users.email, namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, params.creatorUserId))
      .limit(1);

    if (creator?.email) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
      await dispatchNotificationEventEmail(emitted.eventId, () =>
        sendTemplatedEmail("surat_keluar_selesai", {
          to: creator.email,
          toName: creator.namaLengkap,
          variables: {
            "recipient.nama": creator.namaLengkap,
            "surat.perihal": params.perihal,
            "surat.nomor": params.nomorSurat ?? "",
            "surat.url": `${appUrl}/surat-keluar`,
          },
        }),
      );
    }
  };
}

/** @internal */
export async function notifySuratKeluarSelesai(
  creatorUserId: string,
  perihal: string,
  nomorSurat: string | null,
  suratId: string,
  transitionId?: string,
): Promise<void> {
  const postCommitEmail = await db.transaction((tx) =>
    emitSuratKeluarSelesaiInTx(
      {
        creatorUserId,
        perihal,
        nomorSurat,
        suratId,
        transitionId: transitionId ?? "selesai",
      },
      tx,
    ),
  );
  safeRevalidateNotificationPaths();
  await postCommitEmail();
}

/** @internal */
export async function notifySuratMasukBaru(
  suratPerihal: string,
  pengirim: string,
  suratMasukId: string,
  executor?: NotificationExecutor,
): Promise<void> {
  const reader = executor ?? db;
  const recipients = await reader
    .select({ id: users.id })
    .from(users)
    .where(
      and(eq(users.isActive, true), inArray(users.role, ["admin", "pejabat"])),
    );

  if (recipients.length === 0) return;

  const eventKey = buildNotificationEventKey("surat-masuk-baru", suratMasukId);

  await emitNotificationBulk(
    recipients.map((recipient) => ({
      userId: recipient.id,
      type: "surat_masuk_baru" as const,
      title: "Surat Masuk Baru",
      message: `Surat masuk **"${suratPerihal}"** dari **${pengirim}**`,
      entitasType: "surat_masuk",
      entitasId: suratMasukId,
      eventKey,
    })),
    executor,
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatTanggalIndo(isoDate: string): string {
  try {
    return parseIsoDateInJakarta(isoDate).toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: APP_TIME_ZONE,
    });
  } catch {
    return isoDate;
  }
}

/** @internal */
export async function emitPenugasanPengawasInTx(
  params: {
    userId: string;
    action: "assigned" | "unassigned";
    role: "pengawas" | "admin_jaga";
    mataPelajaran: string[];
    namaKelas: string;
    tanggal: string;
    jamMulai?: string | null;
    jamSelesai?: string | null;
    entitasType: "jadwal_ujian" | "jadwal_admin_jaga" | "kalender";
    entitasId: string;
    eventKey?: string;
  },
  tx: NotificationExecutor,
): Promise<() => Promise<void>> {
  const roleLabel =
    params.role === "pengawas" ? "Pengawas Ujian" : "Admin Jaga";
  const materiText = params.mataPelajaran.filter(Boolean).join(", ") || "Ujian";
  const tanggalText = formatTanggalIndo(params.tanggal);
  const waktuText =
    params.jamMulai && params.jamSelesai
      ? `${params.jamMulai}–${params.jamSelesai} WIB`
      : params.jamMulai
        ? `${params.jamMulai} WIB`
        : "";

  const title =
    params.action === "assigned"
      ? `Penugasan ${roleLabel}`
      : `Pembatalan Penugasan ${roleLabel}`;

  const waktuSuffix = waktuText ? ` pukul **${waktuText}**` : "";
  const kelasSuffix = params.namaKelas ? ` (${params.namaKelas})` : "";
  const message =
    params.action === "assigned"
      ? `Anda ditugaskan sebagai **${roleLabel}** untuk **${materiText}**${kelasSuffix} pada **${tanggalText}**${waktuSuffix}.`
      : `Penugasan Anda sebagai **${roleLabel}** untuk **${materiText}**${kelasSuffix} pada **${tanggalText}**${waktuSuffix} telah dibatalkan.`;

  const eventKey =
    params.eventKey ??
    buildNotificationEventKey(
      `jadwal-${params.role}`,
      params.entitasType,
      params.entitasId,
      params.action,
      params.tanggal,
    );

  const emitted = await emitNotification(
    {
      userId: params.userId,
      type: "system",
      title,
      message,
      entitasType: params.entitasType,
      entitasId: params.entitasId,
      eventKey,
    },
    tx,
  );

  return async () => {
    const pref = await checkNotificationPreference(params.userId, "system");
    if (!pref.email) return;

    const [recipient] = await db
      .select({ email: users.email, namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, params.userId))
      .limit(1);

    if (recipient?.email) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
      const targetPath =
        params.entitasType === "jadwal_ujian"
          ? `/jadwal-ujian/${params.entitasId}`
          : params.entitasType === "jadwal_admin_jaga"
            ? "/jadwal-ujian/admin-jaga"
            : "/kalender";
      const targetUrl = `${appUrl}${targetPath}`;
      const plainSummary =
        params.action === "assigned"
          ? `Anda ditugaskan sebagai ${roleLabel} untuk ${materiText}${kelasSuffix} pada ${tanggalText}${waktuText ? ` pukul ${waktuText}` : ""}.`
          : `Penugasan Anda sebagai ${roleLabel} untuk ${materiText}${kelasSuffix} pada ${tanggalText}${waktuText ? ` pukul ${waktuText}` : ""} telah dibatalkan.`;

      const html = `
        <div style="font-family: sans-serif; line-height: 1.6; color: #1f2937; max-width: 560px;">
          <h2 style="margin: 0 0 12px; font-size: 18px;">${escapeHtml(title)}</h2>
          <p>Halo ${escapeHtml(recipient.namaLengkap)},</p>
          <p>${escapeHtml(plainSummary)}</p>
          <table style="border-collapse: collapse; margin: 16px 0; font-size: 14px;">
            <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Peran</td><td><strong>${escapeHtml(roleLabel)}</strong></td></tr>
            <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Materi</td><td>${escapeHtml(materiText)}</td></tr>
            ${params.namaKelas ? `<tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Kelas</td><td>${escapeHtml(params.namaKelas)}</td></tr>` : ""}
            <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Tanggal</td><td>${escapeHtml(tanggalText)}</td></tr>
            ${waktuText ? `<tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Waktu</td><td>${escapeHtml(waktuText)}</td></tr>` : ""}
          </table>
          ${appUrl ? `<p><a href="${escapeHtml(targetUrl)}" style="display: inline-block; padding: 10px 16px; background: #0f172a; color: #ffffff; text-decoration: none; border-radius: 6px;">Lihat Jadwal</a></p>` : ""}
        </div>
      `;

      await dispatchNotificationEventEmail(emitted.eventId, () =>
        sendEmail({
          to: recipient.email,
          toName: recipient.namaLengkap,
          subject: `[ARKA] ${title} — ${materiText}`,
          htmlBody: html,
          textBody: `${plainSummary}${appUrl ? `\n\nLihat jadwal: ${targetUrl}` : ""}`,
        }),
      );
    }
  };
}

/** @internal */
export async function notifyPenugasanPengawas(params: {
  userId: string;
  action: "assigned" | "unassigned";
  role: "pengawas" | "admin_jaga";
  mataPelajaran: string[];
  namaKelas: string;
  tanggal: string;
  jamMulai?: string | null;
  jamSelesai?: string | null;
  entitasType: "jadwal_ujian" | "jadwal_admin_jaga" | "kalender";
  entitasId: string;
  eventKey?: string;
}): Promise<void> {
  const postCommitEmail = await db.transaction((tx) =>
    emitPenugasanPengawasInTx(params, tx),
  );
  safeRevalidateNotificationPaths();
  await postCommitEmail();
}

/** @internal */
export async function emitPengajuanPenugasanInTx(
  params: {
    recipientUserIds: string[];
    title: string;
    message: string;
    penugasanId: string;
    kode: string;
    transitionKey?: string;
  },
  tx: NotificationExecutor,
): Promise<() => Promise<void>> {
  const uniqueIds = [...new Set(params.recipientUserIds.filter(Boolean))];
  if (uniqueIds.length === 0) return async () => {};

  const eventKey = buildNotificationEventKey(
    "pengajuan-penugasan",
    params.penugasanId,
    params.transitionKey ?? params.kode,
  );

  const bulkResult = await emitNotificationBulk(
    uniqueIds.map((userId) => ({
      userId,
      type: "system" as const,
      title: params.title,
      message: params.message,
      entitasType: "pengajuan_penugasan",
      entitasId: params.penugasanId,
      eventKey,
    })),
    tx,
  );

  return async () => {
    if (bulkResult.events.length === 0) return;

    const getPref = await getEffectiveNotificationPreferencesBatch(uniqueIds);
    const emailCandidates = bulkResult.events.filter(
      (entry) => getPref(entry.userId, "system").email,
    );
    if (emailCandidates.length === 0) return;

    const recipientRows = await db
      .select({
        id: users.id,
        email: users.email,
        namaLengkap: users.namaLengkap,
      })
      .from(users)
      .where(
        inArray(
          users.id,
          emailCandidates.map((entry) => entry.userId),
        ),
      );
    const recipientById = new Map(recipientRows.map((row) => [row.id, row]));

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    const targetUrl = `${appUrl}/lembur?highlight=${encodeURIComponent(params.penugasanId)}`;
    const plainMsg = params.message.replace(/\*\*/g, "");

    for (const entry of emailCandidates) {
      const recipient = recipientById.get(entry.userId);
      if (!recipient?.email) continue;

      const html = `
        <div style="font-family: sans-serif; line-height: 1.6; color: #1f2937; max-width: 560px;">
          <h2 style="margin: 0 0 12px; font-size: 18px;">${escapeHtml(params.title)}</h2>
          <p>Halo ${escapeHtml(recipient.namaLengkap)},</p>
          <p>${escapeHtml(plainMsg)}</p>
          <p style="font-size: 13px; color: #6b7280;">Kode Pengajuan: <strong>${escapeHtml(params.kode)}</strong></p>
          ${appUrl ? `<p><a href="${escapeHtml(targetUrl)}" style="display: inline-block; padding: 10px 16px; background: #0f172a; color: #ffffff; text-decoration: none; border-radius: 6px;">Buka Halaman Penugasan</a></p>` : ""}
        </div>
      `;

      await dispatchNotificationEventEmail(entry.eventId, () =>
        sendEmail({
          to: recipient.email,
          toName: recipient.namaLengkap,
          subject: `[ARKA] ${params.title} (${params.kode})`,
          htmlBody: html,
          textBody: `${plainMsg}\nKode: ${params.kode}${appUrl ? `\n\nLihat detail: ${targetUrl}` : ""}`,
        }),
      );
    }
  };
}

/** @internal */
export async function notifyPengajuanPenugasan(params: {
  recipientUserIds: string[];
  title: string;
  message: string;
  penugasanId: string;
  kode: string;
  transitionKey?: string;
}): Promise<void> {
  const postCommitEmail = await db.transaction((tx) =>
    emitPengajuanPenugasanInTx(params, tx),
  );
  safeRevalidateNotificationPaths();
  await postCommitEmail();
}
