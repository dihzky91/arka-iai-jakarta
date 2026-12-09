"use server";

import { and, desc, eq, gt, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import {
  notificationPushSettings,
  notificationPushSubscriptions,
  notificationPushTypePreferences,
  session as sessionTable,
} from "@/server/db/schema";
import { requireSession } from "@/server/actions/auth";
import { isFeatureEnabledForUser } from "@/server/lib/attendance-notification-rollout";
import {
  getWebPushConfig,
  hashPushEndpoint,
  MAX_PUSH_AUTH_LENGTH,
  MAX_PUSH_ENDPOINT_LENGTH,
  MAX_PUSH_KEY_LENGTH,
  validatePushEndpoint,
  validatePushSubscriptionKeys,
} from "@/server/lib/web-push";
import { NOTIFICATION_TYPES, type NotificationType } from "@/lib/notifications";

// Rate limit sederhana per user untuk registrasi/mutasi device push (maks 20 req / menit).
const DEVICE_ACTION_WINDOW_MS = 60_000;
const DEVICE_ACTION_MAX_PER_WINDOW = 20;
const deviceActionBuckets = new Map<string, { count: number; resetAt: number }>();

function enforcePushActionRateLimit(userId: string): boolean {
  const now = Date.now();
  const bucket = deviceActionBuckets.get(userId);
  if (!bucket || bucket.resetAt <= now) {
    deviceActionBuckets.set(userId, {
      count: 1,
      resetAt: now + DEVICE_ACTION_WINDOW_MS,
    });
    return true;
  }
  if (bucket.count >= DEVICE_ACTION_MAX_PER_WINDOW) {
    return false;
  }
  bucket.count += 1;
  return true;
}

export interface MyPushDeviceItem {
  id: string;
  label: string;
  state: "active" | "revoked" | "invalid";
  stateReason: string | null;
  vapidKeyId: string;
  isCurrentSession: boolean;
  needsReconnect: boolean;
  registeredAt: string;
  lastSeenAt: string;
  revokedAt: string | null;
}

export interface MyPushDevicesOverview {
  featureEnabled: boolean;
  providerReady: boolean;
  vapidPublicKey: string | null;
  vapidKeyId: string | null;
  currentSessionId: string;
  currentUserId: string;
  pushMasterEnabled: boolean;
  pushTypeOverrides: Record<NotificationType, boolean>;
  devices: MyPushDeviceItem[];
}

function buildPushTypeOverridesMap(
  rows: Array<{ type: NotificationType; enabled: boolean }>,
): Record<NotificationType, boolean> {
  const result = {} as Record<NotificationType, boolean>;
  for (const type of NOTIFICATION_TYPES) {
    result[type] = true;
  }
  for (const row of rows) {
    result[row.type] = row.enabled;
  }
  return result;
}

/**
 * Mengambil status layanan Web Push, preferensi push user, dan daftar perangkat milik user aktif.
 * TIDAK PERNAH mengembalikan URL endpoint, p256dh, auth, atau private key VAPID.
 */
export async function listMyPushDevices(): Promise<MyPushDevicesOverview> {
  const authSession = await requireSession();
  const userId = authSession.user.id;
  const currentSessionId = authSession.session.id;

  const [featureEnabled, settingRows, typeRows, deviceRows, activeSessions] =
    await Promise.all([
      isFeatureEnabledForUser("notification_push", userId),
      db
        .select({ enabled: notificationPushSettings.enabled })
        .from(notificationPushSettings)
        .where(eq(notificationPushSettings.userId, userId))
        .limit(1),
      db
        .select({
          type: notificationPushTypePreferences.type,
          enabled: notificationPushTypePreferences.enabled,
        })
        .from(notificationPushTypePreferences)
        .where(eq(notificationPushTypePreferences.userId, userId)),
      db
        .select({
          id: notificationPushSubscriptions.id,
          sessionId: notificationPushSubscriptions.sessionId,
          label: notificationPushSubscriptions.label,
          state: notificationPushSubscriptions.state,
          stateReason: notificationPushSubscriptions.stateReason,
          vapidKeyId: notificationPushSubscriptions.vapidKeyId,
          registeredAt: notificationPushSubscriptions.registeredAt,
          lastSeenAt: notificationPushSubscriptions.lastSeenAt,
          revokedAt: notificationPushSubscriptions.revokedAt,
        })
        .from(notificationPushSubscriptions)
        .where(eq(notificationPushSubscriptions.userId, userId))
        .orderBy(desc(notificationPushSubscriptions.lastSeenAt))
        .limit(25),
      db
        .select({ id: sessionTable.id })
        .from(sessionTable)
        .where(
          and(
            eq(sessionTable.userId, userId),
            gt(sessionTable.expiresAt, new Date()),
          ),
        ),
    ]);

  const config = getWebPushConfig();
  const providerReady = config.current !== null;
  const validSessionIds = new Set(activeSessions.map((s) => s.id));

  const devices: MyPushDeviceItem[] = deviceRows.map((row) => {
    const isCurrentSession = row.sessionId === currentSessionId;
    const sessionStillValid = validSessionIds.has(row.sessionId);
    const state =
      row.state === "active" || row.state === "revoked" || row.state === "invalid"
        ? row.state
        : "revoked";
    const vapidNeedsResubscribe =
      Boolean(config.current) &&
      row.vapidKeyId !== config.current!.keyId &&
      row.vapidKeyId !== config.previous?.keyId;

    return {
      id: row.id,
      label: row.label,
      state,
      stateReason: row.stateReason,
      vapidKeyId: row.vapidKeyId,
      isCurrentSession,
      needsReconnect:
        state === "active" && (!sessionStillValid || vapidNeedsResubscribe),
      registeredAt: row.registeredAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    };
  });

  // Urutkan: perangkat sesi ini dahulu, lalu perangkat aktif terbaru, lalu lainnya
  devices.sort((a, b) => {
    if (a.isCurrentSession !== b.isCurrentSession) {
      return a.isCurrentSession ? -1 : 1;
    }
    if ((a.state === "active") !== (b.state === "active")) {
      return a.state === "active" ? -1 : 1;
    }
    return b.lastSeenAt.localeCompare(a.lastSeenAt);
  });

  return {
    featureEnabled,
    providerReady,
    vapidPublicKey:
      featureEnabled && providerReady ? config.current!.publicKey : null,
    vapidKeyId:
      featureEnabled && providerReady ? config.current!.keyId : null,
    currentSessionId,
    currentUserId: userId,
    pushMasterEnabled: settingRows[0]?.enabled === true,
    pushTypeOverrides: buildPushTypeOverridesMap(typeRows),
    devices,
  };
}

const registerDeviceSchema = z.object({
  endpoint: z.string().trim().min(1).max(MAX_PUSH_ENDPOINT_LENGTH),
  p256dh: z.string().trim().min(1).max(MAX_PUSH_KEY_LENGTH),
  auth: z.string().trim().min(1).max(MAX_PUSH_AUTH_LENGTH),
  label: z.string().trim().min(1).max(80).optional(),
});

export async function registerMyPushDevice(input: unknown) {
  const authSession = await requireSession();
  const userId = authSession.user.id;
  const currentSessionId = authSession.session.id;

  if (!enforcePushActionRateLimit(userId)) {
    return {
      ok: false as const,
      code: "RATE_LIMITED" as const,
      error: "Terlalu banyak permintaan. Coba lagi sebentar lagi.",
    };
  }

  const parsed = registerDeviceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      code: "VALIDATION_ERROR" as const,
      error: parsed.error.issues[0]?.message ?? "Data perangkat push tidak valid.",
    };
  }

  const featureEnabled = await isFeatureEnabledForUser(
    "notification_push",
    userId,
  );
  const config = getWebPushConfig();
  if (!featureEnabled || !config.current) {
    return {
      ok: false as const,
      code: "SERVICE_UNAVAILABLE" as const,
      error: "Layanan Web Push sementara tidak tersedia.",
    };
  }

  const endpointCheck = validatePushEndpoint(
    parsed.data.endpoint,
    config.allowedOrigins,
  );
  if (!endpointCheck.ok) {
    return {
      ok: false as const,
      code: "INVALID_ENDPOINT" as const,
      error: endpointCheck.error,
    };
  }

  const keyCheck = validatePushSubscriptionKeys({
    p256dh: parsed.data.p256dh,
    auth: parsed.data.auth,
  });
  if (!keyCheck.ok) {
    return {
      ok: false as const,
      code: "INVALID_KEYS" as const,
      error: keyCheck.error,
    };
  }

  const endpointHash = hashPushEndpoint(endpointCheck.normalizedEndpoint);
  const label = parsed.data.label || "Perangkat ini";
  const now = new Date();
  const vapidKeyId = config.current.keyId;

  const result = await db.transaction(async (tx) => {
    // Serialisasi registrasi paralel per endpoint_hash agar tab ganda atau reconnect
    // paralel pada akun & sesi yang sama bersifat idempoten tanpa unique violation.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('arka-push-endpoint'), hashtext(${endpointHash}))`,
    );

    const [existingActive] = await tx
      .select({
        id: notificationPushSubscriptions.id,
        userId: notificationPushSubscriptions.userId,
        sessionId: notificationPushSubscriptions.sessionId,
      })
      .from(notificationPushSubscriptions)
      .where(
        and(
          eq(notificationPushSubscriptions.endpointHash, endpointHash),
          eq(notificationPushSubscriptions.state, "active"),
        ),
      )
      .limit(1);

    if (existingActive) {
      // Tolak pengalihan binding diam-diam antar akun berbeda
      if (existingActive.userId !== userId) {
        return {
          ok: false as const,
          code: "ENDPOINT_BOUND_OTHER_USER" as const,
          error:
            "Subscription browser ini masih terikat ke akun lain. Buat ulang langganan push dari tombol aktifkan.",
        };
      }

      // Idempoten untuk user & sesi yang sama
      if (existingActive.sessionId === currentSessionId) {
        await tx
          .update(notificationPushSubscriptions)
          .set({
            p256dh: parsed.data.p256dh,
            auth: parsed.data.auth,
            vapidKeyId,
            label,
            lastSeenAt: now,
            updatedAt: now,
          })
          .where(eq(notificationPushSubscriptions.id, existingActive.id));

        await tx
          .insert(notificationPushSettings)
          .values({ userId, enabled: true, updatedAt: now })
          .onConflictDoUpdate({
            target: notificationPushSettings.userId,
            set: { enabled: true, updatedAt: now },
          });

        return {
          ok: true as const,
          bindingId: existingActive.id,
          sessionId: currentSessionId,
          userId,
        };
      }

      // User sama pada sesi baru -> revoke binding sesi lama dan buat binding baru
      await tx
        .update(notificationPushSubscriptions)
        .set({
          state: "revoked",
          stateReason: "RECONNECTED_NEW_SESSION",
          endpoint: null,
          p256dh: null,
          auth: null,
          revokedAt: now,
          updatedAt: now,
        })
        .where(eq(notificationPushSubscriptions.id, existingActive.id));
    }

    const newBindingId = `push_${nanoid(24)}`;
    const inserted = await tx
      .insert(notificationPushSubscriptions)
      .values({
        id: newBindingId,
        userId,
        sessionId: currentSessionId,
        endpoint: endpointCheck.normalizedEndpoint,
        endpointHash,
        p256dh: parsed.data.p256dh,
        auth: parsed.data.auth,
        vapidKeyId,
        label,
        state: "active",
        registeredAt: now,
        lastSeenAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: notificationPushSubscriptions.id });

    let resolvedBindingId = inserted[0]?.id ?? null;
    if (!resolvedBindingId) {
      const [racedActive] = await tx
        .select({
          id: notificationPushSubscriptions.id,
          userId: notificationPushSubscriptions.userId,
          sessionId: notificationPushSubscriptions.sessionId,
        })
        .from(notificationPushSubscriptions)
        .where(
          and(
            eq(notificationPushSubscriptions.endpointHash, endpointHash),
            eq(notificationPushSubscriptions.state, "active"),
          ),
        )
        .limit(1);

      if (!racedActive) {
        return {
          ok: false as const,
          code: "CONFLICT_RETRY" as const,
          error: "Registrasi perangkat push sedang diproses. Silakan coba lagi.",
        };
      }
      if (racedActive.userId !== userId) {
        return {
          ok: false as const,
          code: "ENDPOINT_BOUND_OTHER_USER" as const,
          error:
            "Subscription browser ini masih terikat ke akun lain. Buat ulang langganan push dari tombol aktifkan.",
        };
      }

      await tx
        .update(notificationPushSubscriptions)
        .set({
          sessionId: currentSessionId,
          p256dh: parsed.data.p256dh,
          auth: parsed.data.auth,
          vapidKeyId,
          label,
          lastSeenAt: now,
          updatedAt: now,
        })
        .where(eq(notificationPushSubscriptions.id, racedActive.id));
      resolvedBindingId = racedActive.id;
    }

    // Pendaftaran eksplisit dari klik pengguna juga mengaktifkan opt-in master push user
    await tx
      .insert(notificationPushSettings)
      .values({ userId, enabled: true, updatedAt: now })
      .onConflictDoUpdate({
        target: notificationPushSettings.userId,
        set: { enabled: true, updatedAt: now },
      });

    return {
      ok: true as const,
      bindingId: resolvedBindingId,
      sessionId: currentSessionId,
      userId,
    };
  });

  if (result.ok) {
    revalidatePath("/pengaturan");
    revalidatePath("/profil");
  }

  return result;
}

