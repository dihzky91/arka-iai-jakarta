import { stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import type { Capability } from "@/lib/rbac/capabilities";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";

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

  // Tolak segment kosong atau yang berisi traversal eksplisit.
  for (const segment of segments) {
    if (!segment) return null;
    if (segment === "." || segment === "..") return null;
    if (segment.includes("\0")) return null;
  }

  const baseDir = resolveBaseDir();
  const decoded = segments.map((segment) => decodeURIComponent(segment));
  const candidate = path.resolve(baseDir, ...decoded);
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
  const folder = prefix && segments[0] === prefix ? segments[1] : segments[0];
  if (!folder) return null;
  return FOLDER_CAPABILITIES[folder] ?? null;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await context.params;
  const safePath = resolveSafePath(segments);
  if (!safePath) {
    return NextResponse.json(
      { error: "Bad request" },
      { status: 400 },
    );
  }

  const isPublicAsset = isPublicSystemIdentityAsset(segments, safePath);
  if (!isPublicAsset) {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const requiredCapabilities = getRequiredFolderCapabilities(segments);
    if (requiredCapabilities) {
      const access = await getCurrentUserAccess();
      const allowed =
        access?.isSuperAdmin === true ||
        requiredCapabilities.some((cap) => access?.capabilities.includes(cap));
      if (!allowed) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }
  }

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
  const fileName = path.basename(safePath);

  // Gunakan stream agar tidak load file besar ke memori.
  const nodeStream = createReadStream(safePath);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream;

  // Inline untuk mime yang aman dipreview di browser, attachment untuk lainnya.
  const safePreview =
    contentType.startsWith("image/") || contentType === "application/pdf";
  const dispositionType = safePreview ? "inline" : "attachment";

  // Cegah caching publik — file sensitif.
  const headers = new Headers({
    "Content-Type": contentType,
    "Content-Length": String(stats.size),
    "Content-Disposition": `${dispositionType}; filename="${encodeURIComponent(fileName)}"`,
    "Cache-Control": isPublicAsset ? "public, max-age=3600" : "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });

  // Hint ke ESLint bahwa request memang sengaja tidak dipakai (tanda tangan handler Next.js).
  void request;

  return new Response(webStream, {
    status: 200,
    headers,
  });
}
