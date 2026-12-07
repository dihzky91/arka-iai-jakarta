"use server";

import { cache } from "react";
import { unstable_cache } from "next/cache";
import { headers } from "next/headers";
import { eq, inArray } from "drizzle-orm";
import { auth, type AuthSession } from "@/server/auth";
import { db } from "@/server/db";
import {
  roleCapabilities,
  userCapabilityOverrides,
  userRoles,
  users,
} from "@/server/db/schema";
import {
  DEFAULT_ROLE_CAPABILITIES,
  RBAC_CACHE_TAG,
  type Capability,
} from "@/lib/rbac/capabilities";

export type Role = "admin" | "staff" | "pejabat" | "viewer";

export type PermissionModule =
  | "announcement"
  | "suratKeluar"
  | "suratMasuk"
  | "disposisi"
  | "pegawai"
  | "divisi"
  | "pejabat"
  | "nomor"
  | "suratKeputusan"
  | "suratMou"
  | "sertifikat"
  | "jadwalUjian"
  | "jadwalPelatihan"
  | "pengaturan"
  | "auditLog"
  | "notification"
  | "calendar"
  | "search"
  | "profile"
  | "manajemenUser"
  | "absensi"
  | "cuti"
  | "saldoCuti"
  | "invoice"
  | "kuitansi"
  | "penilaianKinerja"
  | "pplEvaluasi"
  | "tft"
  | "mailTemplate"
  | "honorarium";

export type PermissionAction =
  | "view"
  | "viewAll"
  | "create"
  | "update"
  | "delete"
  | "manage"
  | "approve"
  | "configure"
  | "generate"
  | "assign"
  | "sign"
  | "export"
  | "sync"
  | "submit"
  | "verify"
  | "pay"
  | "lock"
  | "reopen"
  | "rateManage"
  | "manageBank";


const PERMISSION_TO_CAPABILITY: Record<
  PermissionModule,
  Partial<Record<PermissionAction, Capability>>