const revokeDeviceSchema = z.object({
  bindingId: z.string().trim().min(1).max(120),
  reason: z.string().trim().min(1).max(80).optional(),
});

export async function revokeMyPushDevice(input: unknown) {
  const authSession = await requireSession();
  const userId = authSession.user.id;

  const parsed = revokeDeviceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: "Identitas perangkat tidak valid.",
    };
  }

  const now = new Date();
  const [revoked] = await db
    .update(notificationPushSubscriptions)
    .set({
      state: "revoked",
      stateReason: parsed.data.reason ?? "USER_REVOKED",
      endpoint: null,
      p256dh: null,
      auth: null,
      revokedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(notificationPushSubscriptions.id, parsed.data.bindingId),
        eq(notificationPushSubscriptions.userId, userId),
      ),
    )
    .returning({ id: notificationPushSubscriptions.id });

  if (!revoked) {
    return {
      ok: false as const,
      error: "Perangkat tidak ditemukan atau bukan milik akun Anda.",
    };
  }

  revalidatePath("/pengaturan");
  revalidatePath("/profil");
  return { ok: true as const };
}

const updateDeviceLabelSchema = z.object({
  bindingId: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1, "Label perangkat wajib diisi.").max(80),
});

export async function updateMyPushDeviceLabel(input: unknown) {
  const authSession = await requireSession();
  const userId = authSession.user.id;

  const parsed = updateDeviceLabelSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Label perangkat tidak valid.",
    };
  }

  const [updated] = await db
    .update(notificationPushSubscriptions)
    .set({
      label: parsed.data.label,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(notificationPushSubscriptions.id, parsed.data.bindingId),
        eq(notificationPushSubscriptions.userId, userId),
      ),
    )
    .returning({ id: notificationPushSubscriptions.id });

  if (!updated) {
    return {
      ok: false as const,
      error: "Perangkat tidak ditemukan.",
    };
  }

  revalidatePath("/pengaturan");
  revalidatePath("/profil");
  return { ok: true as const };
}

