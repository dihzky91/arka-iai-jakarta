"use server";

import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStorageProvider } from "@/lib/storage";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";
import { db } from "@/server/db";
import {
  divisi,
  dokumenFavorites,
  dokumenFiles,
  dokumenFolderAccess,
  dokumenFolders,
  users,
} from "@/server/db/schema";
import {
  canManageFolderAccess,
  canOpenFolder,
  canOrganizeFolder,
  canReadFolder,
  computeFolderPermissions,
  getUserDivisiId,
  resolveFolderPermission,
  type AssignableDokumenPermission,
  type DokumenPermission,
} from "@/server/lib/dokumen-acl";

export interface FolderItemDTO {
  id: string;
  parentId: string | null;
  name: string;
  isPublicRead: boolean;
  createdBy: string | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  subfolderCount: number;
  fileCount: number;
  isFavorite: boolean;
  permission: DokumenPermission;
}

export interface FileItemDTO {
  id: string;
  folderId: string | null;
  name: string;
  fileUrl: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string | null;
  uploadedByName: string;
  createdAt: string;
  updatedAt: string;
  isFavorite: boolean;
  permission: DokumenPermission;
}

export interface AccessRuleDTO {
  id: string;
  targetType: "divisi" | "user";
  targetId: string;
  targetLabel: string;
  permission: AssignableDokumenPermission;
}

export interface DirectoryPayload {
  currentFolder: {
    id: string;
    name: string;
    isPublicRead: boolean;
    createdByName: string;
    createdAt: string;
    permission: DokumenPermission;
    accessRules: AccessRuleDTO[];
  } | null;
  breadcrumbs: Array<{ id: string; name: string; canOpen: boolean }>;
  hasMore: boolean;
  folders: FolderItemDTO[];
  files: FileItemDTO[];
  canCreateRoot: boolean;
  manageAll: boolean;
}

const PAGE_SIZE = 100;

async function requireDokumenUser() {
  const session = await getSession();
  if (!session) throw new Error("Unauthorized");
  const access = await getCurrentUserAccess();
  const canView =
    access?.isSuperAdmin === true || access?.capabilities.includes("dokumen:view");
  if (!canView) throw new Error("Anda tidak memiliki akses ke Repository Dokumen.");
  const manageAll =
    access?.isSuperAdmin === true || access?.capabilities.includes("dokumen:manage_all") === true;
  const canCreateRoot =
    manageAll || access?.capabilities.includes("dokumen:create_root") === true;
  const userDivisiId = await getUserDivisiId(session.user.id);
  return {
    userId: session.user.id,
    userDivisiId,
    manageAll,
    canCreateRoot,
  };
}

/**
 * Mengambil isi folder, favorites, "dibagikan ke saya", atau hasil pencarian.
 * Izin seluruh folder dihitung sekali, sehingga filter terjadi sebelum pemotongan halaman.
 */
