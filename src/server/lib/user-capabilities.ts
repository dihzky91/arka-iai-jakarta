import "server-only";

import { asc, eq, inArray } from "drizzle-orm";

import { db, type DB, type DBTransaction } from "@/server/db";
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

export type CapabilityExecutor = DB | DBTransaction;

/**
 * Resolusi capability eksplisit (internal server, bukan Server Action).
 * - Akun nonaktif selalu false.
 * - Super Admin selalu true.
 * - Selain itu hanya grant efektif (role dinamis/default + override).
 * - Role `admin` biasa TIDAK mendapat bypass otomatis (D-05/D-06).
 */
export async function userHasExplicitCapability(
  userId: string,
  capability: Capability,
  executor: CapabilityExecutor = db,
): Promise<boolean> {
  const [row] = await executor
    .select({
      role: users.role,
      roleId: users.roleId,
      isSuperAdmin: users.isSuperAdmin,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!row || row.isActive === false) return false;
  if (row.isSuperAdmin === true) return true;

  const capSet = new Set<string>();

  const extraRows = await executor
    .select({ roleId: userRoles.roleId })
    .from(userRoles)
    .where(eq(userRoles.userId, userId));

  const roleIds = Array.from(
    new Set([
      ...(row.roleId ? [row.roleId] : []),
      ...extraRows.map((item) => item.roleId),
    ]),
  );

  if (roleIds.length > 0) {
    const rows = await executor
      .select({ capability: roleCapabilities.capability })
      .from(roleCapabilities)
      .where(inArray(roleCapabilities.roleId, roleIds));
    for (const item of rows) capSet.add(item.capability);
  } else if (row.role && row.role in DEFAULT_ROLE_CAPABILITIES) {
    for (const cap of DEFAULT_ROLE_CAPABILITIES[
      row.role as keyof typeof DEFAULT_ROLE_CAPABILITIES
    ]) {
      capSet.add(cap);
    }
  }

  const overrides = await executor
    .select({
      capability: userCapabilityOverrides.capability,
      effect: userCapabilityOverrides.effect,
    })
    .from(userCapabilityOverrides)
    .where(eq(userCapabilityOverrides.userId, userId));

  for (const item of overrides) {
    if (item.effect === "grant") capSet.add(item.capability);
    else if (item.effect === "revoke") capSet.delete(item.capability);
  }

  return capSet.has(capability);
}

/**
 * Daftar user aktif yang memiliki capability eksplisit (Super Admin ikut).
 * Internal server: pemanggil wajib sudah memeriksa otorisasi (mis. melalui
 * Server Action yang dijaga `absensi:manage`).
 */
export async function listActiveUsersWithExplicitCapability(
  capability: Capability,
  executor: CapabilityExecutor = db,
): Promise<
  Array<{ id: string; namaLengkap: string; email: string; role: string }>
> {
  const rows = await executor
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      role: users.role,
    })
    .from(users)
    .where(eq(users.isActive, true))
    .orderBy(asc(users.namaLengkap));

  const result: Array<{
    id: string;
    namaLengkap: string;
    email: string;
    role: string;
  }> = [];
  for (const row of rows) {
    if (await userHasExplicitCapability(row.id, capability, executor)) {
      result.push({
        id: row.id,
        namaLengkap: row.namaLengkap,
        email: row.email,
        role: row.role ?? "staff",
      });
    }
  }
  return result;
}
