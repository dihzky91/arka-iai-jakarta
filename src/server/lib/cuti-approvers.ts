import "server-only";

import { asc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  divisi,
  roleCapabilities,
  userCapabilityOverrides,
  userRoles,
  users,
} from "@/server/db/schema";

export type CutiApproverOption = {
  id: string;
  namaLengkap: string;
  jabatan: string | null;
  divisiNama: string | null;
};

export type ResolvedCutiApprovalRule = {
  effectiveTotalSteps: 1 | 2;
  effectiveLabelTahap1: string;
  labelTahap2: string;
  lockedApproverStep2: CutiApproverOption | null;
  isSelfLockedApprover2: boolean;
};

/**
 * Resolve daftar user aktif yang memiliki izin `cuti:approve` (atau Super Admin),
 * mengikuti aturan dynamic RBAC + override + fallback legacy role ARKA.
 */
export async function getEligibleApproverUsers(
  excludeUserId?: string,
): Promise<CutiApproverOption[]> {
  const [activeUsers, approveRoleCaps, allUserRoles, approveOverrides] =
    await Promise.all([
      db
        .select({
          id: users.id,
          namaLengkap: users.namaLengkap,
          jabatan: users.jabatan,
          divisiNama: divisi.nama,
          role: users.role,
          roleId: users.roleId,
          isSuperAdmin: users.isSuperAdmin,
        })
        .from(users)
        .leftJoin(divisi, eq(users.divisiId, divisi.id))
        .where(eq(users.isActive, true))
        .orderBy(asc(users.namaLengkap)),
      db
        .select({ roleId: roleCapabilities.roleId })
        .from(roleCapabilities)
        .where(eq(roleCapabilities.capability, "cuti:approve")),
      db
        .select({ userId: userRoles.userId, roleId: userRoles.roleId })
        .from(userRoles),
      db
        .select({
          userId: userCapabilityOverrides.userId,
          effect: userCapabilityOverrides.effect,
        })
        .from(userCapabilityOverrides)
        .where(eq(userCapabilityOverrides.capability, "cuti:approve")),
    ]);

  const roleIdsWithApprove = new Set(approveRoleCaps.map((r) => r.roleId));

  const extraRolesByUser = new Map<string, number[]>();
  for (const ur of allUserRoles) {
    const arr = extraRolesByUser.get(ur.userId) ?? [];
    arr.push(ur.roleId);
    extraRolesByUser.set(ur.userId, arr);
  }

  const overrideByUser = new Map<string, string>();
  for (const ov of approveOverrides) {
    overrideByUser.set(ov.userId, ov.effect);
  }

  const result: CutiApproverOption[] = [];

  for (const u of activeUsers) {
    if (excludeUserId && u.id === excludeUserId) continue;

    let eligible = false;
    if (u.isSuperAdmin) {
      eligible = true;
    } else {
      const ov = overrideByUser.get(u.id);
      if (ov === "grant") {
        eligible = true;
      } else if (ov === "revoke") {
        eligible = false;
      } else {
        const dynamicRoleIds = [
          ...(u.roleId ? [u.roleId] : []),
          ...(extraRolesByUser.get(u.id) ?? []),
        ];
        if (dynamicRoleIds.length > 0) {
          eligible = dynamicRoleIds.some((rid) => roleIdsWithApprove.has(rid));
        } else {
          eligible = u.role === "admin" || u.role === "pejabat";
        }
      }
    }

    if (eligible) {
      result.push({
        id: u.id,
        namaLengkap: u.namaLengkap,
        jabatan: u.jabatan,
        divisiNama: u.divisiNama,
      });
    }
  }

  return result;
}

/**
 * Resolve aturan jumlah tahap & penguncian approver tahap 2 untuk pemohon tertentu.
 * - Jika konfigurasi 2 tahap mengunci approver tahap 2 ke user X dan pemohon adalah X,
 *   otomatis turun menjadi 1 tahap (Opsi A) agar tidak bentrok self-approval.
 * - Jika pemohon bukan X dan X masih aktif & eligible, tahap 2 terkunci ke X.
 * - Jika X nonaktif/tidak lagi eligible, fallback ke dropdown tahap 2 bebas agar form tidak macet.
 */
export function resolveCutiApprovalRule(params: {
  requesterId: string;
  jumlahTahapApproval: number;
  labelTahap1: string;
  labelTahap2: string;
  defaultApproverTahap2Id: string | null | undefined;
  eligibleApprovers: CutiApproverOption[];
}): ResolvedCutiApprovalRule {
  if (params.jumlahTahapApproval !== 2) {
    return {
      effectiveTotalSteps: 1,
      effectiveLabelTahap1: params.labelTahap1,
      labelTahap2: params.labelTahap2,
      lockedApproverStep2: null,
      isSelfLockedApprover2: false,
    };
  }

  const lockedId = params.defaultApproverTahap2Id || null;
  if (lockedId && lockedId === params.requesterId) {
    return {
      effectiveTotalSteps: 1,
      effectiveLabelTahap1: "Persetujuan",
      labelTahap2: params.labelTahap2,
      lockedApproverStep2: null,
      isSelfLockedApprover2: true,
    };
  }

  const lockedApproverStep2 = lockedId
    ? (params.eligibleApprovers.find((a) => a.id === lockedId) ?? null)
    : null;

  return {
    effectiveTotalSteps: 2,
    effectiveLabelTahap1: params.labelTahap1,
    labelTahap2: params.labelTahap2,
    lockedApproverStep2,
    isSelfLockedApprover2: false,
  };
}
