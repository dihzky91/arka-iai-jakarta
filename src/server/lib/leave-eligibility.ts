import "server-only";
import { eq } from "drizzle-orm";
import { activeEmployeeIdentity } from "@/server/lib/employee-identity";
import { db } from "@/server/db";
import { roleCapabilities, userCapabilityOverrides, userRoles, users } from "@/server/db/schema";
import { canCreateLeave } from "@/lib/rbac/leave-eligibility";

/** Internal only: callers must enforce saldo_cuti permissions before use. Four batch reads, no per-user queries. */
export async function listEligibleLeaveUsers() {
  const [active, roles, extra, overrides] = await Promise.all([
    db.select({ id: users.id, accountKind: users.accountKind, role: users.role, roleId: users.roleId, isSuperAdmin: users.isSuperAdmin })
      .from(users).where(activeEmployeeIdentity()),
    db.select({ roleId: roleCapabilities.roleId }).from(roleCapabilities)
      .where(eq(roleCapabilities.capability, "cuti:create")),
    db.select({ userId: userRoles.userId, roleId: userRoles.roleId }).from(userRoles),
    db.select({ userId: userCapabilityOverrides.userId, effect: userCapabilityOverrides.effect })
      .from(userCapabilityOverrides).where(eq(userCapabilityOverrides.capability, "cuti:create")),
  ]);
  const createRoleIds = new Set(roles.map((r) => r.roleId));
  const extraByUser = new Map<string, number[]>();
  for (const item of extra) {
    const ids = extraByUser.get(item.userId) ?? [];
    ids.push(item.roleId);
    extraByUser.set(item.userId, ids);
  }
  const overrideByUser = new Map(overrides.map((item) => [item.userId, item.effect]));
  return active.filter((u) => canCreateLeave({
    isActive: true,
    accountKind: u.accountKind,
    isSuperAdmin: u.isSuperAdmin === true,
    role: u.role,
    roleId: u.roleId,
    extraRoleIds: extraByUser.get(u.id) ?? [],
    createRoleIds,
    createOverride: overrideByUser.get(u.id),
  })).map(({ id }) => ({ id }));
}
