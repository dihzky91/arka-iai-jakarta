"use client";

import {
  reconcileMyPushBinding,
  revokeMyPushDevice,
} from "@/server/actions/pushSubscriptions";

const PUSH_DB_NAME = "arka-push-sw-db";
const PUSH_DB_VERSION = 1;
const STORE_BINDING = "binding";
const STORE_SEEN_EVENTS = "seen_events";

export const PUSH_SUBSCRIPTION_CHANGED_EVENT = "arka:push-subscription-changed";

export interface LocalPushBinding {
  bindingId: string;
  userId: string;
  sessionId: string;
  updatedAt: number;
}

export type BrowserPushCapability =
  | {
      supported: true;
      permission: NotificationPermission;
      needsHomeScreenInstall: false;
    }
  | {
      supported: false;
      permission: NotificationPermission | "unsupported";
      needsHomeScreenInstall: boolean;
      reason: "insecure_context" | "ios_home_screen_required" | "unsupported";
    };

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

export function isIosOrIpadOs(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1)
  );
}

export function detectPushBrowserCapability(): BrowserPushCapability {
  if (typeof window === "undefined") {
    return {
      supported: false,
      permission: "unsupported",
      needsHomeScreenInstall: false,
      reason: "unsupported",
    };
  }

  if (!window.isSecureContext) {
    return {
      supported: false,
      permission: "unsupported",
      needsHomeScreenInstall: false,
      reason: "insecure_context",
    };
  }

  if (isIosOrIpadOs() && !isStandaloneDisplayMode()) {
    return {
      supported: false,
      permission: "unsupported",
      needsHomeScreenInstall: true,
      reason: "ios_home_screen_required",
    };
  }

  const hasApis =
    "serviceWorker" in navigator &&
    "Notification" in window &&
    "PushManager" in window;

  if (!hasApis) {
    return {
      supported: false,
      permission: "unsupported",
      needsHomeScreenInstall: false,
      reason: "unsupported",
    };
  }

  return {
    supported: true,
    permission: Notification.permission,
    needsHomeScreenInstall: false,
  };
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string | null {
  if (!buffer) return null;
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function openLocalPushDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(PUSH_DB_NAME, PUSH_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BINDING)) {
        db.createObjectStore(STORE_BINDING);
      }
      if (!db.objectStoreNames.contains(STORE_SEEN_EVENTS)) {
        db.createObjectStore(STORE_SEEN_EVENTS, { keyPath: "eventId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

export async function getLocalPushBinding(): Promise<LocalPushBinding | null> {
  try {
    const db = await openLocalPushDb();
    return await new Promise<LocalPushBinding | null>((resolve, reject) => {
      const tx = db.transaction(STORE_BINDING, "readonly");
      const req = tx.objectStore(STORE_BINDING).get("current");
      req.onsuccess = () => resolve((req.result as LocalPushBinding) ?? null);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

async function postMessageToServiceWorker(message: Record<string, unknown>): Promise<void> {
  try {
    if (!("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration("/");
    const target = reg?.active ?? navigator.serviceWorker.controller;
    target?.postMessage(message);
  } catch {
    // Best-effort
  }
}

export async function syncLocalPushBinding(binding: {
  bindingId: string;
  userId: string;
  sessionId: string;
}): Promise<void> {
  const record: LocalPushBinding = {
    bindingId: binding.bindingId,
    userId: binding.userId,
    sessionId: binding.sessionId,
    updatedAt: Date.now(),
  };

  try {
    const db = await openLocalPushDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BINDING, "readwrite");
      tx.objectStore(STORE_BINDING).put(record, "current");
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Abaikan jika storage private
  }

  await postMessageToServiceWorker({
    type: "ARKA_PUSH_SET_BINDING",
    binding: record,
  });
}

export async function clearLocalPushBindingAndNotifications(
  bindingId?: string,
): Promise<void> {
  try {
    const db = await openLocalPushDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_BINDING, "readwrite");
      tx.objectStore(STORE_BINDING).delete("current");
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Abaikan error storage
  }

  await postMessageToServiceWorker({
    type: "ARKA_PUSH_CLEAR_BINDING",
    bindingId,
  });
}

export async function getActiveBrowserPushSubscription(): Promise<PushSubscription | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const reg =
      (await navigator.serviceWorker.getRegistration("/")) ??
      (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
    const ready = await navigator.serviceWorker.ready;
    return await (ready ?? reg).pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function unsubscribeBrowserPush(): Promise<void> {
  try {
    const existing = await getActiveBrowserPushSubscription();
    if (existing) {
      await existing.unsubscribe();
    }
  } catch {
    // Best-effort
  }
}

export async function subscribeBrowserPush(
  vapidPublicKey: string,
  options?: { forceRenew?: boolean },
): Promise<{
  endpoint: string;
  p256dh: string;
  auth: string;
}> {
  if (!("serviceWorker" in navigator)) {
    throw new Error("Service Worker tidak tersedia di browser ini.");
  }

  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  const registration = await navigator.serviceWorker.ready;

  let subscription = await registration.pushManager.getSubscription();
  if (subscription && options?.forceRenew) {
    await subscription.unsubscribe().catch(() => undefined);
    subscription = null;
  }

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  const p256dh = arrayBufferToBase64Url(subscription.getKey("p256dh"));
  const auth = arrayBufferToBase64Url(subscription.getKey("auth"));

  if (!subscription.endpoint || !p256dh || !auth) {
    throw new Error("Browser gagal menghasilkan kunci langganan Web Push.");
  }

  return {
    endpoint: subscription.endpoint,
    p256dh,
    auth,
  };
}

/**
 * Membersihkan binding Web Push sebelum logout:
 * 1. Hapus binding lokal & tutup notifikasi ARKA di SW
 * 2. Best-effort revoke binding di server (jika gagal jaringan, tetap lanjut logout)
 */
export async function cleanupPushOnLogout(): Promise<void> {
  const local = await getLocalPushBinding();
  await clearLocalPushBindingAndNotifications(local?.bindingId);

  if (local?.bindingId) {
    try {
      await revokeMyPushDevice({
        bindingId: local.bindingId,
        reason: "USER_LOGOUT",
      });
    } catch {
      // Jaringan gagal saat logout: binding lokal sudah dihapus dan server worker
      // tetap mengecek sesi sebelum pengiriman berikutnya.
    }
  }
}

/**
 * Rekonsiliasi binding lokal saat mount/focus:
 * - Jika binding lokal milik akun lain -> bersihkan lokal & tutup notifikasi ARKA
 * - Jika server menyatakan revoked / different_user -> bersihkan lokal
 */
export async function reconcileActiveSessionPushBinding(
  activeUserId?: string,
): Promise<"none" | "active" | "reconnect_required" | "cleared"> {
  if (!activeUserId) return "none";

  const local = await getLocalPushBinding();
  if (!local) return "none";

  if (local.userId && local.userId !== activeUserId) {
    await clearLocalPushBindingAndNotifications(local.bindingId);
    return "cleared";
  }

  try {
    const result = await reconcileMyPushBinding({ bindingId: local.bindingId });
    if (result.status === "different_user" || result.status === "revoked") {
      await clearLocalPushBindingAndNotifications(local.bindingId);
      return "cleared";
    }
    if (result.status === "reconnect_required") {
      return "reconnect_required";
    }

    // Pastikan browser subscription masih ada jika permission masih granted
    const cap = detectPushBrowserCapability();
    if (!cap.supported || cap.permission !== "granted") {
      await clearLocalPushBindingAndNotifications(local.bindingId);
      return "cleared";
    }

    const browserSub = await getActiveBrowserPushSubscription();
    if (!browserSub) {
      await clearLocalPushBindingAndNotifications(local.bindingId);
      return "cleared";
    }

    return "active";
  } catch {
    return "none";
  }
}
