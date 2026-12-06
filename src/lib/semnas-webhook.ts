import crypto from "crypto";
import { z } from "zod";
import type { TipePelaksanaan } from "@/lib/project-constants";
import type { SemnasProjectSnapshot } from "@/server/db/schema";

export const semnasTicketTierSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  price: z.number(),
  requiresMemberValidation: z.boolean(),
  quota: z.number().int().nullable(),
  soldCount: z.number().int(),
  attendanceType: z.string(),
});

export const semnasSpeakerSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  title: z.string().nullable().optional(),
  institution: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  role: z.string().optional().default("narasumber"),
  status: z.string().optional().default("confirmed"),
});

export const semnasMetricsSchema = z.object({
  totalRegistered: z.number().int().nonnegative(),
  confirmedPaid: z.number().int().nonnegative(),
  checkedIn: z.number().int().nonnegative(),
  totalRevenue: z.number().nonnegative(),
  sponsorCount: z.number().int().nonnegative(),
  evaluationCount: z.number().int().nonnegative(),
});

export const semnasEventSnapshotSchema = z.object({
  id: z.number().int().positive(),
  slug: z.string().min(1),
  title: z.string().min(1),
  descriptionHtml: z.string().nullable().optional(),
  dateStart: z.string().nullable().optional(),
  dateEnd: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  format: z.string().nullable().optional(),
  skpLabel: z.string().nullable().optional(),
  totalQuota: z.number().int().positive().nullable().optional(),
  isPublished: z.boolean().default(false),
  isRegistrationOpen: z.boolean().default(true),
  zoomLink: z.string().nullable().optional(),
  materialUrl: z.string().nullable().optional(),
  adminUrl: z.string().default(""),
  publicUrl: z.string().default(""),
  ticketTiers: z.array(semnasTicketTierSchema).default([]),
  speakers: z.array(semnasSpeakerSchema).default([]),
  metrics: semnasMetricsSchema.default({
    totalRegistered: 0,
    confirmedPaid: 0,
    checkedIn: 0,
    totalRevenue: 0,
    sponsorCount: 0,
    evaluationCount: 0,
  }),
});

export const semnasEventDeletedSchema = z.object({
  id: z.number().int().positive(),
  slug: z.string(),
  title: z.string(),
});

export const semnasWebhookEnvelopeSchema = z.discriminatedUnion("eventType", [
  z.object({
    version: z.literal("1.0"),
    eventType: z.literal("event.created"),
    deliveryId: z.string().min(1),
    occurredAt: z.string(),
    data: semnasEventSnapshotSchema,
  }),
  z.object({
    version: z.literal("1.0"),
    eventType: z.literal("event.updated"),
    deliveryId: z.string().min(1),
    occurredAt: z.string(),
    data: semnasEventSnapshotSchema,
  }),
  z.object({
    version: z.literal("1.0"),
    eventType: z.literal("event.deleted"),
    deliveryId: z.string().min(1),
    occurredAt: z.string(),
    data: semnasEventDeletedSchema,
  }),
]);

export type SemnasEventSnapshotInput = z.infer<typeof semnasEventSnapshotSchema>;
export type SemnasEventDeletedInput = z.infer<typeof semnasEventDeletedSchema>;
export type SemnasWebhookEnvelopeInput = z.infer<typeof semnasWebhookEnvelopeSchema>;

const MAX_TIMESTAMP_DRIFT_SECONDS = 300;

export function signSemnasWebhookPayload(
  secret: string,
  timestamp: string,
  rawBody: string,
): string {
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  return `sha256=${digest}`;
}

export function verifySemnasWebhookSignature(params: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  rawBody: string;
  nowMs?: number;
}): { ok: true } | { ok: false; reason: string } {
  const { secret, timestamp, signature, rawBody, nowMs = Date.now() } = params;

  if (!secret) {
    return { ok: false, reason: "Webhook secret is not configured" };
  }
  if (!timestamp || !signature) {
    return { ok: false, reason: "Missing timestamp or signature header" };
  }

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) {
    return { ok: false, reason: "Invalid timestamp header" };
  }

  const nowSeconds = Math.floor(nowMs / 1000);
  if (Math.abs(nowSeconds - tsNum) > MAX_TIMESTAMP_DRIFT_SECONDS) {
    return { ok: false, reason: "Timestamp outside allowed window" };
  }

  const expected = signSemnasWebhookPayload(secret, timestamp, rawBody);
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(signature.trim(), "utf8");

  if (expectedBuf.length !== providedBuf.length) {
    return { ok: false, reason: "Invalid signature" };
  }

  if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return { ok: false, reason: "Invalid signature" };
  }

  return { ok: true };
}

export function extractJakartaDateAndTime(isoString?: string | null): {
  date: string | null;
  time: string | null;
} {
  if (!isoString) return { date: null, time: null };
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return { date: null, time: null };

  const dateFmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const timeFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  return {
    date: dateFmt.format(parsed), // YYYY-MM-DD
    time: timeFmt.format(parsed), // HH:mm
  };
}

