// @vitest-environment node
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const source = readFileSync("public/sw.js", "utf8");
const fetchMock = vi.fn();
const cacheMock = { match: vi.fn(), open: vi.fn() };
let listener: (event: { request: { method: string; mode: string; url: string }; respondWith: ReturnType<typeof vi.fn> }) => void;

beforeEach(() => {
  vi.resetAllMocks();
  vm.runInNewContext(source, {
    self: {
      location: { origin: "https://stg.example.test" },
      addEventListener: (name: string, cb: typeof listener) => { if (name === "fetch") listener = cb; },
    },
    fetch: fetchMock,
    caches: cacheMock,
    URL,
    Response,
  });
});
function send(path: string, method = "GET", mode = "navigate") {
  const request = { method, mode, url: new URL(path, "https://stg.example.test").href };
  const respondWith = vi.fn();
  listener({ request, respondWith });
  return { request, respondWith };
}
describe("CP-08C PWA offline safety", () => {
  it("returns a generic no-store offline page only on network failure", async () => {
    fetchMock.mockRejectedValue(new Error("network offline"));
    const { request, respondWith } = send("/dashboard?private=secret");
    const response: Response = await respondWith.mock.calls[0]![0];
    expect(fetchMock).toHaveBeenCalledWith(request, { cache: "no-store" });
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const html = await response.text();
    expect(html).toContain("Anda sedang offline");
    expect(html).toContain("Coba lagi");
    expect(html).not.toContain("secret");
    expect(cacheMock.match).not.toHaveBeenCalled();
    expect(cacheMock.open).not.toHaveBeenCalled();
  });
  it("preserves successful and rejected authorization responses", async () => {
    for (const status of [200, 403]) {
      const serverResponse = new Response("server", { status });
      fetchMock.mockResolvedValue(serverResponse);
      const { respondWith } = send("/dashboard");
      expect(await respondWith.mock.calls[0]![0]).toBe(serverResponse);
    }
    expect(cacheMock.open).not.toHaveBeenCalled();
  });
  it("does not intercept API, RSC or mutation requests", () => {
    for (const [path, method, mode] of [["/api/auth/session", "GET", "navigate"], ["/dashboard?_rsc=x", "GET", "cors"], ["/dashboard", "POST", "navigate"], ["https://other.test/", "GET", "navigate"]] as const) {
      expect(send(path, method, mode).respondWith).not.toHaveBeenCalled();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
