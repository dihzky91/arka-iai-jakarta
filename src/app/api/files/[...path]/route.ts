import { stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse, type NextRequest } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { env } from "@/lib/env";
import type { Capability } from "@/lib/rbac/capabilities";
import {
  buildHostedSignedDownloadUrl,
  sanitizeHostedObjectKey,
} from "@/lib/storage/hosted-signing";
import {
  sanitizeDownloadFileName,
  stripTimestampPrefix,
} from "@/lib/storage/file-url";
import { userHasExplicitCapability } from "@/server/lib/user-capabilities";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";
import { getGlobalAccess, getProjectRole } from "@/server/actions/_project-shared";
import { db } from "@/server/db";
import { absenceReports, pengajuanCuti } from "@/server/db/schema";
import { cutiAttachmentFolder, cutiAttachmentVisibleTo, getCutiAttachmentFolderIndex } from "@/server/lib/cuti-access";
import { canReadDokumenStorageKey } from "@/server/lib/dokumen-acl";

export const runtime = "nodejs";

// Mime type ringan tanpa dependency tambahan.
const MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".doc": "application/msword",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain; charset=utf-8",
};

const PUBLIC_SYSTEM_IDENTITY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".svg",
  ".ico",
]);

function resolveBaseDir() {
  // Turbopack NFT tidak bisa statically analyze path.resolve dengan env dinamis;
  // tandai ignore agar trace tidak ikut menyertakan seluruh project.
  return path.resolve(
    /* turbopackIgnore: true */ process.cwd(),
    env.STORAGE_LOCAL_DIR,
  );
}

// Pastikan target tetap berada di dalam baseDir (anti path traversal).
function resolveSafePath(segments: string[]): string | null {
  if (!segments.length) return null;

  for (const segment of segments) {
    if (!segment || /[\\/:\0]/.test(segment)) return null;
    if (segment === "." || segment === "..") return null;
    if (process.platform === "win32" && /[. ]$/.test(segment)) return null;
  }

  const baseDir = resolveBaseDir();
  const candidate = path.resolve(baseDir, ...segments);
  const baseWithSep = baseDir.endsWith(path.sep) ? baseDir : baseDir + path.sep;
  if (candidate !== baseDir && !candidate.startsWith(baseWithSep)) {
    return null;
  }
  return candidate;
}

function isPublicSystemIdentityAsset(segments: string[], safePath: string) {
  const prefix = env.STORAGE_ENV_PREFIX;
  const isSystemIdentityPath = prefix
    ? segments[0] === prefix && segments[1] === "system-identity"
    : segments[0] === "system-identity";

  if (!isSystemIdentityPath) return false;

  return PUBLIC_SYSTEM_IDENTITY_EXTENSIONS.has(
    path.extname(safePath).toLowerCase(),
  );
}

const FOLDER_CAPABILITIES: Record<string, Capability[]> = {
  announcements: ["announcement:view", "announcement:create", "announcement:manage"],
  honorarium: ["keuangan:view", "keuangan:process", "keuangan:pay"],
  projects: ["projects:view"],
  "surat-keluar": ["surat_keluar:view"],
  "surat-masuk": ["surat_masuk:view"],
  "system-tests": ["pengaturan:view", "pengaturan:manage"],
  "system-identity": ["pengaturan:view", "pengaturan:manage"],
  tft: ["tft:view", "tft:manage"],
};