> = {
  announcement: {
    view: "announcement:view",
    create: "announcement:create",
    update: "announcement:manage",
    delete: "announcement:manage",
    manage: "announcement:manage",
  },
  suratKeluar: {
    view: "surat_keluar:view",
    create: "surat_keluar:create",
    update: "surat_keluar:edit",
    delete: "surat_keluar:delete",
    approve: "surat_keluar:approve",
    generate: "surat_keluar:generate",
    assign: "surat_keluar:assign",
    manage: "surat_keluar:edit",
  },
  suratMasuk: {
    view: "surat_masuk:view",
    create: "surat_masuk:create",
    update: "surat_masuk:edit",
    delete: "surat_masuk:delete",
    manage: "surat_masuk:edit",
  },
  disposisi: {
    view: "disposisi:view",
    create: "disposisi:create",
    update: "disposisi:edit",
    sign: "disposisi:sign",
    manage: "disposisi:manage",
  },
  pegawai: {
    view: "pegawai:view",
    create: "pegawai:manage",
    update: "pegawai:manage",
    delete: "pegawai:manage",
    manage: "pegawai:manage",
  },
  divisi: {
    view: "divisi:view",
    create: "divisi:manage",
    update: "divisi:manage",
    delete: "divisi:manage",
    manage: "divisi:manage",
  },
  pejabat: {
    view: "pejabat:view",
    create: "pejabat:manage",
    update: "pejabat:manage",
    delete: "pejabat:manage",
    manage: "pejabat:manage",
  },
  nomor: {
    view: "nomor_surat:view",
    generate: "nomor_surat:generate",
    update: "nomor_surat:manage",
    manage: "nomor_surat:manage",
  },
  suratKeputusan: {
    view: "surat_keputusan:view",
    create: "surat_keputusan:create",
    update: "surat_keputusan:edit",
    delete: "surat_keputusan:delete",
    generate: "surat_keputusan:generate",
    manage: "surat_keputusan:edit",
  },
  suratMou: {
    view: "surat_mou:view",
    create: "surat_mou:create",
    update: "surat_mou:edit",
    delete: "surat_mou:delete",
    generate: "surat_mou:generate",
    manage: "surat_mou:edit",
  },
  sertifikat: {
    view: "sertifikat:view",
    create: "sertifikat:manage",
    update: "sertifikat:manage",
    delete: "sertifikat:manage",
    generate: "sertifikat:manage",
    export: "sertifikat:export",
    configure: "sertifikat:configure",
    manage: "sertifikat:manage",
  },
  jadwalUjian: {
    view: "jadwal_ujian:view",
    create: "jadwal_ujian:manage",
    update: "jadwal_ujian:manage",
    delete: "jadwal_ujian:manage",
    configure: "jadwal_ujian:configure",
    export: "jadwal_ujian:export",
    manage: "jadwal_ujian:manage",
  },
  jadwalPelatihan: {
    view: "jadwal_pelatihan:view",
    create: "jadwal_pelatihan:manage",
    update: "jadwal_pelatihan:manage",
    delete: "jadwal_pelatihan:manage",
    configure: "jadwal_pelatihan:configure",
    export: "jadwal_pelatihan:export",
    manage: "jadwal_pelatihan:manage",
  },
  pengaturan: {
    view: "pengaturan:view",
    update: "pengaturan:manage",
    configure: "pengaturan:manage",
    manage: "pengaturan:manage",
  },
  auditLog: {
    view: "audit_log:view",
    export: "audit_log:manage",
    manage: "audit_log:manage",
  },
  notification: {
    view: "notification:view",
    update: "notification:manage",
    manage: "notification:manage",
  },
  calendar: {
    view: "calendar:view",
    manage: "calendar:manage",
  },
  search: {
    view: "search:view",
    manage: "search:view",
  },
  profile: {
    view: "profile:view",
    update: "profile:edit",
    manage: "profile:edit",
  },
  manajemenUser: {
    view: "users:manage",
    create: "users:invite",
    update: "users:manage",
    delete: "users:manage",
    manage: "users:manage",
  },
  absensi: {
    view: "absensi:view",
    sync: "absensi:sync",
    manage: "absensi:manage",
  },
  cuti: {
    view: "cuti:view",
    create: "cuti:create",
    update: "cuti:update",
    approve: "cuti:approve",
    manage: "cuti:approve",
  },
  saldoCuti: {
    view: "saldo_cuti:view",
    viewAll: "saldo_cuti:view_all",
    create: "saldo_cuti:manage",
    update: "saldo_cuti:manage",
    delete: "saldo_cuti:manage",
    manage: "saldo_cuti:manage",
  },
  invoice: {
    view: "invoice:view",
    create: "invoice:create",
    update: "invoice:edit",
    delete: "invoice:delete",
    assign: "invoice:assign",
    manage: "invoice:manage",
  },
  kuitansi: {
    view: "kuitansi:view",
    create: "kuitansi:create",
    update: "kuitansi:edit",
    delete: "kuitansi:delete",
    assign: "kuitansi:assign",
    manage: "kuitansi:manage",
  },
  penilaianKinerja: {
    view: "penilaian_kinerja:view",
    viewAll: "penilaian_kinerja:view_all",
    create: "penilaian_kinerja:create",
    update: "penilaian_kinerja:edit",
    approve: "penilaian_kinerja:approve",
    manage: "penilaian_kinerja:manage",
    export: "penilaian_kinerja:export",
  },
  pplEvaluasi: {
    view: "ppl_evaluasi:view",
    create: "ppl_evaluasi:manage",
    update: "ppl_evaluasi:manage",
    delete: "ppl_evaluasi:manage",
    manage: "ppl_evaluasi:manage",
    export: "ppl_evaluasi:export",
  },
  tft: {
    view: "tft:view",
    create: "tft:manage",
    update: "tft:manage",
    delete: "tft:manage",
    manage: "tft:manage",
  },
  mailTemplate: {
    view: "mail_template:view",
    create: "mail_template:manage",
    update: "mail_template:manage",
    delete: "mail_template:manage",
    manage: "mail_template:manage",
  },
  honorarium: {
    view: "honorarium:view",
    submit: "honorarium:submit",
    verify: "honorarium:verify",
    pay: "honorarium:pay",
    lock: "honorarium:lock",
    reopen: "honorarium:reopen",
    rateManage: "honorarium:rate_manage",
    manageBank: "honorarium:bank_manage",
    export: "honorarium:export",
    manage: "honorarium:submit",
  },
};

