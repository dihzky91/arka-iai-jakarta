import { describe, expect, it } from "vitest";
import { canOpenFolder, canReadFolder, canUploadToFolder, pickHighestPermission } from "@/lib/dokumen-permissions";
import { buildDesiredShares, planShareChanges } from "@/server/lib/google-drive-share";

describe("upload_only", () => {
  it("keeps read access when combined with read_only", () => {
    const perm = pickHighestPermission(["read_only", "upload_only"]);
    expect(canReadFolder(perm)).toBe(true);
    expect(canUploadToFolder(perm)).toBe(true);
  });

  it("can open and upload but not read on its own", () => {
    expect(canOpenFolder("upload_only")).toBe(true);
    expect(canReadFolder("upload_only")).toBe(false);
  });
});

describe("drive sharing", () => {
  const users = [
    { id: "owner", email: "Owner@x.id", divisiId: null, isActive: true },
    { id: "a", email: "a@x.id", divisiId: 1, isActive: true },
    { id: "b", email: "b@x.id", divisiId: 2, isActive: true },
    { id: "off", email: "off@x.id", divisiId: 1, isActive: false },
  ];

  it("maps rules to Drive roles and skips inactive users", () => {
    const desired = buildDesiredShares({
      users,
      createdBy: "owner",
      isPublicRead: false,
      rules: [{ targetType: "divisi", targetId: "1", permission: "view" }],
    });
    expect([...desired]).toEqual([["owner@x.id", "writer"], ["a@x.id", "reader"]]);
  });

  it("revokes ARKA users but leaves the file owner and outsiders alone", () => {
    const plan = planShareChanges(
      [
        { id: "1", type: "user", role: "owner", emailAddress: "a@x.id" },
        { id: "2", type: "user", role: "writer", emailAddress: "b@x.id" },
        { id: "3", type: "user", role: "writer", emailAddress: "luar@gmail.com" },
      ],
      new Map(),
      new Set(["a@x.id", "b@x.id"]),
    );
    expect(plan.remove.map((r) => r.email)).toEqual(["b@x.id"]);
    expect(plan.create).toEqual([]);
  });
});
