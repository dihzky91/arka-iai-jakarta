import { describe, expect, it } from "vitest";
import { canCreateLeave, type LeaveEligibilityInput } from "@/lib/rbac/leave-eligibility";

const base: LeaveEligibilityInput = {
  accountKind: "employee", isActive: true, isSuperAdmin: false, role: "staff", roleId: null,
  extraRoleIds: [], createRoleIds: new Set([4]),
};
describe("leave eligibility independent of schedules", () => {
  it("uses legacy staff fallback but honors revoke", () => {
    expect(canCreateLeave(base)).toBe(true);
    expect(canCreateLeave({ ...base, createOverride: "revoke" })).toBe(false);
  });
  it("honors dynamic roles instead of legacy fallback", () => {
    expect(canCreateLeave({ ...base, roleId: 3 })).toBe(false);
    expect(canCreateLeave({ ...base, roleId: 3, extraRoleIds: [4] })).toBe(true);
    expect(canCreateLeave({ ...base, roleId: 4, createOverride: "revoke" })).toBe(false);
    expect(canCreateLeave({ ...base, roleId: 3, createOverride: "grant" })).toBe(true);
  });
  it("never allocates for inactive users; ordinary admin needs explicit permission", () => {
    expect(canCreateLeave({ ...base, isActive: false, isSuperAdmin: true })).toBe(false);
    expect(canCreateLeave({ ...base, role: "admin", createOverride: "revoke" })).toBe(false);
    expect(canCreateLeave({ ...base, isSuperAdmin: true })).toBe(true);
    expect(canCreateLeave({ ...base, role: "viewer" })).toBe(false);
    expect(canCreateLeave({ ...base, role: "admin", roleId: 4 })).toBe(true);
  });
  it.each(["system", "test", "non_employee", "unclassified"] as const)("never grants leave to %s even with superadmin", (accountKind) => {
    expect(canCreateLeave({ ...base, accountKind, isSuperAdmin: true })).toBe(false);
    expect(canCreateLeave({ ...base, accountKind, createOverride: "grant" })).toBe(false);
  });
});