function permissionToCapability(
  module: PermissionModule,
  action: PermissionAction,
): Capability | null {
  return PERMISSION_TO_CAPABILITY[module]?.[action] ?? null;
}

function permissionToLegacyCapability(
  module: PermissionModule,
  action: PermissionAction,
): Capability | null {
  if (module === "honorarium") {
    switch (action) {
      case "view":
        return "keuangan:view";
      case "submit":
      case "rateManage":
        return "jadwal_pelatihan:manage";
      case "verify":
        return "keuangan:process";
      case "pay":
      case "lock":
      case "reopen":
      case "manageBank":
        return "keuangan:pay";
      case "export":
        return "keuangan:export";
      default:
        return null;
    }
  }
  if (module === "absensi" && action === "manage") {
    return "absensi:sync";
  }
  if (module !== "jadwalPelatihan") return null;
  return PERMISSION_TO_CAPABILITY.jadwalUjian[action] ?? null;
}

// Ambil session tanpa throw - dipakai di layout/middleware untuk cek login state.
export const getSession = cache(async (): Promise<AuthSession | null> => {
  try {
    const headersList = await headers();
    const session = await auth.api.getSession({
      headers: headersList,
    });
    return session ?? null;
  } catch (error) {
    // better-auth melempar APIError (FAILED_TO_GET_SESSION) ketika:
    // 1. Token session ada di cookie tapi sudah dihapus dari DB (race/logout)
    // 2. Koneksi DB gagal saat lookup session
    // Kedua kasus diperlakukan sebagai "tidak ada session" supaya request tidak crash.
    if (process.env.NODE_ENV !== "production") {
      console.warn("[getSession] auth.api.getSession melempar error:", error);
    }
    return null;
  }
});

// Guard helper: pastikan user sudah login.
// Throw "Unauthorized" jika tidak ada session.
// Menggunakan getSession() yang sudah di-cache supaya tidak hit auth API berulang.
export async function requireSession(): Promise<AuthSession> {
  const session = await getSession();
  if (!session) throw new Error("Unauthorized");
  return session;
}

type AccessRow = {
  role: Role | null;
  roleId: number | null;
  isSuperAdmin: boolean;
};