function getRequiredFolderCapabilities(segments: string[]): Capability[] | null {
  const prefix = env.STORAGE_ENV_PREFIX;
  const candidate = prefix && segments[0] === prefix ? segments[1] : segments[0];
  const candidateCaps = candidate ? FOLDER_CAPABILITIES[candidate] : undefined;
  if (candidateCaps) {
    return candidateCaps;
  }
  const fallbackCaps = segments[1] ? FOLDER_CAPABILITIES[segments[1]] : undefined;
  if (fallbackCaps) {
    return fallbackCaps;
  }
  return null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractProjectIdFromSegments(segments: string[]): string | null {
  const prefix = env.STORAGE_ENV_PREFIX;
  if (prefix && segments[0] === prefix && segments[1] === "projects") {
    return segments[2] ?? null;
  }
  if (segments[0] === "projects") {
    return segments[1] ?? null;
  }
  if (segments[1] === "projects") {
    return segments[2] ?? null;
  }
  return null;
}

async function authorizeFileAccess(
  segments: string[],
  isPublicAsset: boolean,
  hosted = false,
): Promise<NextResponse | null> {
  const cutiFolderIndex = getCutiAttachmentFolderIndex(segments);
  if (isPublicAsset && cutiFolderIndex === -1) return null;

  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (cutiFolderIndex !== -1) {
    const owner = segments[cutiFolderIndex + 1];
    if (!owner || segments.length !== cutiFolderIndex + 3) {
      return NextResponse.json({ error: "Bad request" }, { status: 400 });
    }

    const evidenceKey = `/api/files/${[...(hosted ? ["hosted"] : []), ...segments].join("/")}`;
    const [absence] = await db.select({userId:absenceReports.userId}).from(absenceReports).where(eq(absenceReports.evidenceUrl,evidenceKey)).limit(1);
    if(absence) {
      const allowed = absence.userId === session.user.id || await userHasExplicitCapability(session.user.id,"absensi:absence_review");
      return allowed ? null : NextResponse.json({error:"Forbidden"},{status:403});
    }
    const access = await getCurrentUserAccess();
    const canView = access?.isSuperAdmin || access?.capabilities.includes("cuti:view");
    const canCreate = access?.capabilities.includes("cuti:create");
    if ((canView || canCreate) && `cuti-lampiran/${owner}` === cutiAttachmentFolder(session.user.id)) {
      return null;
    }

    if (canView) {
      const key = [...(hosted ? ["hosted"] : []), ...segments].join("/");
      const attachmentUrls = [...new Set([
        `/api/files/${key}`,
        `${env.STORAGE_PUBLIC_BASE_URL.replace(/\/$/, "")}/${key}`,
      ])];
      const [request] = await db
        .select({ id: pengajuanCuti.id })
        .from(pengajuanCuti)
        .where(and(
          eq(pengajuanCuti.userId, owner),
          inArray(pengajuanCuti.lampiranUrl, attachmentUrls),
          cutiAttachmentVisibleTo(session.user.id, access),
        ))
        .limit(1);
      if (request) return null;
    }

    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Repository dokumen: izin mengikuti akses folder, bukan hanya capability.
  // Dicek case-insensitive karena filesystem lokal (Windows) tidak membedakan huruf.
  if (segments.slice(0, 2).some((s) => s.toLowerCase() === "dokumen-repo")) {
    const access = await getCurrentUserAccess();
    const isSuperAdmin = access?.isSuperAdmin === true;
    const allowed =
      (isSuperAdmin || access?.capabilities.includes("dokumen:view") === true) &&
      (await canReadDokumenStorageKey({
        userId: session.user.id,
        manageAll: isSuperAdmin || access?.capabilities.includes("dokumen:manage_all") === true,
        storageKey: [...(hosted ? ["hosted"] : []), ...segments].join("/"),
      }));
    return allowed ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const requiredCapabilities = getRequiredFolderCapabilities(segments);
  const access = requiredCapabilities ? await getCurrentUserAccess() : null;

  if (requiredCapabilities) {
    const allowed =
      access?.isSuperAdmin === true ||
      requiredCapabilities.some((cap) => access?.capabilities.includes(cap));
    if (!allowed) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  // Perketat keamanan file project: hanya anggota project tersebut atau admin/superadmin
  const projectId = extractProjectIdFromSegments(segments);
  if (projectId !== null) {
    if (!UUID_PATTERN.test(projectId)) {
      return NextResponse.json({ error: "Bad request" }, { status: 400 });
    }
    if (access?.isSuperAdmin !== true) {
      const globalAccess = await getGlobalAccess(session.user.id);
      if (!globalAccess.isAdmin) {
        const projectRole = await getProjectRole(projectId, session.user.id);
        // Kebijakan PO: pemegang projects:view boleh membaca berkas project (hanya baca; route ini GET).
        const canReadAllProjects = access?.capabilities.includes("projects:view") === true;
        if (!projectRole && !canReadAllProjects) {
          return NextResponse.json(
            { error: "Forbidden: Anda tidak memiliki akses ke proyek ini." },
            { status: 403 },
          );
        }
      }
    }
  }

  return null;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await context.params;
  if (!segments.length) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }

  // Cabang khusus Hostinger Hosted Storage: /api/files/hosted/<objectKey>
  // Setelah lolos autentikasi & RBAC, redirect 302 ke HMAC Signed URL berumur pendek
  // agar download/preview langsung dari Hostinger (bebas limit 4.5 MB Vercel).
  if (segments[0] === "hosted") {
    const rawHostedSegments = segments.slice(1);
    let decodedSegments: string[];
    try {
      decodedSegments = rawHostedSegments.map((segment) => decodeURIComponent(segment));
    } catch {
      return NextResponse.json({ error: "Bad request" }, { status: 400 });
    }

    const objectKey = sanitizeHostedObjectKey(decodedSegments.join("/"));
    if (!objectKey) {
      return NextResponse.json({ error: "Bad request" }, { status: 400 });
    }

    const normalizedSegments = objectKey.split("/");
    const isPublicAsset = isPublicSystemIdentityAsset(normalizedSegments, objectKey);
    const authError = await authorizeFileAccess(normalizedSegments, isPublicAsset, true);
    if (authError) return authError;

    if (!env.HOSTED_STORAGE_BASE_URL || !env.HOSTED_STORAGE_SECRET) {
      return NextResponse.json(
        { error: "Hosted storage belum dikonfigurasi pada server." },
        { status: 503 },
      );
    }

    const downloadParam = request.nextUrl.searchParams.get("download");
    const forceDownload = downloadParam === "1" || downloadParam === "true";
    const requestedFileName = request.nextUrl.searchParams.get("filename")?.trim() || undefined;

    const signedUrl = buildHostedSignedDownloadUrl({
      baseUrl: env.HOSTED_STORAGE_BASE_URL,
      secret: env.HOSTED_STORAGE_SECRET,
      objectKey,
      ttlSeconds: env.HOSTED_STORAGE_SIGN_TTL_SECONDS,
      download: forceDownload,
      fileName: requestedFileName,
    });

    return NextResponse.redirect(signedUrl, {
      status: 302,
      headers: {
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  }

  let decodedSegments: string[];
  try {
    decodedSegments = segments.map((segment) => decodeURIComponent(segment));
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const safePath = resolveSafePath(decodedSegments);
  if (!safePath) {
    return NextResponse.json(
      { error: "Bad request" },
      { status: 400 },
    );
  }

  const isPublicAsset = isPublicSystemIdentityAsset(decodedSegments, safePath);
  const authError = await authorizeFileAccess(decodedSegments, isPublicAsset);
  if (authError) return authError;

  let stats;
  try {
    stats = await stat(safePath);
  } catch {
    return NextResponse.json(
      { error: "File tidak ditemukan." },
      { status: 404 },
    );
  }

  if (!stats.isFile()) {
    return NextResponse.json(
      { error: "Bukan berkas yang valid." },
      { status: 404 },
    );
  }

  const ext = path.extname(safePath).toLowerCase();
  const contentType = MIME_BY_EXT[ext] ?? "application/octet-stream";
  const rawFileName = path.basename(safePath);
  const downloadParam = request.nextUrl.searchParams.get("download");
  const forceDownload = downloadParam === "1" || downloadParam === "true";
  const requestedFileName = request.nextUrl.searchParams.get("filename")?.trim();
  const cleanFileName = sanitizeDownloadFileName(
    requestedFileName || stripTimestampPrefix(rawFileName),
  );

  // Gunakan stream agar tidak load file besar ke memori.
  const nodeStream = createReadStream(safePath);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream;

  // Inline untuk mime yang aman dipreview di browser (kecuali diminta download=1).
  const safePreview =
    !forceDownload &&
    // SVG bisa memuat script, jadi tidak pernah dibuka inline (tag <img> tetap bisa memakainya).
    contentType !== "image/svg+xml" &&
    (contentType.startsWith("image/") || contentType === "application/pdf");
  const dispositionType = safePreview ? "inline" : "attachment";

  // Cegah caching publik — file sensitif.
  const headers = new Headers({
    "Content-Type": contentType,
    "Content-Length": String(stats.size),
    "Content-Disposition": `${dispositionType}; filename="${encodeURIComponent(cleanFileName)}"`,
    "Cache-Control": isPublicAsset ? "public, max-age=3600" : "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });

  return new Response(webStream, {
    status: 200,
    headers,
  });
}

