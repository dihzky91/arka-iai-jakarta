import { describe, expect, it } from "vitest";
import { ACCOUNT_KINDS, isActiveEmployeeAccount, isEmployeeAccount } from "@/lib/account-kind";
import { accountKindEnum, users } from "@/server/db/schema";

describe("EM-02 employee identity classification", () => {
  it("keeps the schema vocabulary in sync with the policy", () => {
    expect(accountKindEnum.enumValues).toEqual(ACCOUNT_KINDS);
    expect(users.accountKind.notNull).toBe(true);
    expect(users.accountKind.default).toBe("unclassified");
  });

  it.each(ACCOUNT_KINDS)("classifies %s without granting access based on a role", (accountKind) => {
    expect(isEmployeeAccount({ accountKind })).toBe(accountKind === "employee");
    expect(isActiveEmployeeAccount({ accountKind, isActive: true })).toBe(accountKind === "employee");
  });

  it.each([false, null, undefined])("retains employee identity but denies self-service for inactive state %s", (isActive) => {
    expect(isEmployeeAccount({ accountKind: "employee" })).toBe(true);
    expect(isActiveEmployeeAccount({ accountKind: "employee", isActive })).toBe(false);
  });

  it.each([null, undefined])("fails closed for missing classification %s", (accountKind) => {
    expect(isEmployeeAccount({ accountKind })).toBe(false);
    expect(isActiveEmployeeAccount({ accountKind, isActive: true })).toBe(false);
  });

  it("does not infer employee identity from an administrative privilege", () => {
    const systemAdministrator = { accountKind: "system" as const, isActive: true, isSuperAdmin: true, role: "admin" };
    const employeeAdministrator = { ...systemAdministrator, accountKind: "employee" as const };
    expect(isActiveEmployeeAccount(systemAdministrator)).toBe(false);
    expect(isActiveEmployeeAccount(employeeAdministrator)).toBe(true);
  });
});
