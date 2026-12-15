import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "@/lib/security/token-cipher";
import {
  canManageFolderAccess,
  canOrganizeFolder,
  canReadFolder,
  canUploadToFolder,
  pickHighestPermission,
} from "@/server/lib/dokumen-acl";
import {
  buildSpreadsheetDirectUrl,
  parseSpreadsheetId,
} from "@/server/lib/google-oauth";

describe("dokumen-acl helpers", () => {
  it("picks highest permission rank correctly", () => {
    expect(pickHighestPermission(["none", "read_only"])).toBe("read_only");
    expect(pickHighestPermission(["read_only", "upload_only", "upload_organize"])).toBe(
      "upload_organize",
    );
    expect(pickHighestPermission(["upload_organize", "full_access"])).toBe("full_access");
    expect(pickHighestPermission([])).toBe("none");
  });

  it("evaluates capability predicates accurately", () => {
    expect(canReadFolder("read_only")).toBe(true);
    expect(canReadFolder("upload_only")).toBe(false);
    expect(canUploadToFolder("upload_only")).toBe(true);
    expect(canUploadToFolder("read_only")).toBe(false);
    expect(canOrganizeFolder("upload_organize")).toBe(true);
    expect(canOrganizeFolder("upload_only")).toBe(false);
    expect(canManageFolderAccess("full_access")).toBe(true);
    expect(canManageFolderAccess("upload_organize")).toBe(false);
  });
});

describe("google-oauth & token-cipher helpers", () => {
  it("extracts spreadsheetId from full URL or raw ID", () => {
    expect(
      parseSpreadsheetId(
        "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0",
      ),
    ).toBe("1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms");
    expect(
      parseSpreadsheetId("1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"),
    ).toBe("1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms");
    expect(parseSpreadsheetId("invalid")).toBeNull();
  });

  it("builds the full editor URL", () => {
    expect(buildSpreadsheetDirectUrl("abc1234567890123")).toBe(
      "https://docs.google.com/spreadsheets/d/abc1234567890123/edit",
    );
  });

  it("encrypts and decrypts secrets roundtrip", () => {
    const encrypted = encryptSecret("GOCSPX-test-secret-value");
    expect(encrypted).not.toBe("GOCSPX-test-secret-value");
    expect(decryptSecret(encrypted)).toBe("GOCSPX-test-secret-value");
    expect(decryptSecret("invalid-payload")).toBe("");
  });
});
