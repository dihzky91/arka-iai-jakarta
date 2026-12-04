import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { checkIpRateLimit, getClientIpFromHeaders } from "@/lib/rate-limit/ip-bucket";
import { parseStorageProviderKind } from "@/lib/storage";
import { HostedStorageProvider } from "@/lib/storage/providers/hosted";
import { parseHybridCloudinaryFolders } from "@/lib/storage/providers/hybrid";
import { db } from "@/server/db";
import { periodeTft } from "@/server/db/schema";

export const runtime = "nodejs";

const MAX_CV_BYTES = 10 * 1024 * 1024;

const presignCvSchema = z.object({
  periodeId: z.string().trim().min(1, "periodeId wajib diisi.").max(100),
  fileName: z.string().trim().min(1, "Nama file wajib diisi.").max(255),
  contentType: z.string().trim().min(1).max(255).optional(),
  size: z.number().int().positive("Ukuran file harus lebih dari 0."),
});

/**
 * Endpoint publik (rate-limited per IP) untuk menerbitkan tiket Direct Upload CV PDF
 * pada pendaftaran TFT agar pelamar dapat mengunggah CV > 4,5 MB tanpa melewati limit Vercel.
 */
export async function POST(request: NextRequest) {
  try {
    const ip = getClientIpFromHeaders(request.headers);
    const rate = checkIpRateLimit(ip, "tft_presign_cv", {
      limit: 15,
      windowMs: 5 * 60_000,
    });
    if (!rate.ok) {
      return NextResponse.json(
        { ok: false, error: "Terlalu banyak permintaan upload. Silakan coba beberapa menit lagi." },
        { status: 429 },
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = presignCvSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "Payload tidak valid." },
        { status: 400 },
      );
    }

    const mime = (parsed.data.contentType || "").toLowerCase();
    const isPdf = mime === "application/pdf" || parsed.data.fileName.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      return NextResponse.json(
        { ok: false, error: "Hanya file PDF yang diperbolehkan untuk CV." },
        { status: 400 },
      );
    }

    if (parsed.data.size > MAX_CV_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Ukuran file CV maksimal 10 MB." },
        { status: 413 },
      );
    }

    const [periode] = await db
      .select({ id: periodeTft.id, status: periodeTft.status })
      .from(periodeTft)
      .where(eq(periodeTft.id, parsed.data.periodeId))
      .limit(1);

    if (!periode) {
      return NextResponse.json(
        { ok: false, error: "Periode TFT tidak ditemukan." },
        { status: 404 },
      );
    }

    if (periode.status !== "buka") {
      return NextResponse.json(
        { ok: false, error: "Pendaftaran untuk periode TFT ini tidak sedang dibuka." },
        { status: 403 },
      );
    }

    const providerKind = parseStorageProviderKind();
    const cloudinaryFolders = new Set(parseHybridCloudinaryFolders());
    const routesToHosted =
      providerKind === "hosted" ||
      (providerKind === "hybrid" && !cloudinaryFolders.has("tft"));

    if (!routesToHosted || !env.HOSTED_STORAGE_BASE_URL || !env.HOSTED_STORAGE_SECRET) {
      return NextResponse.json({ ok: true, mode: "server" as const });
    }

    const hosted = new HostedStorageProvider();
    const ticket = hosted.createDirectUploadTicket({
      fileName: parsed.data.fileName,
      folder: `tft/${periode.id}/cv`,
      maxBytes: MAX_CV_BYTES,
      ttlSeconds: 180,
    });

    return NextResponse.json({
      ok: true,
      mode: "direct" as const,
      ticket: {
        ...ticket,
        contentType: "application/pdf",
      },
    });
  } catch (error) {
    console.error("[TFT Presign CV]", error);
    return NextResponse.json(
      { ok: false, error: "Gagal menyiapkan upload CV." },
      { status: 500 },
    );
  }
}
