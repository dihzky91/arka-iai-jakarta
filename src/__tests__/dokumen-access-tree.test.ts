import { describe, expect, it } from "vitest";
import { computeFolderPermissions } from "@/lib/dokumen-permissions";
import {
  matchesMagicBytes,
  resolveDokumenFileType,
  signUploadClaim,
  verifyUploadClaim,
} from "@/server/lib/dokumen-upload";

const folder = (id: string, parentId: string | null, extra = {}) => ({
  id,
  parentId,
  isPublicRead: false,
  createdBy: "other",
  ...extra,
});

describe("computeFolderPermissions", () => {
  it("gives a subfolder its own rule on top of the inherited one", () => {
    const perms = computeFolderPermissions({
      folders: [
        folder("root", null, { isPublicRead: true }),
        folder("child", "root"),
        folder("private", null),
      ],
      rules: [{ folderId: "child", permission: "full_access" }],
      userId: "u",
      manageAll: false,
    });
    expect([perms.get("root"), perms.get("child"), perms.get("private")]).toEqual([
      "read_only",
      "full_access",
      "none",
    ]);
  });

  it("does not loop on a parent cycle", () => {
    const perms = computeFolderPermissions({
      folders: [folder("a", "b"), folder("b", "a")],
      rules: [],
      userId: "u",
      manageAll: false,
    });
    expect(perms.get("a")).toBe("none");
  });
});

describe("dokumen upload validation", () => {
  it("rejects scriptable types and mismatched content", () => {
    expect(resolveDokumenFileType("logo.svg")).toBeNull();
    expect(matchesMagicBytes(Buffer.from("<html>"), "a.pdf")).toBe(false);
    expect(matchesMagicBytes(Buffer.from("%PDF-1.7"), "a.PDF")).toBe(true);
  });

  it("rejects tampered or expired tickets", () => {
    const claim = {
      key: "k",
      folderId: null,
      userId: "u",
      name: "a.pdf",
      mimeType: "application/pdf",
      size: 1,
      exp: Math.floor(Date.now() / 1000) + 60,
    };
    const token = signUploadClaim(claim);
    expect(verifyUploadClaim(token)).toEqual(claim);
    expect(verifyUploadClaim(`x${token}`)).toBeNull();
    expect(verifyUploadClaim(signUploadClaim({ ...claim, exp: 0 }))).toBeNull();
  });
});
