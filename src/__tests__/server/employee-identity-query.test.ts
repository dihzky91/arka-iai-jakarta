import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
const { selectMock } = vi.hoisted(() => ({ selectMock: vi.fn() }));
vi.mock("@/server/db", () => ({ db: { select: selectMock } }));
import { employeeIdentity, activeEmployeeIdentity, employeeExists } from "@/server/lib/employee-identity";
import { users } from "@/server/db/schema";

const dialect = new PgDialect();

describe("EM-03 identity query", () => {
  it("restricts the master data query by employee identity, independently from roles and activation", () => {
    const query = dialect.sqlToQuery(employeeIdentity());
    expect(query.sql).toContain('"users"."account_kind"');
    expect(query.params).toEqual(["employee"]);
    expect(query.sql).not.toMatch(/role|is_active/);
  });
  it("restricts self-service to active employees", () => {
    const query = dialect.sqlToQuery(activeEmployeeIdentity()!);
    expect(query.sql).toContain('"users"."is_active"');
    expect(query.params).toEqual(["employee", true]);
  });
  it("binds immutable user ID and checks identity in the same query", async () => {
    const where = vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) });
    const from = vi.fn().mockReturnValue({ where });
    selectMock.mockReturnValue({ from });
    expect(await employeeExists("synthetic-admin", true)).toBe(false);
    expect(from).toHaveBeenCalledWith(users);
    const query = dialect.sqlToQuery(where.mock.calls[0]![0]);
    expect(query.params).toEqual(["synthetic-admin", "employee", true]);
  });
  it("retains inactive employees for historical management", async () => {
    const where = vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([{ id: "synthetic-former" }]) });
    selectMock.mockReturnValue({ from: vi.fn().mockReturnValue({ where }) });
    expect(await employeeExists("synthetic-former")).toBe(true);
    expect(dialect.sqlToQuery(where.mock.calls[0]![0]).params).toEqual(["synthetic-former", "employee"]);
  });
});
