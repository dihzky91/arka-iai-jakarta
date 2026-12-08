import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import type { Capability } from "@/lib/rbac/capabilities";
import { enforceUploadRateLimit } from "@/lib/rate-limit/upload-guard";
import { parseStorageProviderKind } from "@/lib/storage";
import { HostedStorageProvider } from "@/lib/storage/providers/hosted";
import { parseHybridCloudinaryFolders } from "@/lib/storage/providers/hybrid";
import { getAllowedMimeTypes, sanitizePathSegment } from "@/lib/storage/utils";
import { CUTI_ATTACHMENT_MAX_BYTES, CUTI_ATTACHMENT_MIME_TYPES, cutiAttachmentFolder } from "@/server/lib/cuti-access";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";

export const runtime = "nodejs";

const presignRequestSchema = z.object({
  fileName: z.string().trim().min(1, "Nama file wajib diisi.").max(255),
  contentType: z.string().trim().min(1).max(255).optional(),
  size: z.number().int().positive("Ukuran file harus lebih dari 0."),
  folder: z.string().trim().min(1, "Folder tujuan wajib diisi.").max(200),
});

const UPLOAD_FOLDER_CAPABILITIES: Record<string, Capability[]> = {
  announcements: ["announcement:create", "announcement:manage"],
  "cuti-lampiran": ["cuti:create", "cuti:update"],
  honorarium: ["keuangan:process", "keuangan:pay"],
  projects: ["projects:upload"],
  "surat-keluar": ["surat_keluar:create", "surat_keluar:edit", "surat_keluar:generate"],
  "surat-masuk": ["surat_masuk:create", "surat_masuk:edit"],
  "system-tests": ["pengaturan:manage"],
};

const PROJECT_EXTRA_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/x-zip-compressed",
]);

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    try {
      enforceUploadRateLimit(session.user.id);
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : "Terlalu banyak upload." },
        { status: 429 },
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = presignRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "Payload tidak valid." },
        { status: 400 },
      );
    }

    const safeFolder = sanitizePathSegment(parsed.data.folder);
    const topFolder = safeFolder.split("/")[0]?.toLowerCase() ?? "";
    const isCutiAttachment = topFolder === "cuti-lampiran";
    if (isCutiAttachment && safeFolder !== cutiAttachmentFolder(session.user.id)) {
      return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
    }
    const requiredCaps = UPLOAD_FOLDER_CAPABILITIES[topFolder];
    if (!requiredCaps) {
      return NextResponse.json(
        { ok: false, error: "Folder upload tidak diizinkan untuk direct upload." },
        { status: 403 },
      );
    }

    const access = await getCurrentUserAccess();
    const allowed =
      access?.isSuperAdmin === true ||
      requiredCaps.some((cap) => access?.capabilities.includes(cap));
    if (!allowed) {
      return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
    }

    const declaredMime = (parsed.data.contentType || "application/octet-stream")
      .trim()
      .toLowerCase();
    const allowedMimes =
      isCutiAttachment
        ? CUTI_ATTACHMENT_MIME_TYPES
        : topFolder === "projects"
          ? PROJECT_EXTRA_MIME_TYPES
          : new Set(getAllowedMimeTypes());

    if (!allowedMimes.has(declaredMime)) {
      return NextResponse.json(
        { ok: false, error: "Tipe file tidak didukung." },
        { status: 400 },
      );
    }

    const maxMb =
      topFolder === "projects"
        ? Math.max(env.STORAGE_MAX_FILE_MB || 10, 20)
        : Math.max(1, env.STORAGE_MAX_FILE_MB || 10);
    const defaultMaxBytes = maxMb * 1024 * 1024;
    const maxBytes = isCutiAttachment
      ? Math.min(defaultMaxBytes, CUTI_ATTACHMENT_MAX_BYTES)
      : defaultMaxBytes;

    if (parsed.data.size > maxBytes) {
      return NextResponse.json(
        { ok: false, error: `Ukuran file melebihi batas ${maxBytes / (1024 * 1024)} MB.` },
        { status: 413 },
      );
    }

    const providerKind = parseStorageProviderKind();
    const cloudinaryFolders = new Set(parseHybridCloudinaryFolders());
    const routesToHosted =
      providerKind === "hosted" ||
      (providerKind === "hybrid" && !cloudinaryFolders.has(topFolder));

    if (!routesToHosted || !env.HOSTED_STORAGE_BASE_URL || !env.HOSTED_STORAGE_SECRET) {
      return NextResponse.json({ ok: true, mode: "server" as const });
    }

    const hosted = new HostedStorageProvider();
    const ticket = hosted.createDirectUploadTicket({
      fileName: parsed.data.fileName,
      folder: safeFolder,
      maxBytes,
      ttlSeconds: 180,
    });

    return NextResponse.json({
      ok: true,
      mode: "direct" as const,
      ticket: {
        ...ticket,
        url: isCutiAttachment ? `/api/files/${ticket.key}` : ticket.url,
        contentType: declaredMime,
      },
    });
  } catch (error) {
    console.error("[storage/presign]", error);
    return NextResponse.json(
      { ok: false, error: "Gagal menyiapkan direct upload." },
      { status: 500 },
    );
  }
}
