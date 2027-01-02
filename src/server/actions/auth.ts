"use server";

import { cache } from "react";
import { headers } from "next/headers";
import { eq, inArray } from "drizzle-orm";
import { auth, type AuthSession } from "@/server/auth";
import { db } from "@/server/db";
import { isActiveEmployeeAccount, type AccountKind } from "@/lib/account-kind";
import {
  roleCapabilities,
  userCapabilityOverrides,
  userRoles,
  users,
} from "@/server/db/schema";
import {
  DEFAULT_ROLE_CAPABILITIES,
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
    viewAll: "absensi:report_all",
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
    return session?.user.isActive === false ? null : session ?? null;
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
  accountKind: AccountKind;
  isEmployee: boolean;
  role: Role | null;
  roleId: number | null;
  isSuperAdmin: boolean;
  isActive: boolean;
};

const getUserAccess = cache(
  async (userId: string): Promise<AccessRow | null> => {
    const [row] = await db
      .select({
        accountKind: users.accountKind,
        role: users.role,
        roleId: users.roleId,
        isSuperAdmin: users.isSuperAdmin,
        isActive: users.isActive,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return row
      ? {
          accountKind: row.accountKind,
          isEmployee: isActiveEmployeeAccount(row),
          role: row.role as Role | null,
          roleId: row.roleId ?? null,
          isSuperAdmin: row.isSuperAdmin === true,
          isActive: row.isActive !== false,
        }
      : null;
  },
);

const getEffectiveUserCapabilities = cache(
  async (
    userId: string,
    { role, roleId }: AccessRow,
  ): Promise<Set<Capability>> => {
    const capSet = new Set<Capability>();

    const extraRows = await db
      .select({ roleId: userRoles.roleId })
      .from(userRoles)
      .where(eq(userRoles.userId, userId));

    const roleIds = Array.from(new Set([
      ...(roleId ? [roleId] : []),
      ...extraRows.map((row) => row.roleId),
    ]));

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

    return capSet;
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

/**
 * Guard khusus tanpa bypass otomatis untuk role `admin` biasa (keputusan D-05):
 * - Akun nonaktif (`isActive === false`) selalu ditolak.
 * - Super Admin tetap memiliki akses penuh.
 * - Pengguna lain (termasuk role `admin` biasa) wajib memiliki grant eksplisit
 *   capability terkait dari role dinamis atau user override.
 */
export async function requireExplicitCapability(
  capability: Capability,
): Promise<AuthSession> {
  const session = await requireSession();
  const access = await getUserAccess(session.user.id);

  if (!access || !access.isActive) {
    throw new Error("Forbidden");
  }

  if (access.isSuperAdmin) {
    return session;
  }

  const effective = await getEffectiveUserCapabilities(session.user.id, access);
  if (effective.has(capability)) {
    return session;
  }

  throw new Error("Forbidden");
}

export async function getAttendanceAccess(): Promise<{
  userId: string;
  isActive: boolean;
  isEmployee: boolean;
  isSuperAdmin: boolean;
  canViewAbsensi: boolean;
  canManageAttendanceGroups: boolean;
  canViewAllAttendanceReport: boolean;
  canManageLegacyAbsensiConfig: boolean;
  canViewOtherAttendanceLocation: boolean;
  export_self: boolean;
  export_location: boolean;
  export_all: boolean;
  view_matrix: boolean;
  view_anomaly: boolean;
} | null> {
  const session = await getSession();
  if (!session) return null;

  const access = await getUserAccess(session.user.id);
  if (!access || !access.isActive) {
    return {
      userId: session.user.id,
      isActive: false,
      isEmployee: false,
      isSuperAdmin: false,
      canViewAbsensi: false,
      canManageAttendanceGroups: false,
      canViewAllAttendanceReport: false,
      canManageLegacyAbsensiConfig: false,
      canViewOtherAttendanceLocation: false,
      export_self: false,
      export_location: false,
      export_all: false,
      view_matrix: false,
      view_anomaly: false,
    };
  }

  if (access.isSuperAdmin) {
    return {
      userId: session.user.id,
      isActive: true,
      isEmployee: access.isEmployee,
      isSuperAdmin: true,
      canViewAbsensi: true,
      canManageAttendanceGroups: true,
      canViewAllAttendanceReport: true,
      canManageLegacyAbsensiConfig: true,
      canViewOtherAttendanceLocation: true,
      export_self: true,
      export_location: true,
      export_all: true,
      view_matrix: true,
      view_anomaly: true,
    };
  }

  const explicit = await getEffectiveUserCapabilities(session.user.id, access);
  const canManage = explicit.has("absensi:manage");
  const canReportAll = explicit.has("absensi:report_all");
  return {
    userId: session.user.id,
    isActive: true,
    isEmployee: access.isEmployee,
    isSuperAdmin: false,
    canViewAbsensi: access.role === "admin" || explicit.has("absensi:view"),
    // D-05: admin biasa wajib memiliki grant eksplisit untuk kelola grup baru & rekap efektif semua pegawai
    canManageAttendanceGroups: canManage,
    canViewAllAttendanceReport: canReportAll,
    canManageLegacyAbsensiConfig: canManage,
    canViewOtherAttendanceLocation: canReportAll && explicit.has("absensi:location_detail"),
    export_self: explicit.has("absensi:export_self"),
    export_location: explicit.has("absensi:export_location"),
    export_all: explicit.has("absensi:export_all"),
    view_matrix: explicit.has("absensi:view_matrix"),
    view_anomaly: explicit.has("absensi:view_anomaly"),
  };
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
  if (module === "absensi" && action === "manage") {
    return requireExplicitCapability("absensi:manage");
  }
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

// Isolated logbook permissions; view is required even for mutations.
const resolveCourseLogbookAccess = cache(async () => {
  const session = await requireSession();
  const access = await getUserAccess(session.user.id);
  if (!access?.isActive) return null;
  if (access.isSuperAdmin) return { session, canWrite: true, canManage: true };
  const caps = await getEffectiveUserCapabilities(session.user.id, access);
  if (!caps.has("course_logbook:view")) return null;
  return { session, canWrite: caps.has("course_logbook:write") || caps.has("course_logbook:manage"), canManage: caps.has("course_logbook:manage") };
});

export async function canViewCourseLogbook(): Promise<boolean> {
  return (await resolveCourseLogbookAccess()) !== null;
}

export async function getCourseLogbookAccess() {
  const access = await resolveCourseLogbookAccess();
  if (!access) throw new Error("Forbidden");
  return access;
}
