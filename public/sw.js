const CACHE_PREFIX = "arka-pwa-";
const CACHE_NAME = "arka-pwa-v3";
const STATIC_ASSETS = [
  "/favicon.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/apple-touch-icon.png",
];

const PUSH_DB_NAME = "arka-push-sw-db";
const PUSH_DB_VERSION = 1;
const STORE_BINDING = "binding";
const STORE_SEEN_EVENTS = "seen_events";
const SEEN_EVENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigation remains network-only. On network failure return a generic document,
  // never a cached authenticated response. API, RSC and mutations are untouched.
  if (request.mode === "navigate" && url.pathname !== "/api" && !url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(request, { cache: "no-store" }).catch(() => new Response(
      '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ARKA — Offline</title><style>body{font:1rem system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f6fa;color:#182331}main{max-width:28rem;padding:2rem}a{display:inline-block;padding:.8rem 1.2rem;background:#1456a0;color:#fff;border-radius:.5rem;text-decoration:none}@media(prefers-color-scheme:dark){body{background:#182331;color:#fff}}</style></head><body><main><h1>Anda sedang offline</h1><p>Sambungkan kembali ke internet untuk membuka ARKA. Absensi dan perubahan data memerlukan koneksi.</p><a href="">Coba lagi</a></main></body></html>',
      { status: 503, headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
        "X-Content-Type-Options": "nosniff",
      } },
    )));
    return;
  }

  // Cache-first only for static PWA icon assets; all other requests stay network-only.
  if (
    url.pathname === "/favicon.png" ||
    url.pathname.startsWith("/icons/")
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});

// ─── IndexedDB helpers untuk audience binding & event deduplikasi ────────────

function openPushDb() {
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
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

async function readLocalBinding() {
  const db = await openPushDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BINDING, "readonly");
    const store = tx.objectStore(STORE_BINDING);
    const req = store.get("current");
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error || new Error("Binding read failed"));
    tx.oncomplete = () => db.close();
  });
}

async function writeLocalBinding(binding) {
  const db = await openPushDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BINDING, "readwrite");
    const store = tx.objectStore(STORE_BINDING);
    store.put(binding, "current");
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Binding write failed"));
    };
  });
}

async function deleteLocalBinding() {
  const db = await openPushDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BINDING, "readwrite");
    const store = tx.objectStore(STORE_BINDING);
    store.delete("current");
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Binding delete failed"));
    };
  });
}

/**
 * Unique insert untuk eventId sebelum menampilkan notifikasi.
 * Mengembalikan true jika event baru, false jika sudah pernah tampil atau gagal baca/tulis.
 */
async function claimSeenEvent(eventId) {
  const db = await openPushDb();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_SEEN_EVENTS, "readwrite");
    const store = tx.objectStore(STORE_SEEN_EVENTS);
    const req = store.add({ eventId, seenAt: Date.now() });
    req.onsuccess = () => resolve(true);
    req.onerror = () => {
      // ConstraintError = duplikat transport; error lain = fail-closed (jangan tampilkan ulang)
      resolve(false);
    };
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
  });
}

async function pruneOldSeenEvents() {
  try {
    const db = await openPushDb();
    const cutoff = Date.now() - SEEN_EVENT_RETENTION_MS;
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_SEEN_EVENTS, "readwrite");
      const store = tx.objectStore(STORE_SEEN_EVENTS);
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        if (cursor.value && typeof cursor.value.seenAt === "number" && cursor.value.seenAt < cutoff) {
          cursor.delete();
        }
        cursor.continue();
      };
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
    // Best-effort pruning
  }
}

async function closeArkaNotifications(bindingId) {
  try {
    const list = await self.registration.getNotifications();
    for (const notification of list) {
      const tag = typeof notification.tag === "string" ? notification.tag : "";
      const dataBindingId = notification.data && notification.data.bindingId;
      if (
        (bindingId && dataBindingId === bindingId) ||
        (!bindingId && tag.startsWith("arka:"))
      ) {
        notification.close();
      }
    }
  } catch {
    // Abaikan jika browser tidak mendukung getNotifications
  }
}