export async function getDokumenDirectory(params: {
  folderId?: string | null;
  mode?: "browse" | "favorites" | "shared";
  search?: string;
  limit?: number;
}): Promise<DirectoryPayload> {
  const ctx = await requireDokumenUser();
  const search = params.search?.trim() ?? "";
  const mode = params.mode ?? "browse";
  const limit = Math.min(Math.max(Math.trunc(params.limit ?? PAGE_SIZE) || PAGE_SIZE, 1), 2000);
  const folderId = !search && mode === "browse" ? (params.folderId ?? null) : null;

  const ruleTargets = [
    and(eq(dokumenFolderAccess.targetType, "user"), eq(dokumenFolderAccess.targetId, ctx.userId)),
  ];
  if (ctx.userDivisiId) {
    ruleTargets.push(
      and(
        eq(dokumenFolderAccess.targetType, "divisi"),
        eq(dokumenFolderAccess.targetId, ctx.userDivisiId),
      ),
    );
  }

  const [allFolders, myRules, favRows] = await Promise.all([
    db
      .select({
        id: dokumenFolders.id,
        parentId: dokumenFolders.parentId,
        name: dokumenFolders.name,
        isPublicRead: dokumenFolders.isPublicRead,
        createdBy: dokumenFolders.createdBy,
        createdByName: users.namaLengkap,
        createdAt: dokumenFolders.createdAt,
        updatedAt: dokumenFolders.updatedAt,
      })
      .from(dokumenFolders)
      .leftJoin(users, eq(dokumenFolders.createdBy, users.id))
      .orderBy(asc(dokumenFolders.name)),
    db
      .select({
        folderId: dokumenFolderAccess.folderId,
        permission: dokumenFolderAccess.permission,
      })
      .from(dokumenFolderAccess)
      .where(or(...ruleTargets)),
    db
      .select({ itemType: dokumenFavorites.itemType, itemId: dokumenFavorites.itemId })
      .from(dokumenFavorites)
      .where(eq(dokumenFavorites.userId, ctx.userId)),
  ]);

  const permissions = computeFolderPermissions({
    folders: allFolders,
    rules: myRules,
    userId: ctx.userId,
    manageAll: ctx.manageAll,
  });
  const permissionOf = (id: string): DokumenPermission => permissions.get(id) ?? "none";

  const favFolderIds = new Set(favRows.filter((f) => f.itemType === "folder").map((f) => f.itemId));
  const favFileIds = new Set(favRows.filter((f) => f.itemType === "file").map((f) => f.itemId));
  const sharedIds = new Set(myRules.map((r) => r.folderId));

  let currentFolder: DirectoryPayload["currentFolder"] = null;
  const breadcrumbs: DirectoryPayload["breadcrumbs"] = [];

  if (folderId) {
    const byId = new Map(allFolders.map((f) => [f.id, f]));
    const current = byId.get(folderId);
    if (!current) throw new Error("Folder tidak ditemukan.");
    const permission = permissionOf(folderId);
    if (!canOpenFolder(permission)) {
      throw new Error("Anda tidak memiliki izin membuka folder ini.");
    }

    const visited = new Set<string>();
    let node: typeof current | undefined = current;
    while (node && !visited.has(node.id)) {
      visited.add(node.id);
      breadcrumbs.unshift({
        id: node.id,
        name: node.name,
        canOpen: canOpenFolder(permissionOf(node.id)),
      });
      node = node.parentId ? byId.get(node.parentId) : undefined;
    }

    currentFolder = {
      id: current.id,
      name: current.name,
      isPublicRead: current.isPublicRead,
      createdByName: current.createdByName ?? "Sistem",
      createdAt: current.createdAt.toISOString(),
      permission,
      // Pengunggah tanpa hak baca tidak perlu tahu siapa saja yang punya akses.
      accessRules: canReadFolder(permission) ? await getFolderAccessRulesInternal(folderId) : [],
    };
  }

  const needle = search.toLowerCase();
  const matchingFolders = allFolders.filter((f) => {
    if (!canOpenFolder(permissionOf(f.id))) return false;
    if (search) return f.name.toLowerCase().includes(needle);
    if (mode === "favorites") return favFolderIds.has(f.id);
    if (mode === "shared") return sharedIds.has(f.id) && f.createdBy !== ctx.userId;
    return f.parentId === folderId;
  });
  const pageFolders = matchingFolders.slice(0, limit);

  // File di folder utama terbaca oleh semua pemegang dokumen:view.
  const readableIds = allFolders
    .filter((f) => canReadFolder(permissionOf(f.id)))
    .map((f) => f.id);
  const readableFile = readableIds.length
    ? or(isNull(dokumenFiles.folderId), inArray(dokumenFiles.folderId, readableIds))
    : isNull(dokumenFiles.folderId);

  let fileWhere;
  if (search) {
    const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    fileWhere = and(ilike(dokumenFiles.name, pattern), readableFile);
  } else if (mode === "favorites") {
    fileWhere = favFileIds.size
      ? and(inArray(dokumenFiles.id, [...favFileIds]), readableFile)
      : sql`false`;
  } else if (mode === "shared") {
    fileWhere = sql`false`;
  } else if (folderId) {
    fileWhere = canReadFolder(permissionOf(folderId))
      ? eq(dokumenFiles.folderId, folderId)
      : sql`false`;
  } else {
    fileWhere = isNull(dokumenFiles.folderId);
  }

  const rawFiles = await db
    .select({
      id: dokumenFiles.id,
      folderId: dokumenFiles.folderId,
      name: dokumenFiles.name,
      mimeType: dokumenFiles.mimeType,
      sizeBytes: dokumenFiles.sizeBytes,
      uploadedBy: dokumenFiles.uploadedBy,
      uploadedByName: users.namaLengkap,
      createdAt: dokumenFiles.createdAt,
      updatedAt: dokumenFiles.updatedAt,
    })
    .from(dokumenFiles)
    .leftJoin(users, eq(dokumenFiles.uploadedBy, users.id))
    .where(fileWhere)
    .orderBy(desc(dokumenFiles.createdAt), asc(dokumenFiles.id))
    .limit(limit + 1);

  const countableIds = pageFolders
    .filter((f) => canReadFolder(permissionOf(f.id)))
    .map((f) => f.id);
  const fileCounts = countableIds.length
    ? await db
        .select({ folderId: dokumenFiles.folderId, count: sql<number>`count(*)::int` })
        .from(dokumenFiles)
        .where(inArray(dokumenFiles.folderId, countableIds))
        .groupBy(dokumenFiles.folderId)
    : [];
  const fileCountMap = new Map(fileCounts.map((r) => [r.folderId, r.count]));

  const folders: FolderItemDTO[] = pageFolders.map((f) => ({
    id: f.id,
    parentId: f.parentId,
    name: f.name,
    isPublicRead: f.isPublicRead,
    createdBy: f.createdBy,
    createdByName: f.createdByName ?? "Sistem",
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
    subfolderCount: canReadFolder(permissionOf(f.id))
      ? allFolders.filter((c) => c.parentId === f.id && canOpenFolder(permissionOf(c.id))).length
      : 0,
    fileCount: fileCountMap.get(f.id) ?? 0,
    isFavorite: favFolderIds.has(f.id),
    permission: permissionOf(f.id),
  }));

  const files: FileItemDTO[] = rawFiles.slice(0, limit).map((file) => ({
    id: file.id,
    folderId: file.folderId,
    name: file.name,
    fileUrl: `/api/dokumen/files/${file.id}`,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    uploadedBy: file.uploadedBy,
    uploadedByName: file.uploadedByName ?? "Sistem",
    createdAt: file.createdAt.toISOString(),
    updatedAt: file.updatedAt.toISOString(),
    isFavorite: favFileIds.has(file.id),
    permission: file.folderId
      ? permissionOf(file.folderId)
      : ctx.manageAll || file.uploadedBy === ctx.userId
        ? "full_access"
        : "read_only",
  }));

  return {
    currentFolder,
    breadcrumbs,
    folders,
    files,
    hasMore: matchingFolders.length > limit || rawFiles.length > limit,
    canCreateRoot: ctx.canCreateRoot,
    manageAll: ctx.manageAll,
  };
}