const pushTypeKeySchema = z.enum(NOTIFICATION_TYPES);

const setPushPreferencesSchema = z.object({
  enabled: z.boolean().optional(),
  typeOverrides: z.record(pushTypeKeySchema, z.boolean()).optional(),
});

export async function setMyPushPreferences(input: unknown) {
  const authSession = await requireSession();
  const userId = authSession.user.id;

  const parsed = setPushPreferencesSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error:
        parsed.error.issues[0]?.message ?? "Data preferensi Web Push tidak valid.",
    };
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    if (typeof parsed.data.enabled === "boolean") {
      await tx
        .insert(notificationPushSettings)
        .values({
          userId,
          enabled: parsed.data.enabled,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: notificationPushSettings.userId,
          set: {
            enabled: parsed.data.enabled,
            updatedAt: now,
          },
        });
    }

    if (parsed.data.typeOverrides) {
      const entries = Object.entries(parsed.data.typeOverrides) as Array<
        [NotificationType, boolean]
      >;
      for (const [type, enabled] of entries) {
        await tx
          .insert(notificationPushTypePreferences)
          .values({
            userId,
            type,
            enabled,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [
              notificationPushTypePreferences.userId,
              notificationPushTypePreferences.type,
            ],
            set: {
              enabled,
              updatedAt: now,
            },
          });
      }
    }
  });

  revalidatePath("/pengaturan");
  revalidatePath("/profil");
  return { ok: true as const };
}

