import { describe, expect, it } from "vitest";
import { validateDv06LocalUrl } from "../integration/dv06-local-db";

describe("DV06 disposable database guard", () => {
  it("skips when not configured", () => expect(validateDv06LocalUrl(undefined, undefined)).toBeUndefined());
  it("allows explicitly opted-in dedicated loopback database", () => {
    const url = "postgresql://user:pass@127.0.0.1:5432/arka_dv06_test_1";
    expect(validateDv06LocalUrl(url, "1")).toBe(url);
    expect(() => validateDv06LocalUrl(url, undefined)).toThrow();
  });
  it.each([
    "postgresql://user:pass@remote.example:5432/arka_dv06_test",
    "postgresql://user:pass@remote.example:5432/arka_dv06_test?x=@127.0.0.1:",
    "postgresql://user:pass@127.0.0.1:5432/arka_dv06_test?host=remote.example",
    "postgresql://user:pass@127.0.0.1:5432/arka",
    "postgresql://user:pass@127.0.0.1/arka_dv06_test",
  ])("rejects unsafe URL %s", (url) => expect(() => validateDv06LocalUrl(url, "1")).toThrow());
});