async function getFolderAccessRulesInternal(folderId: string): Promise<AccessRuleDTO[]> {
  const rules = await db
    .select()
    .from(dokumenFolderAccess)
    .where(eq(dokumenFolderAccess.folderId, folderId));

  if (rules.length === 0) return [];

  const divisiIds = rules
    .filter((r) => r.targetType === "divisi")
    .map((r) => Number(r.targetId))
    .filter((n) => !Number.isNaN(n));
  const userIds = rules.filter((r) => r.targetType === "user").map((r) => r.targetId);

  const divisiMap = new Map<string, string>();
  if (divisiIds.length > 0) {
    const divRows = await db
      .select({ id: divisi.id, nama: divisi.nama })
      .from(divisi)
      .where(inArray(divisi.id, divisiIds));
    for (const d of divRows) divisiMap.set(String(d.id), d.nama);
  }

  const userMap = new Map<string, string>();
  if (userIds.length > 0) {
    const uRows = await db
      .select({ id: users.id, namaLengkap: users.namaLengkap })
      .from(users)
      .where(inArray(users.id, userIds));
    for (const u of uRows) userMap.set(u.id, u.namaLengkap);
  }

  return rules.map((r) => ({
    id: r.id,
    targetType: r.targetType as "divisi" | "user",
    targetId: r.targetId,
    targetLabel:
      r.targetType === "divisi"
        ? divisiMap.get(r.targetId) ?? `Divisi #${r.targetId}`
        : userMap.get(r.targetId) ?? "Pegawai",
    permission: r.permission as AssignableDokumenPermission,
  }));
}

export async function getFolderDetailsAndAccess(folderId: string) {
  const ctx = await requireDokumenUser();
  const perm = await resolveFolderPermission({
    userId: ctx.userId,
    userDivisiId: ctx.userDivisiId,
    manageAll: ctx.manageAll,
    folderId,
  });
  if (!canReadFolder(perm) && !ctx.manageAll) {
    throw new Error("Forbidden");
  }
  const rules = await getFolderAccessRulesInternal(folderId);
  return { permission: perm, accessRules: rules };
}

export async function getAccessPickerOptions() {
  // Dipakai halaman dokumen dan Google Sheets.
  const session = await getSession();
  if (!session) throw new Error("Unauthorized");
  const access = await getCurrentUserAccess();
  const allowed =
    access?.isSuperAdmin === true ||
    access?.capabilities.includes("dokumen:view") ||
    access?.capabilities.includes("sheets:view");
  if (!allowed) throw new Error("Forbidden");

  const [divisiList, userList] = await Promise.all([
    db.select({ id: divisi.id, nama: divisi.nama }).from(divisi).orderBy(asc(divisi.nama)),
    db
      .select({ id: users.id, namaLengkap: users.namaLengkap, email: users.email })
      .from(users)
      .orderBy(asc(users.namaLengkap)),
  ]);
  return {
    divisi: divisiList.map((d) => ({ id: String(d.id), label: d.nama })),
    users: userList.map((u) => ({ id: u.id, label: u.namaLengkap, email: u.email })),
  };
}

