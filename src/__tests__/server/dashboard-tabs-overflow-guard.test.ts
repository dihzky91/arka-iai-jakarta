import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";

/**
 * Regresi: TabsList dasar memakai `sm:justify-center`. Pada daftar tab yang bisa digeser, rata tengah
 * memotong tab pertama ("Ringkasan") di sisi kiri pada lebar >= 640px (mis. tablet 768px).
 */
describe("DashboardTabs: tab pertama tidak boleh terpotong", () => {
  it("kelas gabungan TabsList tidak menyisakan sm:justify-center", () => {
    const src = readFileSync("src/components/dashboard/DashboardTabs.tsx", "utf8");
    const m = src.match(/<TabsList\s+className="([^"]+)"/);
    expect(m).not.toBeNull();
    // Kelas dasar dibaca dari komponen sebenarnya, bukan string yang di-hard-code.
    const tabsSrc = readFileSync("src/components/ui/tabs.tsx", "utf8");
    const bm = tabsSrc.match(/tabsListVariants\s*=\s*cva\(\s*"([^"]+)"/);
    expect(bm).not.toBeNull();
    const base = bm![1];
    const merged = cn(base, m![1]);
    expect(merged).not.toContain("sm:justify-center");
    expect(merged).toContain("sm:justify-start");
  });
});
