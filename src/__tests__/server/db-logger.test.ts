import { describe, expect, it, vi } from "vitest";
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, (...args: unknown[]) => void>() }));
vi.mock("@neondatabase/serverless", () => ({
  neonConfig: {},
  Pool: class {
    on(event: string, callback: (...args: unknown[]) => void) { listeners.set(event, callback); }
  },
}));
vi.mock("drizzle-orm/neon-serverless", () => ({ drizzle: vi.fn(() => ({})) }));
vi.mock("ws", () => ({ default: class {} }));

describe("Neon pool logger", () => {
  it("does not serialize sensitive values in error payloads", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await import("@/server/db");
      listeners.get("error")?.(new Error("postgresql://user:synthetic-secret@host/db"));
      expect(log).toHaveBeenCalledWith("[db] Neon pool connection error");
      expect(JSON.stringify(log.mock.calls)).not.toContain("synthetic-secret");
    } finally { log.mockRestore(); }
  });
});