const createFolderSchema = z.object({
  name: z.string().trim().min(1, "Nama folder wajib diisi").max(255),
  parentId: z.string().nullable().optional(),
  isPublicRead: z.boolean().optional(),
});

export async function createDokumenFolder(input: z.infer<typeof createFolderSchema>) {
  const ctx = await requireDokumenUser();
  const parsed = createFolderSchema.parse(input);
  const parentId = parsed.parentId || null;

  if (parentId) {
    const perm = await resolveFolderPermission({
      userId: ctx.userId,
      userDivisiId: ctx.userDivisiId,
      manageAll: ctx.manageAll,
      folderId: parentId,
    });
    if (!canOrganizeFolder(perm) && !ctx.manageAll) {
      throw new Error("Anda tidak memiliki izin membuat subfolder di sini.");
    }
  } else if (!ctx.canCreateRoot) {
    throw new Error("Anda tidak memiliki izin membuat folder utama.");
  }

  const [created] = await db
    .insert(dokumenFolders)
    .values({
      name: parsed.name,
      parentId,
      isPublicRead: parsed.isPublicRead ?? false,
      createdBy: ctx.userId,
    })
    .returning();

  revalidatePath("/dokumen");
  return created;
}

export async function renameDokumenItem(params: {
  itemType: "folder" | "file";
  itemId: string;
  name: string;
}) {
  const ctx = await requireDokumenUser();
  const cleanName = params.name.trim();
  if (!cleanName) throw new Error("Nama tidak boleh kosong.");

  if (params.itemType === "folder") {
    const perm = await resolveFolderPermission({
      userId: ctx.userId,
      userDivisiId: ctx.userDivisiId,
      manageAll: ctx.manageAll,
      folderId: params.itemId,
    });
    if (!canOrganizeFolder(perm) && !ctx.manageAll) {
      throw new Error("Anda tidak memiliki izin mengubah nama folder ini.");
    }
    await db
      .update(dokumenFolders)
      .set({ name: cleanName, updatedAt: new Date() })
      .where(eq(dokumenFolders.id, params.itemId));
  } else {
    const [file] = await db
      .select()
      .from(dokumenFiles)
      .where(eq(dokumenFiles.id, params.itemId))
      .limit(1);
    if (!file) throw new Error("File tidak ditemukan.");
    if (file.folderId) {
      const perm = await resolveFolderPermission({
        userId: ctx.userId,
        userDivisiId: ctx.userDivisiId,
        manageAll: ctx.manageAll,
        folderId: file.folderId,
      });
      if (!canOrganizeFolder(perm) && !ctx.manageAll) {
        throw new Error("Anda tidak memiliki izin mengubah nama file ini.");
      }
    } else if (!ctx.manageAll && file.uploadedBy !== ctx.userId) {
      throw new Error("Forbidden");
    }
    await db
      .update(dokumenFiles)
      .set({ name: cleanName, updatedAt: new Date() })
      .where(eq(dokumenFiles.id, params.itemId));
  }

  revalidatePath("/dokumen");
}

