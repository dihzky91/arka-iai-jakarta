import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { dokumenFiles, dokumenFolderAccess, users } from "@/server/db/schema";

import {
  canReadFolder,
  pickHighestPermission,
  type DokumenPermission,
} from "@/lib/dokumen-permissions";

export * from "@/lib/dokumen-permissions";

export async function getUserDivisiId(userId: string): Promise<string | null> {
  const [row] = await db
    .select({ divisiId: users.divisiId })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.divisiId != null ? String(row.divisiId) : null;
}

/**
 * Mengambil rantai folder dari folderId ke root menggunakan 1 query WITH RECURSIVE CTE.
 */
export async function getFolderAncestorChain(
  folderId: string,
): Promise<Array<{ id: string; parentId: string | null; name: string; isPublicRead: boolean; createdBy: string | null }>> {
  const result = await db.execute<{
    id: string;
    parent_id: string | null;
    name: string;
    is_public_read: boolean;
    created_by: string | null;
    depth: number;
  }>(sql`
    WITH RECURSIVE ancestors AS (
      SELECT id, parent_id, name, is_public_read, created_by, 0 AS depth
      FROM dokumen_folders
      WHERE id = ${folderId}
      UNION ALL
      SELECT f.id, f.parent_id, f.name, f.is_public_read, f.created_by, a.depth + 1
      FROM dokumen_folders f
      INNER JOIN ancestors a ON f.id = a.parent_id
      WHERE a.depth < 25
    )
    SELECT id, parent_id, name, is_public_read, created_by, depth
    FROM ancestors
    ORDER BY depth DESC
  `);

  return result.rows.map((r) => ({
    id: r.id,
    parentId: r.parent_id,
    name: r.name,
    isPublicRead: Boolean(r.is_public_read),
    createdBy: r.created_by,
  }));
}

/**
 * Evaluasi izin efektif user terhadap sebuah folder (memperhitungkan inheritance dari parent folder).
 */
export async function resolveFolderPermission(params: {
  userId: string;
  userDivisiId: string | null;
  manageAll: boolean;
  folderId: string;
}): Promise<DokumenPermission> {
  if (params.manageAll) return "full_access";

  const chain = await getFolderAncestorChain(params.folderId);
  if (chain.length === 0) return "none";

  // Jika user adalah pembuat salah satu ancestor / folder itu sendiri -> full_access
  if (chain.some((f) => f.createdBy === params.userId)) {
    return "full_access";
  }

  const collected: DokumenPermission[] = [];
  if (chain.some((f) => f.isPublicRead)) {
    collected.push("read_only");
  }

  const folderIds = chain.map((f) => f.id);
  const rules = await db
    .select({
      targetType: dokumenFolderAccess.targetType,
      targetId: dokumenFolderAccess.targetId,
      permission: dokumenFolderAccess.permission,
    })
    .from(dokumenFolderAccess)
    .where(inArray(dokumenFolderAccess.folderId, folderIds));

  for (const rule of rules) {
    const matchesUser = rule.targetType === "user" && rule.targetId === params.userId;
    const matchesDivisi =
      rule.targetType === "divisi" &&
      params.userDivisiId !== null &&
      rule.targetId === params.userDivisiId;

    if (matchesUser || matchesDivisi) {
      collected.push(rule.permission as DokumenPermission);
    }
  }

  return pickHighestPermission(collected);
}

/**
 * Izin baca file fisik repository berdasarkan storage key.
 * Key tanpa record di database selalu ditolak.
 */
export async function canReadDokumenStorageKey(params: {
  userId: string;
  manageAll: boolean;
  storageKey: string;
}): Promise<boolean> {
  const [file] = await db
    .select({ folderId: dokumenFiles.folderId })
    .from(dokumenFiles)
    .where(eq(dokumenFiles.storageKey, params.storageKey))
    .limit(1);
  if (!file) return false;

  // File di folder utama terbaca oleh semua pemegang dokumen:view.
  if (params.manageAll || !file.folderId) return true;

  const permission = await resolveFolderPermission({
    userId: params.userId,
    userDivisiId: await getUserDivisiId(params.userId),
    manageAll: false,
    folderId: file.folderId,
  });
  return canReadFolder(permission);
}