const reconcileSchema = z.object({
  bindingId: z.string().trim().min(1).max(120),
});

export async function reconcileMyPushBinding(input: unknown): Promise<{
  status: "active" | "reconnect_required" | "different_user" | "revoked";
  currentUserId: string;
  currentSessionId: string;
}> {
  const authSession = await requireSession();
  const userId = authSession.user.id;
  const currentSessionId = authSession.session.id;

  const parsed = reconcileSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "revoked", currentUserId: userId, currentSessionId };
  }

  const [row] = await db
    .select({
      userId: notificationPushSubscriptions.userId,
      sessionId: notificationPushSubscriptions.sessionId,
      state: notificationPushSubscriptions.state,
    })
    .from(notificationPushSubscriptions)
    .where(eq(notificationPushSubscriptions.id, parsed.data.bindingId))
    .limit(1);

  if (!row) {
    return { status: "revoked", currentUserId: userId, currentSessionId };
  }
  if (row.userId !== userId) {
    return { status: "different_user", currentUserId: userId, currentSessionId };
  }
  if (row.state !== "active") {
    return { status: "revoked", currentUserId: userId, currentSessionId };
  }
  if (row.sessionId !== currentSessionId) {
    return {
      status: "reconnect_required",
      currentUserId: userId,
      currentSessionId,
    };
  }

  return { status: "active", currentUserId: userId, currentSessionId };
}
