import { describe, expect, it } from "vitest";
import { deriveKelasStatus } from "@/lib/jadwal-otomatis/kelas-status";

const TODAY = "2026-11-18";

function row(overrides: Partial<Parameters<typeof deriveKelasStatus>[0]> = {}) {
  return {
    status: "active",
    totalSessions: 5,
    startDate: "2026-11-01",
    endDate: "2026-12-01",
    ...overrides,
  };
}

describe("deriveKelasStatus", () => {
  it("mengutamakan status cancelled", () => {
    expect(deriveKelasStatus(row({ status: "cancelled" }), TODAY)).toBe(
      "cancelled",
    );
  });

  it("mengutamakan status completed", () => {
    expect(deriveKelasStatus(row({ status: "completed" }), TODAY)).toBe(
      "completed",
    );
  });

  it("menjadi draft jika belum punya sesi", () => {
    expect(deriveKelasStatus(row({ totalSessions: 0 }), TODAY)).toBe("draft");
  });

  it("menjadi completed jika tanggal selesai sudah lewat", () => {
    expect(
      deriveKelasStatus(
        row({ startDate: "2026-09-01", endDate: "2026-10-01" }),
        TODAY,
      ),
    ).toBe("completed");
  });

  it("menjadi ongoing jika hari ini berada dalam periode", () => {
    expect(deriveKelasStatus(row(), TODAY)).toBe("ongoing");
  });

  it("menjadi scheduled jika periode belum dimulai", () => {
    expect(
      deriveKelasStatus(
        row({ startDate: "2026-12-01", endDate: "2027-01-01" }),
        TODAY,
      ),
    ).toBe("scheduled");
  });

  it("menganggap tanggal mulai = hari ini sebagai ongoing", () => {
    expect(
      deriveKelasStatus(
        row({ startDate: TODAY, endDate: "2026-12-01" }),
        TODAY,
      ),
    ).toBe("ongoing");
  });
});