export function normalizeSemnasFormat(format?: string | null): TipePelaksanaan | null {
  if (!format) return null;
  const lower = format.toLowerCase();
  if (lower.includes("hybrid")) return "hybrid";
  if (lower.includes("online") || lower.includes("zoom") || lower.includes("daring")) {
    return "online";
  }
  if (
    lower.includes("offline") ||
    lower.includes("onsite") ||
    lower.includes("luring") ||
    lower.includes("tatap muka")
  ) {
    return "offline";
  }
  return null;
}

export function parseSkpLabel(skpLabel?: string | null): string | null {
  if (!skpLabel) return null;
  const match = skpLabel.replace(",", ".").match(/(\d+(?:\.\d+)?)/);
  if (!match?.[1]) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0) return null;
  return String(value);
}

export function extractTierPrices(
  ticketTiers: SemnasEventSnapshotInput["ticketTiers"],
): { priceMember: string | null; priceNonMember: string | null } {
  const memberPrices = ticketTiers
    .filter((t) => t.requiresMemberValidation && Number.isFinite(t.price))
    .map((t) => t.price);
  const nonMemberPrices = ticketTiers
    .filter((t) => !t.requiresMemberValidation && Number.isFinite(t.price))
    .map((t) => t.price);

  return {
    priceMember: memberPrices.length > 0 ? String(Math.min(...memberPrices)) : null,
    priceNonMember:
      nonMemberPrices.length > 0 ? String(Math.min(...nonMemberPrices)) : null,
  };
}

export interface MappedSemnasProjectFields {
  title: string;
  startDate: string | null;
  endDate: string | null;
  waktuMulai: string | null;
  waktuSelesai: string | null;
  lokasi: string | null;
  tipePelaksanaan: TipePelaksanaan | null;
  skpMode: "auto" | "manual";
  skp: string | null;
  maxPeserta: number | null;
  priceMember: string | null;
  priceNonMember: string | null;
  semnasEventId: number;
  semnasEventSlug: string;
  semnasSnapshot: SemnasProjectSnapshot;
}

export function mapSemnasEventToProjectFields(
  data: SemnasEventSnapshotInput,
): MappedSemnasProjectFields {
  const start = extractJakartaDateAndTime(data.dateStart);
  const end = extractJakartaDateAndTime(data.dateEnd);
  const parsedSkp = parseSkpLabel(data.skpLabel);
  const { priceMember, priceNonMember } = extractTierPrices(data.ticketTiers);

  const resolvedEndDate =
    end.date && start.date && end.date < start.date ? start.date : (end.date ?? start.date);

  return {
    title: data.title.trim().slice(0, 255),
    startDate: start.date,
    endDate: resolvedEndDate,
    waktuMulai: start.time,
    waktuSelesai: end.time,
    lokasi: data.location?.trim() ? data.location.trim().slice(0, 255) : null,
    tipePelaksanaan: normalizeSemnasFormat(data.format),
    skpMode: parsedSkp ? "manual" : "auto",
    skp: parsedSkp,
    maxPeserta: data.totalQuota ?? null,
    priceMember,
    priceNonMember,
    semnasEventId: data.id,
    semnasEventSlug: data.slug.slice(0, 255),
    semnasSnapshot: {
      isPublished: data.isPublished,
      isRegistrationOpen: data.isRegistrationOpen,
      format: data.format ?? null,
      skpLabel: data.skpLabel ?? null,
      zoomLink: data.zoomLink ?? null,
      materialUrl: data.materialUrl ?? null,
      adminUrl: data.adminUrl,
      publicUrl: data.publicUrl,
      ticketTiers: data.ticketTiers,
      metrics: data.metrics,
    },
  };
}

function offsetIsoDate(isoDate: string | null, days: number): string | null {
  if (!isoDate) return null;
  const base = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return null;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function buildDefaultSemnasTasks(startDate: string | null) {
  return [
    {
      title: "Desain & finalisasi flyer kegiatan",
      description: "Siapkan desain flyer, banner publikasi, dan materi promosi internal.",
      dueDate: offsetIsoDate(startDate, -14),
      relatedEntityType: "semnas_default",
      relatedEntityId: "flyer",
    },
    {
      title: "Siapkan dokumen & surat pendukung",
      description: "Pengurusan surat undangan, SK panitia, surat tugas, dan dokumen administrasi.",
      dueDate: offsetIsoDate(startDate, -10),
      relatedEntityType: "semnas_default",
      relatedEntityId: "dokumen_surat",
    },
    {
      title: "Kumpulkan materi & CV narasumber",
      description: "Koordinasi pengumpulan slide presentasi, CV, dan foto narasumber.",
      dueDate: offsetIsoDate(startDate, -7),
      relatedEntityType: "semnas_default",
      relatedEntityId: "materi_narasumber",
    },
    {
      title: "Finalisasi rundown & kebutuhan teknis",
      description: "Konfirmasi susunan acara, moderator, MC, dan persiapan teknis pelaksanaan.",
      dueDate: offsetIsoDate(startDate, -3),
      relatedEntityType: "semnas_default",
      relatedEntityId: "rundown_teknis",
    },
  ];
}
