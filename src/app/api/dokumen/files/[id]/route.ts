import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { cloudinary } from "@/lib/cloudinary";
import { parseStorageProviderKind } from "@/lib/storage";
import { sanitizeDownloadFileName } from "@/lib/storage/file-url";
import { isHostedKey } from "@/lib/storage/hosted-signing";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";
import { db } from "@/server/db";
import { dokumenFiles } from "@/server/db/schema";
import { canReadDokumenStorageKey } from "@/server/lib/dokumen-acl";
import { fileExtension } from "@/server/lib/dokumen-upload";

export const runtime = "nodejs";

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

/** Preview (inline) atau unduh (?download=1) file repository setelah cek akses folder. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return fail("Unauthorized", 401);
  const access = await getCurrentUserAccess();
  const isSuperAdmin = access?.isSuperAdmin === true;
  if (!isSuperAdmin && !access?.capabilities.includes("dokumen:view")) {
    return fail("Forbidden", 403);
  }

  const { id } = await context.params;
  const [file] = await db.select().from(dokumenFiles).where(eq(dokumenFiles.id, id)).limit(1);
  if (!file) return fail("File tidak ditemukan.", 404);

  const allowed = await canReadDokumenStorageKey({
    userId: session.user.id,
    manageAll: isSuperAdmin || access?.capabilities.includes("dokumen:manage_all") === true,
    storageKey: file.storageKey,
  });
  if (!allowed) return fail("Forbidden", 403);

  const download = request.nextUrl.searchParams.get("download") === "1";
  const extension = fileExtension(file.storageKey);
  // Nama hasil rename bisa kehilangan ekstensi; pakai ekstensi file asli.
  const fileName = sanitizeDownloadFileName(
    fileExtension(file.name) || !extension ? file.name : `${file.name}${extension}`,
  );

  if (isHostedKey(file.storageKey) || parseStorageProviderKind() === "local") {
    const target = new URL(`/api/files/${file.storageKey}`, request.url);
    target.searchParams.set("filename", fileName);
    if (download) target.searchParams.set("download", "1");
    return NextResponse.redirect(target, 302);
  }

  // Cloudinary: diteruskan lewat server agar URL publiknya tidak sampai ke browser.
  const isImage = file.mimeType.startsWith("image/");
  const isPdf = file.mimeType === "application/pdf";
  const url = cloudinary.url(file.storageKey, {
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    secure: true,
    resource_type: isImage || isPdf ? "image" : "raw",
    format: isPdf ? "pdf" : isImage ? file.mimeType.split("/")[1]?.replace("jpeg", "jpg") : undefined,
  });
  const upstream = await fetch(url);
  if (!upstream.ok || !upstream.body) {
    console.error("[api/dokumen/files] Cloudinary", upstream.status, file.storageKey);
    return fail("File tidak dapat diambil dari storage.", 502);
  }

  const inline = !download && (isImage || isPdf);
  return new Response(upstream.body, {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