// ─── Client <-> SW messaging ─────────────────────────────────────────────────

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "ARKA_PUSH_SET_BINDING" && msg.binding && msg.binding.bindingId) {
    event.waitUntil(
      writeLocalBinding({
        bindingId: String(msg.binding.bindingId),
        userId: String(msg.binding.userId || ""),
        sessionId: String(msg.binding.sessionId || ""),
        updatedAt: Date.now(),
      }).catch(() => undefined),
    );
    return;
  }

  if (msg.type === "ARKA_PUSH_CLEAR_BINDING") {
    const targetBindingId = typeof msg.bindingId === "string" ? msg.bindingId : undefined;
    event.waitUntil(
      Promise.all([
        deleteLocalBinding().catch(() => undefined),
        closeArkaNotifications(targetBindingId),
      ]),
    );
  }
});

// ─── Web Push receiver ───────────────────────────────────────────────────────

function parseAndValidatePushPayload(event) {
  if (!event.data) return null;
  let parsed = null;
  try {
    parsed = event.data.json();
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object") return null;
  if (parsed.v !== 1) return null;
  if (typeof parsed.eventId !== "string" || !parsed.eventId.trim()) return null;
  if (typeof parsed.bindingId !== "string" || !parsed.bindingId.trim()) return null;

  if (typeof parsed.expiresAt === "string" && parsed.expiresAt) {
    const expiresMs = Date.parse(parsed.expiresAt);
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
      return null;
    }
  }

  return {
    eventId: parsed.eventId.trim(),
    bindingId: parsed.bindingId.trim(),
  };
}

self.addEventListener("push", (event) => {
  const payload = parseAndValidatePushPayload(event);
  if (!payload) return;

  event.waitUntil(
    (async () => {
      let binding;
      try {
        binding = await readLocalBinding();
      } catch {
        // Gagal membaca binding lokal -> fail-closed (jangan tampilkan)
        return;
      }

      if (!binding || binding.bindingId !== payload.bindingId) {
        return;
      }

      const isNewEvent = await claimSeenEvent(payload.eventId);
      if (!isNewEvent) {
        return;
      }

      // Teks layar terkunci selalu generik tanpa PII, nama pegawai, isi chat, atau jam.
      const targetUrl = `/notifikasi/buka/${encodeURIComponent(payload.eventId)}`;
      await self.registration.showNotification("ARKA", {
        body: "Anda memiliki notifikasi baru",
        icon: "/icons/icon-192x192.png",
        badge: "/icons/icon-192x192.png",
        tag: `arka:${payload.eventId}`,
        renotify: false,
        data: {
          eventId: payload.eventId,
          bindingId: payload.bindingId,
          url: targetUrl,
        },
      });

      void pruneOldSeenEvents();
    })(),
  );
});

// ─── Notification click handler ──────────────────────────────────────────────

function resolveSafeTargetUrl(rawUrl, eventId) {
  const fallback =
    typeof eventId === "string" && eventId.trim()
      ? `/notifikasi/buka/${encodeURIComponent(eventId.trim())}`
      : "/notifikasi";

  if (typeof rawUrl !== "string" || !rawUrl.startsWith("/") || rawUrl.startsWith("//")) {
    return new URL(fallback, self.location.origin).toString();
  }

  const resolved = new URL(rawUrl, self.location.origin);
  if (resolved.origin !== self.location.origin) {
    return new URL(fallback, self.location.origin).toString();
  }
  return resolved.toString();
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = resolveSafeTargetUrl(data.url, data.eventId);

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (windowClients) => {
        for (const client of windowClients) {
          if (
            client.url &&
            new URL(client.url).origin === self.location.origin
          ) {
            if ("navigate" in client && typeof client.navigate === "function") {
              try {
                await client.navigate(targetUrl);
              } catch {
                // Jika navigate gagal, fallback buka jendela baru
                if (self.clients.openWindow) {
                  await self.clients.openWindow(targetUrl);
                }
                return;
              }
            }
            if ("focus" in client && typeof client.focus === "function") {
              await client.focus();
            }
            return;
          }
        }
        if (self.clients.openWindow) {
          await self.clients.openWindow(targetUrl);
        }
      }),
  );
});

// ─── Push subscription rotation signal ───────────────────────────────────────

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          client.postMessage({ type: "ARKA_PUSH_SUBSCRIPTION_CHANGED" });
        }
      }),
  );
});
