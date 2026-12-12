import "server-only";

import { and, count, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/server/db";
import {
  notificationEvents,
  notificationPushDeliveries,
  notificationPushSubscriptions,
  session as sessionTable,
  users,
} from "@/server/db/schema";
import { isFeatureEnabledForUser } from "@/server/lib/attendance-notification-rollout";
import { checkNotificationPreference } from "@/server/lib/notification-preferences";
import {
  buildGenericPushPayload,
  sendWebPushNotification,
  type PushTransportSender,
} from "@/server/lib/web-push";

export const PUSH_DELIVERY_MAX_BATCH = 100;
export const PUSH_DELIVERY_MAX_CONCURRENCY = 5;
export const PUSH_DELIVERY_MAX_ATTEMPTS = 3;
export const PUSH_LEASE_SECONDS = 60;
export const PUSH_SENDING_LEASE_SECONDS = 45;

const RETRY_BACKOFF_MINUTES = [1, 2, 4] as const;

export interface PushDeliveryRunMetrics {
  claimed: number;
  accepted: number;
  retry: number;
  expired: number;
  suppressed: number;
  invalidDevice: number;
  failed: number;
  unknown: number;
  reclaimedLeased: number;
  reclaimedSending: number;
  maxDueLagMs: number;
  activeSubscriptionCount: number;
}

export type PreSendGuardFn = (context: {
  eventId: string;
  userId: string;
  type: string;
  entityType: string | null;
  entityId: string | null;
}) => Promise<{ allow: boolean; reason?: string; dueAt?: Date; expiresAt?: Date }>;

export interface ProcessPushDeliveriesOptions {
  batchSize?: number;
  concurrency?: number;
  sender?: PushTransportSender;
  preSendGuard?: PreSendGuardFn;
  random?: () => number;
}

/**
 * Menghitung waktu retry berikutnya dengan `Retry-After` atau backoff 1, 2, 4 menit + jitter (0-20%).
 */
export function computeNextRetryAt(params: {
  attemptCount: number;
  now: Date;
  retryAfterSeconds?: number;
  random?: () => number;
}): Date {
  const rand = params.random ?? Math.random;
  if (
    typeof params.retryAfterSeconds === "number" &&
    Number.isFinite(params.retryAfterSeconds) &&
    params.retryAfterSeconds > 0
  ) {
    const jitterMs = Math.floor(rand() * 5_000);
    return new Date(params.now.getTime() + params.retryAfterSeconds * 1000 + jitterMs);
  }

  const idx = Math.max(
    0,
    Math.min(RETRY_BACKOFF_MINUTES.length - 1, params.attemptCount - 1),
  );
  const baseMs = RETRY_BACKOFF_MINUTES[idx]! * 60 * 1000;
  const jitterMs = Math.floor(baseMs * 0.2 * rand());
  return new Date(params.now.getTime() + baseMs + jitterMs);
}

interface ClaimedDeliveryRow {
  id: string;
  eventId: string;
  subscriptionId: string;
  attemptCount: number;
  nextAttemptAt: Date;
  claimToken: string;
}

async function reclaimExpiredLeases(): Promise<{
  reclaimedLeased: number;
  reclaimedSending: number;
}> {
  // 1. Lease `sending` yang habis = hasil ambigu pasca-kirim -> terminal `unknown` (D-02, tanpa retry).
  const expiredSending = await db
    .update(notificationPushDeliveries)
    .set({
      state: "unknown",
      lastErrorCode: "SENDING_LEASE_EXPIRED",
      leaseUntil: null,
      claimToken: null,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(notificationPushDeliveries.state, "sending"),
        lt(notificationPushDeliveries.leaseUntil, sql`now()`),
      ),
    )
    .returning({ id: notificationPushDeliveries.id });

  // 2. Lease `leased` yang habis (belum sempat kirim HTTP) -> kembalikan ke `retry` untuk diambil ulang.
  const expiredLeased = await db
    .update(notificationPushDeliveries)
    .set({
      state: "retry",
      leaseUntil: null,
      claimToken: null,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(notificationPushDeliveries.state, "leased"),
        lt(notificationPushDeliveries.leaseUntil, sql`now()`),
      ),
    )
    .returning({ id: notificationPushDeliveries.id });

  return {
    reclaimedLeased: expiredLeased.length,
    reclaimedSending: expiredSending.length,
  };
}

async function claimDueDeliveries(
  batchSize: number,
): Promise<ClaimedDeliveryRow[]> {
  const claimToken = `claim_${nanoid(18)}`;

  return db.transaction(async (tx) => {
    const dueRows = await tx
      .select({
        id: notificationPushDeliveries.id,
        eventId: notificationPushDeliveries.eventId,
        subscriptionId: notificationPushDeliveries.subscriptionId,
        attemptCount: notificationPushDeliveries.attemptCount,
        nextAttemptAt: notificationPushDeliveries.nextAttemptAt,
      })
      .from(notificationPushDeliveries)
      .where(
        and(
          inArray(notificationPushDeliveries.state, ["pending", "retry"]),
          sql`${notificationPushDeliveries.nextAttemptAt} <= now()`,
        ),
      )
      .orderBy(
        notificationPushDeliveries.nextAttemptAt,
        notificationPushDeliveries.id,
      )
      .limit(batchSize)
      .for("update", { skipLocked: true });

    if (dueRows.length === 0) return [];

    const dueIds = dueRows.map((row) => row.id);
    await tx
      .update(notificationPushDeliveries)
      .set({
        state: "leased",
        claimToken,
        leaseUntil: sql`now() + (${PUSH_LEASE_SECONDS} || ' seconds')::interval`,
        updatedAt: sql`now()`,
      })
      .where(inArray(notificationPushDeliveries.id, dueIds));

    return dueRows.map((row) => ({
      ...row,
      claimToken,
    }));
  });
}

async function finalizeLeasedDelivery(params: {
  deliveryId: string;
  claimToken: string;
  state: "suppressed" | "expired" | "invalid_device" | "failed";
  errorCode: string;
}): Promise<boolean> {
  const [updated] = await db
    .update(notificationPushDeliveries)
    .set({
      state: params.state,
      lastErrorCode: params.errorCode,
      leaseUntil: null,
      claimToken: null,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(notificationPushDeliveries.id, params.deliveryId),
        eq(notificationPushDeliveries.claimToken, params.claimToken),
        eq(notificationPushDeliveries.state, "leased"),
      ),
    )
    .returning({ id: notificationPushDeliveries.id });

  return Boolean(updated);
}

async function invalidateSubscriptionOnly(
  subscriptionId: string,
  reason: string,
): Promise<void> {
  // Bersihkan material endpoint/key mentah saat perangkat menjadi terminal invalid,
  // pertahankan endpoint_hash dan metadata audit.
  await db
    .update(notificationPushSubscriptions)
    .set({
      state: "invalid",
      stateReason: reason,
      endpoint: null,
      p256dh: null,
      auth: null,
      revokedAt: sql`coalesce(${notificationPushSubscriptions.revokedAt}, now())`,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(notificationPushSubscriptions.id, subscriptionId),
        eq(notificationPushSubscriptions.state, "active"),
      ),
    );
}

async function processSingleClaimedDelivery(
  claimed: ClaimedDeliveryRow,
  metrics: PushDeliveryRunMetrics,
  options: ProcessPushDeliveriesOptions,
): Promise<void> {
  const now = new Date();

  const [eventRow] = await db
    .select({
      id: notificationEvents.id,
      userId: notificationEvents.userId,
      type: notificationEvents.type,
      entityType: notificationEvents.entityType,
      entityId: notificationEvents.entityId,
      occurredAt: notificationEvents.occurredAt,
      expiresAt: notificationEvents.expiresAt,
    })
    .from(notificationEvents)
    .where(eq(notificationEvents.id, claimed.eventId))
    .limit(1);

  if (!eventRow) {
    await finalizeLeasedDelivery({
      deliveryId: claimed.id,
      claimToken: claimed.claimToken,
      state: "suppressed",
      errorCode: "EVENT_MISSING",
    });
    metrics.suppressed += 1;
    return;
  }

  // Cek expiry sebelum mengirim
  const recheckReminderWindow = eventRow.type === "absensi_reminder" && options.preSendGuard;
  if (!recheckReminderWindow && eventRow.expiresAt && eventRow.expiresAt <= now) {
    await finalizeLeasedDelivery({
      deliveryId: claimed.id,
      claimToken: claimed.claimToken,
      state: "expired",
      errorCode: "EVENT_EXPIRED",
    });
    metrics.expired += 1;
    return;
  }

  // Cek flag rilis, status user aktif, preferensi, dan binding + sesi aktif
  const [rolloutEnabled, userRows, pref, subRows] = await Promise.all([
    isFeatureEnabledForUser("notification_push", eventRow.userId),
    db
      .select({ isActive: users.isActive })
      .from(users)
      .where(eq(users.id, eventRow.userId))
      .limit(1),
    checkNotificationPreference(eventRow.userId, eventRow.type),
    db
      .select({
        id: notificationPushSubscriptions.id,
        userId: notificationPushSubscriptions.userId,
        sessionId: notificationPushSubscriptions.sessionId,
        endpoint: notificationPushSubscriptions.endpoint,
        p256dh: notificationPushSubscriptions.p256dh,
        auth: notificationPushSubscriptions.auth,
        vapidKeyId: notificationPushSubscriptions.vapidKeyId,
        state: notificationPushSubscriptions.state,
      })
      .from(notificationPushSubscriptions)
      .where(eq(notificationPushSubscriptions.id, claimed.subscriptionId))
      .limit(1),
  ]);

  if (!rolloutEnabled) {
    await finalizeLeasedDelivery({
      deliveryId: claimed.id,
      claimToken: claimed.claimToken,
      state: "suppressed",
      errorCode: "ROLLOUT_DISABLED",
    });
    metrics.suppressed += 1;
    return;
  }

  if (userRows[0]?.isActive === false) {
    await finalizeLeasedDelivery({
      deliveryId: claimed.id,
      claimToken: claimed.claimToken,
      state: "suppressed",
      errorCode: "USER_INACTIVE",
    });
    metrics.suppressed += 1;
    return;
  }

  if (!pref.push) {
    await finalizeLeasedDelivery({
      deliveryId: claimed.id,
      claimToken: claimed.claimToken,
      state: "suppressed",
      errorCode: "PREFERENCE_DISABLED",
    });
    metrics.suppressed += 1;
    return;
  }

  const sub = subRows[0];
  if (
    !sub ||
    sub.state !== "active" ||
    sub.userId !== eventRow.userId ||
    !sub.endpoint ||
    !sub.p256dh ||
    !sub.auth
  ) {
    await finalizeLeasedDelivery({
      deliveryId: claimed.id,
      claimToken: claimed.claimToken,
      state: "invalid_device",
      errorCode: "SUBSCRIPTION_INACTIVE",
    });
    metrics.invalidDevice += 1;
    return;
  }

  // Verifikasi sesi Better Auth masih ada dan belum kadaluarsa
  const [validSession] = await db
    .select({ id: sessionTable.id })
    .from(sessionTable)
    .where(
      and(
        eq(sessionTable.id, sub.sessionId),
        eq(sessionTable.userId, eventRow.userId),
        gt(sessionTable.expiresAt, now),
      ),
    )
    .limit(1);

  if (!validSession) {
    await finalizeLeasedDelivery({
      deliveryId: claimed.id,
      claimToken: claimed.claimToken,
      state: "suppressed",
      errorCode: "SESSION_EXPIRED_OR_REVOKED",
    });
    metrics.suppressed += 1;
    return;
  }

  // Guard tambahan (ekstensibel untuk F4 attendance reminder recheck sebelum kirim)
  if (options.preSendGuard) {
    const guardResult = await options.preSendGuard({
      eventId: eventRow.id,
      userId: eventRow.userId,
      type: eventRow.type,
      entityType: eventRow.entityType,
      entityId: eventRow.entityId,
    });
    const revisedExpiry = recheckReminderWindow ? guardResult.expiresAt : undefined;
    if (!guardResult.allow) {
      const dueAt = guardResult.dueAt;
      if (claimed.attemptCount === 0 && dueAt && revisedExpiry && dueAt < revisedExpiry) {
        const deferred = await db.transaction(async (tx) => {
          const [updated] = await tx.update(notificationPushDeliveries).set({
            state: "pending",
            nextAttemptAt: dueAt,
            lastErrorCode: guardResult.reason ?? "PRE_SEND_GUARD_DEFERRED",
            leaseUntil: null,
            claimToken: null,
            updatedAt: sql`now()`,
          }).where(and(
            eq(notificationPushDeliveries.id, claimed.id),
            eq(notificationPushDeliveries.claimToken, claimed.claimToken),
            eq(notificationPushDeliveries.state, "leased"),
          )).returning({ id: notificationPushDeliveries.id });
          if (!updated) return false;
          await tx.update(notificationEvents).set({ expiresAt: revisedExpiry })
            .where(eq(notificationEvents.id, eventRow.id));
          return true;
        });
        if (deferred) metrics.retry += 1;
        return;
      }
      const expiresAt = revisedExpiry ?? eventRow.expiresAt;
      const expired = expiresAt !== null && expiresAt <= new Date();
      if (revisedExpiry && revisedExpiry.getTime() !== eventRow.expiresAt?.getTime()) {
        await db.update(notificationEvents).set({ expiresAt: revisedExpiry })
          .where(eq(notificationEvents.id, eventRow.id));
      }
      await finalizeLeasedDelivery({
        deliveryId: claimed.id,
        claimToken: claimed.claimToken,
        state: expired ? "expired" : "suppressed",
        errorCode: guardResult.reason ?? "PRE_SEND_GUARD_SUPPRESSED",
      });
      if (expired) metrics.expired += 1;
      else metrics.suppressed += 1;
      return;
    }
    if (revisedExpiry && revisedExpiry.getTime() !== eventRow.expiresAt?.getTime()) {
      await db.update(notificationEvents).set({ expiresAt: revisedExpiry })
        .where(eq(notificationEvents.id, eventRow.id));
      eventRow.expiresAt = revisedExpiry;
    }
  }

  if (recheckReminderWindow && eventRow.expiresAt && eventRow.expiresAt <= new Date()) {
    await finalizeLeasedDelivery({
      deliveryId: claimed.id,
      claimToken: claimed.claimToken,
      state: "expired",
      errorCode: "EVENT_EXPIRED",
    });
    metrics.expired += 1;
    return;
  }

  // Catat `sending` secara durable + fence token claim SEBELUM HTTP request
  const nextAttemptNumber = claimed.attemptCount + 1;
  const [fencedSending] = await db
    .update(notificationPushDeliveries)
    .set({
      state: "sending",
      attemptCount: nextAttemptNumber,
      leaseUntil: sql`now() + (${PUSH_SENDING_LEASE_SECONDS} || ' seconds')::interval`,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(notificationPushDeliveries.id, claimed.id),
        eq(notificationPushDeliveries.claimToken, claimed.claimToken),
        eq(notificationPushDeliveries.state, "leased"),
      ),
    )
    .returning({ id: notificationPushDeliveries.id });

  if (!fencedSending) {
    // Lease sudah diambil/expired oleh worker lain — batalkan sebelum kirim HTTP!
    return;
  }

  const payload = buildGenericPushPayload({
    eventId: eventRow.id,
    bindingId: sub.id,
    occurredAt: eventRow.occurredAt,
    expiresAt: eventRow.expiresAt,
  });

  // Operasi jaringan dilakukan DI LUAR transaksi DB
  const outcome = await sendWebPushNotification({
    endpoint: sub.endpoint,
    p256dh: sub.p256dh,
    auth: sub.auth,
    vapidKeyId: sub.vapidKeyId,
    payload,
    expiresAt: eventRow.expiresAt,
    now: recheckReminderWindow ? new Date() : now,
    sender: options.sender,
  });

  if (outcome.outcome === "accepted") {
    const [updated] = await db
      .update(notificationPushDeliveries)
      .set({
        state: "accepted",
        acceptedAt: sql`now()`,
        leaseUntil: null,
        claimToken: null,
        lastErrorCode: null,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(notificationPushDeliveries.id, claimed.id),
          eq(notificationPushDeliveries.claimToken, claimed.claimToken),
          eq(notificationPushDeliveries.state, "sending"),
        ),
      )
      .returning({ id: notificationPushDeliveries.id });

    if (updated) {
      metrics.accepted += 1;
      await db
        .update(notificationPushSubscriptions)
        .set({ lastSeenAt: sql`now()`, updatedAt: sql`now()` })
        .where(eq(notificationPushSubscriptions.id, sub.id));
    }
    return;
  }

  if (outcome.outcome === "invalid_device") {
    const [updated] = await db
      .update(notificationPushDeliveries)
      .set({
        state: "invalid_device",
        lastErrorCode: outcome.errorCode,
        leaseUntil: null,
        claimToken: null,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(notificationPushDeliveries.id, claimed.id),
          eq(notificationPushDeliveries.claimToken, claimed.claimToken),
          eq(notificationPushDeliveries.state, "sending"),
        ),
      )
      .returning({ id: notificationPushDeliveries.id });

    if (updated) {
      metrics.invalidDevice += 1;
      await invalidateSubscriptionOnly(sub.id, outcome.errorCode);
    }
    return;
  }

  if (outcome.outcome === "provider_config_error") {
    // 401/403 -> alarm konfigurasi provider tanpa membocorkan secret/PII
    console.error("[push-delivery] ALARM_PROVIDER_CONFIG_ERROR", {
      errorCode: outcome.errorCode,
      vapidKeyId: sub.vapidKeyId,
    });
    const [updated] = await db
      .update(notificationPushDeliveries)
      .set({
        state: "failed",
        lastErrorCode: outcome.errorCode,
        leaseUntil: null,
        claimToken: null,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(notificationPushDeliveries.id, claimed.id),
          eq(notificationPushDeliveries.claimToken, claimed.claimToken),
          eq(notificationPushDeliveries.state, "sending"),
        ),
      )
      .returning({ id: notificationPushDeliveries.id });

    if (updated) {
      metrics.failed += 1;
    }
    return;
  }

  if (outcome.outcome === "retry" || outcome.outcome === "retry_pre_send") {
    const retryNow = new Date();
    const nextAttemptAt = computeNextRetryAt({
      attemptCount: nextAttemptNumber,
      now: retryNow,
      retryAfterSeconds:
        outcome.outcome === "retry" ? outcome.retryAfterSeconds : undefined,
      random: options.random,
    });

    const canRetry =
      nextAttemptNumber < PUSH_DELIVERY_MAX_ATTEMPTS &&
      (!eventRow.expiresAt ||
        nextAttemptAt.getTime() < eventRow.expiresAt.getTime());

    const nextState = canRetry
      ? "retry"
      : eventRow.expiresAt &&
          nextAttemptAt.getTime() >= eventRow.expiresAt.getTime()
        ? "expired"
        : "failed";

    const [updated] = await db
      .update(notificationPushDeliveries)
      .set({
        state: nextState,
        nextAttemptAt: canRetry ? nextAttemptAt : claimed.nextAttemptAt,
        lastErrorCode: outcome.errorCode,
        leaseUntil: null,
        claimToken: null,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(notificationPushDeliveries.id, claimed.id),
          eq(notificationPushDeliveries.claimToken, claimed.claimToken),
          eq(notificationPushDeliveries.state, "sending"),
        ),
      )
      .returning({ id: notificationPushDeliveries.id });

    if (updated) {
      if (nextState === "retry") metrics.retry += 1;
      else if (nextState === "expired") metrics.expired += 1;
      else metrics.failed += 1;
    }
    return;
  }

  // Outcome ambigu / timeout -> terminal `unknown`, tanpa retry (sesuai D-02)
  const [updated] = await db
    .update(notificationPushDeliveries)
    .set({
      state: "unknown",
      lastErrorCode: outcome.errorCode,
      leaseUntil: null,
      claimToken: null,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(notificationPushDeliveries.id, claimed.id),
        eq(notificationPushDeliveries.claimToken, claimed.claimToken),
        eq(notificationPushDeliveries.state, "sending"),
      ),
    )
    .returning({ id: notificationPushDeliveries.id });

  if (updated) {
    metrics.unknown += 1;
  }
}

async function runWithBoundedConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  const maxWorkers = Math.max(1, Math.min(limit, items.length));
  let index = 0;

  async function next(): Promise<void> {
    while (index < items.length) {
      const currentIndex = index;
      index += 1;
      await worker(items[currentIndex]!);
    }
  }

  await Promise.all(Array.from({ length: maxWorkers }, () => next()));
}

