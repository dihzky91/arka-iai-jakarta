import { describe, expect, it } from "vitest";
import {
  buildDefaultSemnasTasks,
  extractJakartaDateAndTime,
  extractTierPrices,
  mapSemnasEventToProjectFields,
  normalizeSemnasFormat,
  parseSkpLabel,
  semnasWebhookEnvelopeSchema,
  signSemnasWebhookPayload,
  verifySemnasWebhookSignature,
} from "@/lib/semnas-webhook";

describe("semnas-webhook helpers", () => {
  const secret = "super-secret-key-for-testing-123456";

  it("verifies a valid HMAC-SHA256 signature within timestamp window", () => {
    const nowMs = 1_796_557_872_000;
    const timestamp = String(Math.floor(nowMs / 1000) - 30);
    const rawBody = JSON.stringify({ hello: "world" });
    const signature = signSemnasWebhookPayload(secret, timestamp, rawBody);

    const res = verifySemnasWebhookSignature({
      secret,
      timestamp,
      signature,
      rawBody,
      nowMs,
    });
    expect(res).toEqual({ ok: true });
  });

  it("rejects invalid signature and expired timestamp", () => {
    const nowMs = 1_796_557_872_000;
    const rawBody = JSON.stringify({ hello: "world" });

    const badSig = verifySemnasWebhookSignature({
      secret,
      timestamp: String(Math.floor(nowMs / 1000)),
      signature: "sha256=deadbeef",
      rawBody,
      nowMs,
    });
    expect(badSig.ok).toBe(false);

    const oldTs = String(Math.floor(nowMs / 1000) - 600);
    const expiredSig = signSemnasWebhookPayload(secret, oldTs, rawBody);
    const expired = verifySemnasWebhookSignature({
      secret,
      timestamp: oldTs,
      signature: expiredSig,
      rawBody,
      nowMs,
    });
    expect(expired.ok).toBe(false);
  });

  it("converts ISO timestamps to Asia/Jakarta date and HH:mm time", () => {
    // 2026-06-20T02:00:00Z = 09:00 WIB
    expect(extractJakartaDateAndTime("2026-06-20T02:00:00.000Z")).toEqual({
      date: "2026-06-20",
      time: "09:00",
    });
    // 2026-06-20T18:30:00Z = 2026-06-21 01:30 WIB
    expect(extractJakartaDateAndTime("2026-06-20T18:30:00.000Z")).toEqual({
      date: "2026-06-21",
      time: "01:30",
    });
  });

  it("normalizes Semnas format strings and parses SKP labels", () => {
    expect(normalizeSemnasFormat("Hybrid (Zoom & Hotel)")).toBe("hybrid");
    expect(normalizeSemnasFormat("Online via Zoom")).toBe("online");
    expect(normalizeSemnasFormat("Onsite Jakarta")).toBe("offline");
    expect(normalizeSemnasFormat(null)).toBeNull();

    expect(parseSkpLabel("8 SKP")).toBe("8");
    expect(parseSkpLabel("4,5 SKP PPL")).toBe("4.5");
    expect(parseSkpLabel("Gratis")).toBeNull();
  });

  it("extracts minimum member and non-member ticket prices", () => {
    expect(
      extractTierPrices([
        {
          id: 1,
          name: "Member Early Bird",
          price: 250000,
          requiresMemberValidation: true,
          quota: 50,
          soldCount: 10,
          attendanceType: "online",
        },
        {
          id: 2,
          name: "Member Regular",
          price: 350000,
          requiresMemberValidation: true,
          quota: 50,
          soldCount: 0,
          attendanceType: "online",
        },
        {
          id: 3,
          name: "Umum",
          price: 500000,
          requiresMemberValidation: false,
          quota: 100,
          soldCount: 5,
          attendanceType: "online",
        },
      ]),
    ).toEqual({
      priceMember: "250000",
      priceNonMember: "500000",
    });
  });

  it("maps full Semnas webhook payload and builds 4 default coordination tasks", () => {
    const parsed = semnasWebhookEnvelopeSchema.parse({
      version: "1.0",
      eventType: "event.created",
      deliveryId: "550e8400-e29b-41d4-a716-446655440000",
      occurredAt: "2026-12-06T12:00:00.000Z",
      data: {
        id: 42,
        slug: "psak-109-2026",
        title: "PSAK 109: Instrumen Keuangan",
        descriptionHtml: "<p>Deskripsi</p>",
        dateStart: "2026-06-20T02:00:00.000Z",
        dateEnd: "2026-06-20T09:00:00.000Z",
        location: "Hotel Aryaduta Menteng",
        format: "Hybrid",
        skpLabel: "8 SKP",
        totalQuota: 200,
        isPublished: true,
        isRegistrationOpen: true,
        adminUrl: "https://semnas.iaijakarta.or.id/admin/events/42",
        publicUrl: "https://semnas.iaijakarta.or.id/psak-109-2026",
        ticketTiers: [],
        speakers: [],
        metrics: {
          totalRegistered: 10,
          confirmedPaid: 8,
          checkedIn: 0,
          totalRevenue: 4000000,
          sponsorCount: 1,
          evaluationCount: 0,
        },
      },
    });

    if (parsed.eventType === "event.deleted") {
      throw new Error("Unexpected eventType");
    }

    const mapped = mapSemnasEventToProjectFields(parsed.data);
    expect(mapped.title).toBe("PSAK 109: Instrumen Keuangan");
    expect(mapped.startDate).toBe("2026-06-20");
    expect(mapped.waktuMulai).toBe("09:00");
    expect(mapped.waktuSelesai).toBe("16:00");
    expect(mapped.lokasi).toBe("Hotel Aryaduta Menteng");
    expect(mapped.tipePelaksanaan).toBe("hybrid");
    expect(mapped.skp).toBe("8");
    expect(mapped.skpMode).toBe("manual");
    expect(mapped.maxPeserta).toBe(200);

    const tasks = buildDefaultSemnasTasks(mapped.startDate);
    expect(tasks).toHaveLength(4);
    expect(tasks[0]?.dueDate).toBe("2026-06-06");
    expect(tasks.map((t) => t.relatedEntityId)).toEqual([
      "flyer",
      "dokumen_surat",
      "materi_narasumber",
      "rundown_teknis",
    ]);
  });
});