export async function deleteDokumenItem(params: {
  itemType: "folder" | "file";
  itemId: string;
}) {
  const ctx = await requireDokumenUser();
  const storage = getStorageProvider();

  if (params.itemType === "folder") {
    const perm = await resolveFolderPermission({
      userId: ctx.userId,
      userDivisiId: ctx.userDivisiId,
      manageAll: ctx.manageAll,
      folderId: params.itemId,
    });
    if (!canOrganizeFolder(perm) && !ctx.manageAll) {
      throw new Error("Anda tidak memiliki izin menghapus folder ini.");
    }
    const storageKeys = await db.transaction(async (tx) => {
      // Kumpulkan folder ini beserta seluruh turunannya.
      const subtree = await tx.execute<{ id: string }>(sql`
        WITH RECURSIVE subtree AS (
          SELECT id FROM dokumen_folders WHERE id = ${params.itemId}
          UNION
          SELECT f.id FROM dokumen_folders f
          INNER JOIN subtree s ON f.parent_id = s.id
        )
        SELECT id FROM subtree
      `);
      const folderIds = subtree.rows.map((r) => r.id);
      if (folderIds.length === 0) return [];

      const files = await tx
        .select({ id: dokumenFiles.id, storageKey: dokumenFiles.storageKey })
        .from(dokumenFiles)
        .where(inArray(dokumenFiles.folderId, folderIds));

      await tx.delete(dokumenFavorites).where(
        inArray(dokumenFavorites.itemId, [...folderIds, ...files.map((f) => f.id)]),
      );
      // Subfolder, record file, dan aturan akses ikut terhapus lewat ON DELETE CASCADE.
      await tx.delete(dokumenFolders).where(eq(dokumenFolders.id, params.itemId));

      return files.map((f) => f.storageKey);
    });

    // File fisik dihapus setelah database berhasil di-commit.
    for (const key of storageKeys) {
      await storage.delete(key).catch((err) => {
        console.error("[dokumen] Gagal menghapus file fisik:", key, err);
      });
    }
  } else {
    const [file] = await db
      .select()
      .from(dokumenFiles)
      .where(eq(dokumenFiles.id, params.itemId))
      .limit(1);
    if (!file) throw new Error("File tidak ditemukan.");
    if (file.folderId) {
      const perm = await resolveFolderPermission({
        userId: ctx.userId,
        userDivisiId: ctx.userDivisiId,
        manageAll: ctx.manageAll,
        folderId: file.folderId,
      });
      if (!canOrganizeFolder(perm) && !ctx.manageAll) {
        throw new Error("Anda tidak memiliki izin menghapus file ini.");
      }
    } else if (!ctx.manageAll && file.uploadedBy !== ctx.userId) {
      throw new Error("Forbidden");
    }

    await storage.delete(file.storageKey).catch(() => {});
    await db.delete(dokumenFiles).where(eq(dokumenFiles.id, params.itemId));
    await db
      .delete(dokumenFavorites)
      .where(
        and(
          eq(dokumenFavorites.itemType, "file"),
          eq(dokumenFavorites.itemId, params.itemId),
        ),
      );
  }

  revalidatePath("/dokumen");
}

const updateAccessSchema = z.object({
  folderId: z.string().min(1),
  isPublicRead: z.boolean(),
  rules: z.array(
    z.object({
      targetType: z.enum(["divisi", "user"]),
      targetId: z.string().min(1),
      permission: z.enum(["full_access", "upload_organize", "upload_only", "read_only"]),
    }),
  ),
});

export async function updateFolderAccess(input: z.infer<typeof updateAccessSchema>) {
  const ctx = await requireDokumenUser();
  const parsed = updateAccessSchema.parse(input);

  const perm = await resolveFolderPermission({
    userId: ctx.userId,
    userDivisiId: ctx.userDivisiId,
    manageAll: ctx.manageAll,
    folderId: parsed.folderId,
  });
  if (!canManageFolderAccess(perm) && !ctx.manageAll) {
    throw new Error("Hanya pemilik Full Access atau Admin yang dapat mengatur akses folder.");
  }

  await db
    .update(dokumenFolders)
    .set({ isPublicRead: parsed.isPublicRead, updatedAt: new Date() })
    .where(eq(dokumenFolders.id, parsed.folderId));

  await db
    .delete(dokumenFolderAccess)
    .where(eq(dokumenFolderAccess.folderId, parsed.folderId));

  if (parsed.rules.length > 0) {
    await db.insert(dokumenFolderAccess).values(
      parsed.rules.map((r) => ({
        folderId: parsed.folderId,
        targetType: r.targetType,
        targetId: r.targetId,
        permission: r.permission,
      })),
    );
  }

  revalidatePath("/dokumen");
  return { ok: true };
}

export async function toggleDokumenFavorite(params: {
  itemType: "folder" | "file";
  itemId: string;
}) {
  const ctx = await requireDokumenUser();
  const [existing] = await db
    .select({ id: dokumenFavorites.id })
    .from(dokumenFavorites)
    .where(
      and(
        eq(dokumenFavorites.userId, ctx.userId),
        eq(dokumenFavorites.itemType, params.itemType),
        eq(dokumenFavorites.itemId, params.itemId),
      ),
    )
    .limit(1);

  if (existing) {
    await db.delete(dokumenFavorites).where(eq(dokumenFavorites.id, existing.id));
    revalidatePath("/dokumen");
    return { isFavorite: false };
  }

  await db.insert(dokumenFavorites).values({
    userId: ctx.userId,
    itemType: params.itemType,
    itemId: params.itemId,
  });
  revalidatePath("/dokumen");
  return { isFavorite: true };
}
