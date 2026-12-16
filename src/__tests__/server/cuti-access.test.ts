import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { cutiVisibleTo, cutiAttachmentVisibleTo, cutiCcForUser, isOwnCutiAttachmentUrl } from "@/server/lib/cuti-access";

vi.mock("@/lib/env", () => ({ env: { STORAGE_ENV_PREFIX: "test" } }));

describe("Akses pengajuan cuti", () => {
  it("membatasi akses biasa ke pengajuan sendiri, tahap aktif, dan tembusan", () => {
    const scope = cutiVisibleTo("user-1", { role: "staff", roleId: null, isSuperAdmin: false, capabilities: ["cuti:view"] });
    expect(scope).toBeDefined();
    const query = new PgDialect().sqlToQuery(scope!);
    expect(query.sql).toContain('"pengajuan_cuti"."user_id"');
    expect(query.sql).toContain('"cuti_approval_steps"."approver_id"');
    expect(query.sql).toContain('"cuti_approval_steps"."step_order" = "pengajuan_cuti"."current_step"');
    expect(query.sql).toContain('"pengajuan_cuti"."cc_user_ids" @>');
    expect(query.params).toContain(JSON.stringify(["user-1"]));
    expect(query.params).toContain("draft");
  });

  it("tidak memberikan akses lampiran privat hanya karena CC", () => {
    const access = { role: "staff" as const, roleId: null, isSuperAdmin: false, capabilities: ["cuti:view"] as ("cuti:view")[] };
    const query = new PgDialect().sqlToQuery(cutiAttachmentVisibleTo("user-1", access)!);
    expect(query.sql).not.toContain("cc_user_ids");
    const ccQuery = new PgDialect().sqlToQuery(cutiCcForUser("user-1"));
    expect(ccQuery.params).toContain(JSON.stringify(["user-1"]));
  });

  it("mengizinkan akses lintas pemohon untuk approver dan pemegang izin view-all", () => {
    for (const capability of ["cuti:approve", "saldo_cuti:view_all"] as const) {
      expect(cutiVisibleTo("user-1", { role: "staff", roleId: null, isSuperAdmin: false, capabilities: [capability] })).toBeUndefined();
    }
  });

  it.each([
    "/api/files/test/cuti-lampiran/user-1/izin.pdf",
    "/api/files/hosted/test/cuti-lampiran/user-1/izin.pdf",
  ])("menerima URL privat milik pemohon %s", (url) => {
    expect(isOwnCutiAttachmentUrl(url, "user-1")).toBe(true);
    expect(isOwnCutiAttachmentUrl(url, "user-2")).toBe(false);
  });

  it.each([
    "/api/files/test/projects/user-1/izin.pdf",
    "/api/files/other/cuti-lampiran/user-1/izin.pdf",
    "https://example.invalid/cuti-lampiran/user-1/izin.pdf",
  ])("menolak URL di luar penyimpanan cuti pemohon %s", (url) => {
    expect(isOwnCutiAttachmentUrl(url, "user-1")).toBe(false);
  });
});
