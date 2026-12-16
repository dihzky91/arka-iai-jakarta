import "server-only";

import { and, eq, ne, or, sql } from "drizzle-orm";
import { env } from "@/lib/env";
import { sanitizePathSegment } from "@/lib/storage/utils";
import type { getCurrentUserAccess } from "@/server/actions/auth";
import { cutiApprovalSteps, pengajuanCuti } from "@/server/db/schema";

type CutiAccess = Awaited<ReturnType<typeof getCurrentUserAccess>>;

export const CUTI_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const CUTI_ATTACHMENT_MIME_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

export function canApproveCuti(access: CutiAccess) {
  return Boolean(access?.isSuperAdmin || access?.capabilities.includes("cuti:approve"));
}

export function canViewAllCuti(access: CutiAccess) {
  return canApproveCuti(access) || Boolean(access?.capabilities.includes("saldo_cuti:view_all"));
}

export function pendingCutiForApprover(userId: string, canApprove: boolean) {
  const assigned = sql<boolean>`EXISTS (
    SELECT 1 FROM ${cutiApprovalSteps}
    WHERE ${cutiApprovalSteps.pengajuanCutiId} = ${pengajuanCuti.id}
      AND ${cutiApprovalSteps.approverId} = ${userId}
      AND ${cutiApprovalSteps.status} = 'menunggu'
      AND ${cutiApprovalSteps.stepOrder} = ${pengajuanCuti.currentStep}
  )`;
  const withoutSteps = sql<boolean>`NOT EXISTS (
    SELECT 1 FROM ${cutiApprovalSteps}
    WHERE ${cutiApprovalSteps.pengajuanCutiId} = ${pengajuanCuti.id}
  )`;

  return and(
    eq(pengajuanCuti.status, "diajukan"),
    ne(pengajuanCuti.userId, userId),
    canApprove ? or(assigned, withoutSteps) : assigned,
  )!;
}

// A CC is a document reader, not a reviewer or attachment reader.
export function cutiCcForUser(userId: string) {
  return and(
    ne(pengajuanCuti.status, "draft"),
    sql<boolean>`${pengajuanCuti.ccUserIds} @> ${JSON.stringify([userId])}::jsonb`,
  )!;
}

export function cutiAttachmentVisibleTo(userId: string, access: CutiAccess) {
  if (canViewAllCuti(access)) return undefined;
  return or(eq(pengajuanCuti.userId, userId), pendingCutiForApprover(userId, false));
}

export function cutiVisibleTo(userId: string, access: CutiAccess) {
  if (canViewAllCuti(access)) return undefined;
  return or(cutiAttachmentVisibleTo(userId, access), cutiCcForUser(userId));
}

export function cutiAttachmentFolder(userId: string) {
  return sanitizePathSegment(`cuti-lampiran/${userId}`);
}

export function getCutiAttachmentFolderIndex(segments: string[]) {
  const prefix = sanitizePathSegment(env.STORAGE_ENV_PREFIX).split("/").filter(Boolean);
  if (prefix.every((part, index) => part.toLowerCase() === segments[index]?.toLowerCase()) &&
    segments[prefix.length]?.toLowerCase() === "cuti-lampiran") {
    return prefix.length;
  }
  return segments.slice(0, 2).findIndex((segment) => segment.toLowerCase() === "cuti-lampiran");
}

export function isOwnCutiAttachmentUrl(url: string, userId: string) {
  const prefix = "/api/files/";
  if (!url.startsWith(prefix)) return false;
  const segments = url.slice(prefix.length).split("/");
  const objectSegments = segments[0] === "hosted" ? segments.slice(1) : segments;
  const folderIndex = getCutiAttachmentFolderIndex(objectSegments);
  if (folderIndex < 0 || objectSegments.length !== folderIndex + 3) return false;
  if (folderIndex > 0 && objectSegments.slice(0, folderIndex).join("/") !== sanitizePathSegment(env.STORAGE_ENV_PREFIX)) {
    return false;
  }
  const [folder, owner, fileName] = objectSegments.slice(folderIndex);
  return `${folder}/${owner}` === cutiAttachmentFolder(userId) &&
    Boolean(fileName && /^[\w.-]+$/.test(fileName) && fileName !== "." && fileName !== "..");
}