// Cross-request cache (di-invalidate instan via updateTag(RBAC_CACHE_TAG) saat role/akses diubah)
const cachedGetUserAccess = unstable_cache(
  async (userId: string): Promise<AccessRow | null> => {
    const [row] = await db
      .select({
        role: users.role,
        roleId: users.roleId,
        isSuperAdmin: users.isSuperAdmin,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return row
      ? {
          role: row.role as Role | null,
          roleId: row.roleId ?? null,
          isSuperAdmin: row.isSuperAdmin === true,
        }
      : null;
  },
  ["rbac-user-access"],
  { tags: [RBAC_CACHE_TAG], revalidate: 300 },
);

// Di-cache per request supaya multiple permission check tidak query/deserialize berulang.
const getUserAccess = cache(async (userId: string): Promise<AccessRow | null> => {
  return cachedGetUserAccess(userId);
});

const cachedGetEffectiveUserCapabilities = unstable_cache(
  async (
    userId: string,
    role: Role | null,
    roleId: number | null,
  ): Promise<Capability[]> => {
    const capSet = new Set<Capability>();

    let extraRoleIds: number[] = [];
    try {
      const extraRows = await db
        .select({ roleId: userRoles.roleId })
        .from(userRoles)
        .where(eq(userRoles.userId, userId));
      extraRoleIds = extraRows.map((r) => r.roleId);
    } catch {
      // Abaikan jika tabel user_roles belum tersedia
    }

    const roleIds = Array.from(
      new Set([
        ...(roleId ? [roleId] : []),
        ...extraRoleIds,
      ]),
    );

    if (roleIds.length > 0) {
      const rows = await db
        .select({ capability: roleCapabilities.capability })
        .from(roleCapabilities)
        .where(inArray(roleCapabilities.roleId, roleIds));
      for (const row of rows) {
        capSet.add(row.capability as Capability);
      }
    } else if (role && role in DEFAULT_ROLE_CAPABILITIES) {
      for (const cap of DEFAULT_ROLE_CAPABILITIES[
        role as keyof typeof DEFAULT_ROLE_CAPABILITIES
      ]) {
        capSet.add(cap);
      }
    }

    try {
      const overrides = await db
        .select({
          capability: userCapabilityOverrides.capability,
          effect: userCapabilityOverrides.effect,
        })
        .from(userCapabilityOverrides)
        .where(eq(userCapabilityOverrides.userId, userId));

      for (const item of overrides) {
        const cap = item.capability as Capability;
        if (item.effect === "grant") {
          capSet.add(cap);
        } else if (item.effect === "revoke") {
          capSet.delete(cap);
        }
      }
    } catch {
      // Abaikan jika tabel user_capability_overrides belum tersedia
    }

    return Array.from(capSet);
  },
  ["rbac-user-capabilities"],
  { tags: [RBAC_CACHE_TAG], revalidate: 300 },
);

const getEffectiveUserCapabilities = cache(
  async (userId: string, access: AccessRow): Promise<Set<Capability>> => {
    const caps = await cachedGetEffectiveUserCapabilities(
      userId,
      access.role,
      access.roleId,
    );
    return new Set<Capability>(caps);
  },
);

async function userHasCapability(
  userId: string,
  access: AccessRow,
  capability: Capability,
): Promise<boolean> {
  if (access.isSuperAdmin || access.role === "admin") return true;
  const effective = await getEffectiveUserCapabilities(userId, access);
  return effective.has(capability);
}

export async function requireCapability(
  capability: Capability,
): Promise<AuthSession> {
  const session = await requireSession();
  const access = await getUserAccess(session.user.id);

  if (!access || !(await userHasCapability(session.user.id, access, capability))) {
    throw new Error("Forbidden");
  }

  return session;
}

export async function requireAnyCapability(
  capabilities: Capability[],
): Promise<AuthSession> {
  const session = await requireSession();
  const access = await getUserAccess(session.user.id);

  if (!access) {
    throw new Error("Forbidden");
  }

  if (access.isSuperAdmin || access.role === "admin") {
    return session;
  }

  const effective = await getEffectiveUserCapabilities(session.user.id, access);
  if (capabilities.some((cap) => effective.has(cap))) {
    return session;
  }

  throw new Error("Forbidden");
}

export async function requirePermission(
  module: PermissionModule,
  action: PermissionAction,
  _scope?: string,
): Promise<AuthSession> {
  const session = await requireSession();
  const access = await getUserAccess(session.user.id);
  const capability = permissionToCapability(module, action);
  const legacyCapability = permissionToLegacyCapability(module, action);

  if (access?.isSuperAdmin) return session;

  if (
    access &&
    capability &&
    (await userHasCapability(session.user.id, access, capability))
  ) {
    return session;
  }

  if (
    access &&
    legacyCapability &&
    (await userHasCapability(session.user.id, access, legacyCapability))
  ) {
    return session;
  }

  throw new Error("Forbidden");
}

export async function listUserIdsWithAnyCapability(
  capabilities: Capability[],
): Promise<string[]> {
  if (capabilities.length === 0) return [];
  await requirePermission("honorarium", "view");

  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.isActive, true));

  const result: string[] = [];
  for (const row of rows) {
    const access = await getUserAccess(row.id);
    if (!access) continue;
    if (access.isSuperAdmin || access.role === "admin") {
      result.push(row.id);
      continue;
    }
    const effective = await getEffectiveUserCapabilities(row.id, access);
    if (capabilities.some((capability) => effective.has(capability))) {
      result.push(row.id);
    }
  }
  return result;
}

export const getCurrentUserAccess = cache(async (): Promise<{
  role: Role | null;
  roleId: number | null;
  isSuperAdmin: boolean;
  capabilities: Capability[];
} | null> => {
  const session = await getSession();
  if (!session) return null;

  const access = await getUserAccess(session.user.id);
  if (!access) return null;

  if (access.isSuperAdmin || access.role === "admin") {
    return {
      ...access,
      isSuperAdmin: true,
      capabilities: [],
    };
  }

  const effective = await getEffectiveUserCapabilities(session.user.id, access);
  return {
    ...access,
    capabilities: Array.from(effective),
  };
});
