/** Validasi tipe file repository dan tiket untuk direct upload. */
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0];
const OOXML = "application/vnd.openxmlformats-officedocument";

// Tipe ditentukan dari ekstensi, bukan dari MIME yang dikirim browser.
// SVG dan HTML sengaja tidak ada karena bisa memuat script.
const FILE_TYPES: Record<string, { mime: string; magic?: number[] }> = {
  ".pdf": { mime: "application/pdf", magic: [0x25, 0x50, 0x44, 0x46] },
  ".doc": { mime: "application/msword", magic: OLE },
  ".docx": { mime: `${OOXML}.wordprocessingml.document`, magic: ZIP },
  ".xls": { mime: "application/vnd.ms-excel", magic: OLE },
  ".xlsx": { mime: `${OOXML}.spreadsheetml.sheet`, magic: ZIP },
  ".ppt": { mime: "application/vnd.ms-powerpoint", magic: OLE },
  ".pptx": { mime: `${OOXML}.presentationml.presentation`, magic: ZIP },
  ".png": { mime: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  ".jpg": { mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  ".jpeg": { mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  ".webp": { mime: "image/webp", magic: [0x52, 0x49, 0x46, 0x46] },
  ".zip": { mime: "application/zip", magic: ZIP },
  ".txt": { mime: "text/plain" },
  ".csv": { mime: "text/csv" },
};

export function fileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : "";
}

export function resolveDokumenFileType(fileName: string) {
  return FILE_TYPES[fileExtension(fileName)] ?? null;
}

export function matchesMagicBytes(bytes: Buffer, fileName: string): boolean {
  const type = resolveDokumenFileType(fileName);
  if (!type) return false;
  return !type.magic || type.magic.every((value, index) => bytes[index] === value);
}

export interface UploadClaim {
  key: string;
  folderId: string | null;
  userId: string;
  name: string;
  mimeType: string;
  size: number;
  exp: number;
}

function sign(payload: string): string {
  return createHmac("sha256", env.BETTER_AUTH_SECRET || "arka-dev-fallback-secret-key")
    .update(`dokumen-upload\n${payload}`)
    .digest("base64url");
}

export function signUploadClaim(claim: UploadClaim): string {
  const payload = Buffer.from(JSON.stringify(claim)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyUploadClaim(token: string): UploadClaim | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  const claim = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as UploadClaim;
  return claim.exp >= Math.floor(Date.now() / 1000) ? claim : null;
}
