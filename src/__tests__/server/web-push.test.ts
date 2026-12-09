import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  buildGenericPushPayload,
  hashPushEndpoint,
  sendWebPushNotification,
  validatePushEndpoint,
  validatePushSubscriptionKeys,
  type PushTransportSender,
} from "@/server/lib/web-push";
import { computeNextRetryAt } from "@/server/lib/push-delivery";

function makeValidKeys() {
  // 65-byte uncompressed P-256 public key (prefix 0x04) + 16-byte auth secret
  const p256dhBuf = Buffer.alloc(65, 1);
  p256dhBuf[0] = 0x04;
  const authBuf = Buffer.alloc(16, 2);
  return {
    p256dh: p256dhBuf.toString("base64url"),
    auth: authBuf.toString("base64url"),
  };
}

describe("Web Push Security, Validation & Transport Adapter (F1.3 — N-04, N-05, N-07)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.WEB_PUSH_VAPID_PUBLIC_KEY = Buffer.alloc(65, 4).toString("base64url");
    process.env.WEB_PUSH_VAPID_PRIVATE_KEY = Buffer.alloc(32, 5).toString("base64url");
    process.env.WEB_PUSH_VAPID_SUBJECT = "mailto:admin@iai-jakarta.or.id";
    process.env.WEB_PUSH_VAPID_KEY_ID = "vapid-2026-q4";
    process.env.WEB_PUSH_ALLOWED_ORIGINS =
      "https://fcm.googleapis.com,https://*.push.apple.com,https://*.notify.windows.com";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("N-07: rejects non-HTTPS, credentialed, IP/local, overlong, and non-allowlisted endpoints", () => {
    expect(validatePushEndpoint("http://fcm.googleapis.com/fcm/send/1").ok).toBe(false);
    expect(validatePushEndpoint("https://user:pass@fcm.googleapis.com/fcm/send/1").ok).toBe(false);
    expect(validatePushEndpoint("https://127.0.0.1/push").ok).toBe(false);
    expect(validatePushEndpoint("https://[::1]/push").ok).toBe(false);
    expect(validatePushEndpoint("https://localhost/push").ok).toBe(false);
    expect(validatePushEndpoint("https://internal.local/push").ok).toBe(false);
    expect(validatePushEndpoint("https://evil.example.com/push").ok).toBe(false);
    expect(
      validatePushEndpoint(`https://fcm.googleapis.com/${"a".repeat(2050)}`).ok,
    ).toBe(false);

    // Valid exact and wildcard origins
    expect(validatePushEndpoint("https://fcm.googleapis.com/fcm/send/abc").ok).toBe(true);
    expect(validatePushEndpoint("https://web.push.apple.com/Q123").ok).toBe(true);
    expect(validatePushEndpoint("https://wns2-sg2p.notify.windows.com/w/1").ok).toBe(true);
  });

  it("N-07: validates p256dh and auth subscription keys strictly", () => {
    const valid = makeValidKeys();
    expect(validatePushSubscriptionKeys(valid).ok).toBe(true);

    // Wrong prefix byte
    const badPrefix = Buffer.alloc(65, 1);
    badPrefix[0] = 0x02;
    expect(
      validatePushSubscriptionKeys({
        p256dh: badPrefix.toString("base64url"),
        auth: valid.auth,
      }).ok,
    ).toBe(false);

    // Wrong auth length
    expect(
      validatePushSubscriptionKeys({
        p256dh: valid.p256dh,
        auth: Buffer.alloc(8, 2).toString("base64url"),
      }).ok,
    ).toBe(false);
  });

  it("N-05: builds strictly generic lock-screen payload without PII", () => {
    const payload = buildGenericPushPayload({
      eventId: "evt_abc123",
      bindingId: "push_bind1",
      occurredAt: new Date("2026-12-09T02:00:00.000Z"),
      expiresAt: new Date("2026-12-10T02:00:00.000Z"),
    });

    expect(payload).toEqual({
      v: 1,
      eventId: "evt_abc123",
      bindingId: "push_bind1",
      occurredAt: "2026-12-09T02:00:00.000Z",
      expiresAt: "2026-12-10T02:00:00.000Z",
      title: "ARKA",
      body: "Anda memiliki notifikasi baru",
      url: "/notifikasi/buka/evt_abc123",
    });
  });

  it("computes deterministic SHA-256 endpoint hash", () => {
    const url = "https://fcm.googleapis.com/fcm/send/test";
    expect(hashPushEndpoint(url)).toBe(
      crypto.createHash("sha256").update(url).digest("hex"),
    );
  });

  it("N-04 & N-07: classifies provider outcomes (2xx, 3xx redirect, 404/410, 401/403, 429, pre-send DNS, timeout)", async () => {
    const keys = makeValidKeys();
    const payload = buildGenericPushPayload({
      eventId: "evt-1",
      bindingId: "bind-1",
      occurredAt: new Date("2026-12-09T02:00:00.000Z"),
      expiresAt: new Date("2026-12-10T02:00:00.000Z"),
    });

    const baseArgs = {
      endpoint: "https://fcm.googleapis.com/fcm/send/ok",
      p256dh: keys.p256dh,
      auth: keys.auth,
      vapidKeyId: "vapid-2026-q4",
      payload,
      expiresAt: new Date("2026-12-10T02:00:00.000Z"),
      now: new Date("2026-12-09T02:00:00.000Z"),
    };

    const sender201: PushTransportSender = {
      sendNotification: vi.fn().mockResolvedValue({ statusCode: 201 }),
    };
    expect(
      await sendWebPushNotification({ ...baseArgs, sender: sender201 }),
    ).toEqual({ outcome: "accepted", statusCode: 201 });

    // Redirect rejected
    const sender302: PushTransportSender = {
      sendNotification: vi.fn().mockResolvedValue({ statusCode: 302 }),
    };
    expect(
      await sendWebPushNotification({ ...baseArgs, sender: sender302 }),
    ).toMatchObject({ outcome: "invalid_device", errorCode: "HTTP_REDIRECT_302" });

    // 410 Gone -> invalid_device
    const sender410: PushTransportSender = {
      sendNotification: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("Gone"), { statusCode: 410 })),
    };
    expect(
      await sendWebPushNotification({ ...baseArgs, sender: sender410 }),
    ).toMatchObject({ outcome: "invalid_device", statusCode: 410 });

    // 403 -> provider_config_error
    const sender403: PushTransportSender = {
      sendNotification: vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error("Forbidden"), { statusCode: 403 }),
        ),
    };
    expect(
      await sendWebPushNotification({ ...baseArgs, sender: sender403 }),
    ).toMatchObject({ outcome: "provider_config_error", statusCode: 403 });

    // 429 with Retry-After -> retry
    const sender429: PushTransportSender = {
      sendNotification: vi.fn().mockRejectedValue(
        Object.assign(new Error("Too Many Requests"), {
          statusCode: 429,
          headers: { "retry-after": "120" },
        }),
      ),
    };
    expect(
      await sendWebPushNotification({ ...baseArgs, sender: sender429 }),
    ).toMatchObject({
      outcome: "retry",
      statusCode: 429,
      retryAfterSeconds: 120,
    });

    // Pre-send DNS failure -> retry_pre_send
    const senderDns: PushTransportSender = {
      sendNotification: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("DNS"), { code: "ENOTFOUND" })),
    };
    expect(
      await sendWebPushNotification({ ...baseArgs, sender: senderDns }),
    ).toEqual({ outcome: "retry_pre_send", errorCode: "ENOTFOUND" });

    // Post-send timeout -> terminal unknown (D-02)
    const senderTimeout: PushTransportSender = {
      sendNotification: vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error("Timeout"), { code: "ETIMEDOUT" }),
        ),
    };
    expect(
      await sendWebPushNotification({ ...baseArgs, sender: senderTimeout }),
    ).toEqual({ outcome: "unknown", errorCode: "ETIMEDOUT" });
  });

  it("N-04: computes 1/2/4 minute retry backoff and honors Retry-After", () => {
    const now = new Date("2026-12-09T02:00:00.000Z");
    const zeroRand = () => 0;

    expect(
      computeNextRetryAt({ attemptCount: 1, now, random: zeroRand }).getTime() -
        now.getTime(),
    ).toBe(60_000);
    expect(
      computeNextRetryAt({ attemptCount: 2, now, random: zeroRand }).getTime() -
        now.getTime(),
    ).toBe(120_000);
    expect(
      computeNextRetryAt({ attemptCount: 3, now, random: zeroRand }).getTime() -
        now.getTime(),
    ).toBe(240_000);
    expect(
      computeNextRetryAt({
        attemptCount: 1,
        now,
        retryAfterSeconds: 90,
        random: zeroRand,
      }).getTime() - now.getTime(),
    ).toBe(90_000);
  });
});
