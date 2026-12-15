/** Helper izin repository dokumen. Murni (tanpa database), aman diimpor di client. */

export type DokumenPermission =
  | "none"
  | "read_only"
  | "upload_only"
  // Hasil gabungan read_only + upload_only; tidak disimpan di database.
  | "read_upload"
  | "upload_organize"
  | "full_access";

export type AssignableDokumenPermission = Exclude<DokumenPermission, "none" | "read_upload">;

const PERMISSION_RANK: Record<DokumenPermission, number> = {
  none: 0,
  read_only: 1,
  upload_only: 2,
  read_upload: 3,
  upload_organize: 4,
  full_access: 5,
};

export function pickHighestPermission(permissions: DokumenPermission[]): DokumenPermission {
  let best: DokumenPermission = "none";
  for (const perm of permissions) {
    if (PERMISSION_RANK[perm] > PERMISSION_RANK[best]) {
      best = perm;
    }
  }
  if (best === "upload_only" && permissions.includes("read_only")) return "read_upload";
  return best;
}

export function canReadFolder(perm: DokumenPermission): boolean {
  return PERMISSION_RANK[perm] > 0 && perm !== "upload_only";
}

export function canUploadToFolder(perm: DokumenPermission): boolean {
  return PERMISSION_RANK[perm] >= PERMISSION_RANK.upload_only;
}

/** Folder tampil di daftar jika isinya boleh dibaca atau boleh diunggahi. */
export function canOpenFolder(perm: DokumenPermission): boolean {
  return canReadFolder(perm) || canUploadToFolder(perm);
}

export function canOrganizeFolder(perm: DokumenPermission): boolean {
  return perm === "upload_organize" || perm === "full_access";
}

export function canManageFolderAccess(perm: DokumenPermission): boolean {
  return perm === "full_access";
}

export interface FolderNode {
  id: string;
  parentId: string | null;
  isPublicRead: boolean;
  createdBy: string | null;
}

/**
 * Izin efektif seluruh folder sekaligus, dengan pewarisan dari parent.
 * `rules` harus sudah disaring untuk user (atau divisinya).
 */
export function computeFolderPermissions(params: {
  folders: FolderNode[];
  rules: Array<{ folderId: string; permission: string }>;
  userId: string;
  manageAll: boolean;
}): Map<string, DokumenPermission> {
  const byId = new Map(params.folders.map((f) => [f.id, f]));
  const result = new Map<string, DokumenPermission>();

  for (const folder of params.folders) {
    if (params.manageAll) {
      result.set(folder.id, "full_access");
      continue;
    }
    const collected: DokumenPermission[] = [];
    const visited = new Set<string>();
    let node: FolderNode | undefined = folder;
    while (node && !visited.has(node.id)) {
      visited.add(node.id);
      if (node.createdBy === params.userId) collected.push("full_access");
      if (node.isPublicRead) collected.push("read_only");
      for (const rule of params.rules) {
        if (rule.folderId === node.id) collected.push(rule.permission as DokumenPermission);
      }
      node = node.parentId ? byId.get(node.parentId) : undefined;
    }
    result.set(folder.id, pickHighestPermission(collected));
  }

  return result;
}
