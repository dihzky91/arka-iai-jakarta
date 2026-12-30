import { isActiveEmployeeAccount, type AccountKind } from "@/lib/account-kind";
import { DEFAULT_ROLE_CAPABILITIES } from "./capabilities";

export type LeaveEligibilityInput = {
  isActive: boolean;
  accountKind: AccountKind;
  isSuperAdmin: boolean;
  role: string | null;
  roleId: number | null;
  extraRoleIds: readonly number[];
  createRoleIds: ReadonlySet<number>;
  createOverride?: string;
};

/** Match the effective cuti:create check, including the legacy staff fallback. */
export function canCreateLeave(input: LeaveEligibilityInput): boolean {
  if (!isActiveEmployeeAccount(input)) return false;
  if (input.isSuperAdmin) return true;
  if (input.createOverride === "grant") return true;
  if (input.createOverride === "revoke") return false;
  const roleIds = [
    ...(input.roleId ? [input.roleId] : []),
    ...input.extraRoleIds,
  ];
  if (roleIds.length) return roleIds.some((id) => input.createRoleIds.has(id));
  if (input.role === "staff" || input.role === "pejabat" || input.role === "viewer") {
    return DEFAULT_ROLE_CAPABILITIES[input.role].includes("cuti:create");
  }
  return false;
}
