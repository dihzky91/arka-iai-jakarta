import { beforeEach, describe, expect, it, vi } from "vitest";

const results: unknown[][] = [];
const chain: unknown[] = [];

vi.mock("@/server/db", () => {
  const query = () => {
    const rows = results.shift() ?? [];
    const builder = {
      from: () => builder,
      where: () => builder,
      limit: () => builder,
      then: (resolve: (value: unknown[]) => unknown) => resolve(rows),
    };
    return builder;
  };
  return { db: { select: query, execute: async () => ({ rows: chain }) } };
});

import { canReadDokumenStorageKey } from "@/server/lib/dokumen-acl";

const params = { userId: "u1", manageAll: false, storageKey: "dev/dokumen-repo/f1/a.pdf" };
const folder = { id: "f1", parent_id: null, name: "Privat", is_public_read: false, created_by: "u2" };

describe("canReadDokumenStorageKey", () => {
  beforeEach(() => {
    results.length = 0;
    chain.length = 0;
  });

  it("rejects a key without a database record, even for managers", async () => {
    results.push([]);
    expect(await canReadDokumenStorageKey({ ...params, manageAll: true })).toBe(false);
  });

  it("rejects a private folder without a matching rule", async () => {
    results.push([{ folderId: "f1" }], [{ divisiId: 1 }], []);
    chain.push(folder);
    expect(await canReadDokumenStorageKey(params)).toBe(false);
  });

  it("allows a user with a matching divisi rule", async () => {
    results.push(
      [{ folderId: "f1" }],
      [{ divisiId: 1 }],
      [{ targetType: "divisi", targetId: "1", permission: "read_only" }],
    );
    chain.push(folder);
    expect(await canReadDokumenStorageKey(params)).toBe(true);
  });
});
