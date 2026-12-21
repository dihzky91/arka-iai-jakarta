import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { REPOSITORY_SERVER_FALLBACK_BYTES, REPOSITORY_TICKET_TTL_SECONDS, REPOSITORY_CLAIM_TTL_SECONDS, repositorySizeError } from "@/lib/dokumen-upload-policy";
import { enforceUploadRateLimit } from "@/lib/rate-limit/upload-guard";
import { getStorageProvider, parseStorageProviderKind } from "@/lib/storage";
import { HostedStorageProvider } from "@/lib/storage/providers/hosted";
import { parseHybridCloudinaryFolders } from "@/lib/storage/providers/hybrid";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";
import { db } from "@/server/db";
import { dokumenFiles } from "@/server/db/schema";
import {
  canUploadToFolder,
  getUserDivisiId,
  resolveFolderPermission,
} from "@/server/lib/dokumen-acl";
import {
  matchesMagicBytes,
  resolveDokumenFileType,
  signUploadClaim,
  verifyUploadClaim,
} from "@/server/lib/dokumen-upload";

export const runtime = "nodejs";

const ROOT_FOLDER = "dokumen-repo";

const presignSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  size: z.number().int().positive(),
  folderId: z.string().min(1).nullable(),
});

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function storageFolder(folderId: string | null) {
  return `${ROOT_FOLDER}/${folderId ?? "root"}`;
}

/** Mengembalikan pesan penolakan, atau null jika boleh upload. */
async function checkUploadPermission(userId: string, folderId: string | null) {
  const access = await getCurrentUserAccess();
  const isSuperAdmin = access?.isSuperAdmin === true;
  if (!isSuperAdmin && !access?.capabilities.includes("dokumen:view")) return "Forbidden";

  const manageAll = isSuperAdmin || access?.capabilities.includes("dokumen:manage_all") === true;
  if (manageAll) return null;

  if (!folderId) {
    return access?.capabilities.includes("dokumen:create_root")
      ? null
      : "Anda tidak memiliki izin upload di folder utama.";
  }

  const permission = await resolveFolderPermission({
    userId,
    userDivisiId: await getUserDivisiId(userId),
    manageAll,
    folderId,
  });
  return canUploadToFolder(permission) ? null : "Anda tidak memiliki izin upload ke folder ini.";
}

async function insertFile(values: typeof dokumenFiles.$inferInsert) {
  const [created] = await db.insert(dokumenFiles).values(values).returning({ id: dokumenFiles.id });
  return NextResponse.json({ ok: true, fileId: created?.id });
}

/** Langkah 1 direct upload: cek izin folder lalu keluarkan tiket Hostinger. */
async function handlePresign(userId: string, body: unknown) {
  const parsed = presignSchema.safeParse(body);
  if (!parsed.success) return fail("Payload tidak valid.", 400);
  const { fileName, size, folderId } = parsed.data;

  const denied = await checkUploadPermission(userId, folderId);
  if (denied) return fail(denied, 403);

  const type = resolveDokumenFileType(fileName);
  if (!type) return fail("Tipe file tidak didukung.", 400);
  const sizeError = repositorySizeError(size);
  if (sizeError) return fail(sizeError, 413);

  const kind = parseStorageProviderKind();
  const toHosted =
    kind === "hosted" ||
    (kind === "hybrid" && !new Set(parseHybridCloudinaryFolders()).has(ROOT_FOLDER));
  if (!toHosted || !env.HOSTED_STORAGE_BASE_URL || !env.HOSTED_STORAGE_SECRET) {
    if (size > REPOSITORY_SERVER_FALLBACK_BYTES && process.env.NODE_ENV === "production") {
      return fail("Upload file besar memerlukan direct upload Hostinger yang aktif.", 503);
    }
    return NextResponse.json({ ok: true, mode: "server" });
  }

  const ticket = new HostedStorageProvider().createDirectUploadTicket({
    fileName,
    folder: storageFolder(folderId),
    maxBytes: size,
    ttlSeconds: REPOSITORY_TICKET_TTL_SECONDS,
  });
  const token = signUploadClaim({
    key: ticket.key,
    folderId,
    userId,
    name: fileName,
    mimeType: type.mime,
    size,
    exp: Math.floor(Date.now() / 1000) + REPOSITORY_CLAIM_TTL_SECONDS,
  });

  return NextResponse.json({
    ok: true,
    mode: "direct",
    ticket: { ...ticket, contentType: type.mime, token },
  });
}

/** Langkah 2 direct upload: catat file yang sudah sampai di storage. */
async function handleComplete(userId: string, token: string) {
  const claim = verifyUploadClaim(token);
  if (!claim || claim.userId !== userId || repositorySizeError(claim.size)) return fail("Tiket upload tidak valid.", 403);

  const denied = await checkUploadPermission(userId, claim.folderId);
  if (denied) return fail(denied, 403);

  const [existing] = await db
    .select({ id: dokumenFiles.id })
    .from(dokumenFiles)
    .where(eq(dokumenFiles.storageKey, claim.key))
    .limit(1);
  if (existing) return NextResponse.json({ ok: true, fileId: existing.id });

  return insertFile({
    folderId: claim.folderId,
    name: claim.name,
    storageKey: claim.key,
    mimeType: claim.mimeType,
    sizeBytes: claim.size,
    uploadedBy: userId,
  });
}

/** Upload lewat server: storage lokal/Cloudinary dan fallback file kecil. */
async function handleMultipart(userId: string, formData: FormData) {
  const rawFolderId = formData.get("folderId");
  const folderId = typeof rawFolderId === "string" && rawFolderId.trim() ? rawFolderId.trim() : null;

  const denied = await checkUploadPermission(userId, folderId);
  if (denied) return fail(denied, 403);

  const file = formData.get("file");
  if (!(file instanceof File)) return fail("File tidak ditemukan dalam request.", 400);
  if (file.name.length > 255) return fail("Nama file maksimal 255 karakter.", 400);

  const sizeError = repositorySizeError(file.size);
  if (sizeError) return fail(sizeError, 413);
  if (process.env.NODE_ENV === "production" && file.size > REPOSITORY_SERVER_FALLBACK_BYTES) {
    return fail("Gunakan direct upload Hostinger untuk file di atas 3 MB.", 413);
  }

  const type = resolveDokumenFileType(file.name);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!type || !matchesMagicBytes(bytes, file.name)) {
    return fail("Tipe file tidak didukung atau isinya tidak sesuai ekstensi.", 400);
  }

  const uploaded = await getStorageProvider().upload({
    body: bytes,
    fileName: file.name,
    contentType: type.mime,
    folder: storageFolder(folderId),
  });

  return insertFile({
    folderId,
    name: file.name,
    storageKey: uploaded.key,
    mimeType: type.mime,
    sizeBytes: file.size,
    uploadedBy: userId,
  });
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return fail("Unauthorized", 401);
    const userId = session.user.id;

    const isJson = request.headers.get("content-type")?.includes("application/json");
    const body = isJson ? await request.json().catch(() => null) : null;
    if (typeof body?.token === "string") return await handleComplete(userId, body.token);

    try {
      enforceUploadRateLimit(userId);
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Terlalu banyak upload.", 429);
    }

    return isJson
      ? await handlePresign(userId, body)
      : await handleMultipart(userId, await request.formData());
  } catch (error) {
    console.error("[api/dokumen/upload]", error);
    return fail("Gagal mengunggah file ke repository.", 500);
  }
}
