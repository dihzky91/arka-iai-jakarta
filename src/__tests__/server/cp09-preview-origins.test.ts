import { describe, expect, it } from "vitest";
import { previewDeploymentOrigins } from "@/server/lib/preview-origins";
import { isForbiddenError } from "@/lib/forbidden-error";

const env = (e: Record<string, string | undefined>) => e as unknown as NodeJS.ProcessEnv;

describe("CP-09B QA-F09 — origin preview Vercel", () => {
  it("hanya mengizinkan host persis deployment pada environment preview", () => {
    expect(
      previewDeploymentOrigins(env({ VERCEL_ENV: "preview", VERCEL_URL: "arka-abc123-team.vercel.app", VERCEL_BRANCH_URL: "arka-git-feat-team.vercel.app" })),
    ).toEqual(["https://arka-abc123-team.vercel.app", "https://arka-git-feat-team.vercel.app"]);
  });
  it("tidak menambah origin di production, development, atau tanpa VERCEL_ENV", () => {
    for (const VERCEL_ENV of ["production", "development", undefined]) {
      expect(previewDeploymentOrigins(env({ VERCEL_ENV, VERCEL_URL: "arka-abc123-team.vercel.app" }))).toEqual([]);
    }
  });
  it("menolak host bukan *.vercel.app, bernilai kosong, atau berisi path/skema/wildcard", () => {
    for (const bad of ["evil.example.com", "", "https://x.vercel.app", "x.vercel.app/path", "*.vercel.app", "a b.vercel.app"]) {
      expect(previewDeploymentOrigins(env({ VERCEL_ENV: "preview", VERCEL_URL: bad })), bad).toEqual([]);
    }
  });
});

describe("CP-09B QA-F17 — pemetaan Forbidden", () => {
  it("hanya Error('Forbidden') yang dipetakan ke Akses Ditolak", () => {
    expect(isForbiddenError(new Error("Forbidden"))).toBe(true);
    expect(isForbiddenError(new Error("Unauthorized"))).toBe(false);
    expect(isForbiddenError(new Error("connection reset"))).toBe(false);
    expect(isForbiddenError("Forbidden")).toBe(false);
    expect(isForbiddenError(null)).toBe(false);
  });
});