/**
 * Worker batch Web Push:
 * 1) Reclaim expired leases (`sending` -> `unknown`, `leased` -> `retry`)
 * 2) Claim due batch dengan `FOR UPDATE SKIP LOCKED` dan commit sebelum I/O jaringan
 * 3) Proses dengan concurrency terbatas (maks 5)
 * 4) Kembalikan metrik aman tanpa PII
 */
export async function processPushDeliveries(
  options: ProcessPushDeliveriesOptions = {},
): Promise<PushDeliveryRunMetrics> {
  const batchSize = Math.max(
    1,
    Math.min(PUSH_DELIVERY_MAX_BATCH, options.batchSize ?? PUSH_DELIVERY_MAX_BATCH),
  );
  const concurrency = Math.max(
    1,
    Math.min(
      PUSH_DELIVERY_MAX_CONCURRENCY,
      options.concurrency ?? PUSH_DELIVERY_MAX_CONCURRENCY,
    ),
  );

  const { reclaimedLeased, reclaimedSending } = await reclaimExpiredLeases();
  const claimed = await claimDueDeliveries(batchSize);

  const claimNow = Date.now();
  let maxDueLagMs = 0;
  for (const row of claimed) {
    const lag = Math.max(0, claimNow - row.nextAttemptAt.getTime());
    if (lag > maxDueLagMs) maxDueLagMs = lag;
  }

  const metrics: PushDeliveryRunMetrics = {
    claimed: claimed.length,
    accepted: 0,
    retry: 0,
    expired: 0,
    suppressed: 0,
    invalidDevice: 0,
    failed: 0,
    unknown: 0,
    reclaimedLeased,
    reclaimedSending,
    maxDueLagMs,
    activeSubscriptionCount: 0,
  };

  await runWithBoundedConcurrency(claimed, concurrency, async (item) => {
    try {
      await processSingleClaimedDelivery(item, metrics, options);
    } catch (err) {
      console.error("[push-delivery] unhandled item error:", {
        deliveryId: item.id,
        error: err instanceof Error ? err.message : "unknown_error",
      });
    }
  });

  const [activeSubCount] = await db
    .select({ total: count() })
    .from(notificationPushSubscriptions)
    .where(eq(notificationPushSubscriptions.state, "active"));
  metrics.activeSubscriptionCount = Number(activeSubCount?.total ?? 0);

  return metrics;
}
