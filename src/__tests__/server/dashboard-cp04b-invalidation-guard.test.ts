import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard statis (bukan uji runtime): setiap file yang menulis sumber agenda harus memanggil invalidasi tag.
 * Menangkap regresi bila hook invalidasi terhapus. Tidak menggantikan uji integrasi runtime.
 */
const root = join(process.cwd(), "src/server/actions");
const agendaWriters = [
  "calendar.ts", "cuti.ts", "lembur.ts", "penugasan.ts",
  "jadwal-otomatis/assignments.ts", "jadwal-otomatis/course-pauses.ts", "jadwal-otomatis/forceMajeure.ts",
  "jadwal-otomatis/holidays.ts", "jadwal-otomatis/kelasOtomatis.ts",
];
const projectWriters = ["project-core.ts", "project-tasks.ts", "ppl-evaluasi/project-sync.ts"];

describe("CP-04B — hook invalidasi cache agenda", () => {
  it.each(agendaWriters)("%s memanggil updateTag(DASHBOARD_TAGS.agenda)", (file) => {
    const src = readFileSync(join(root, file), "utf8");
    expect(src).toMatch(/(updateTag|revalidateDashboardTag)\(DASHBOARD_TAGS\.agenda\)/);
  });
  it.each(projectWriters)("%s memanggil updateTag(DASHBOARD_TAGS.projects)", (file) => {
    expect(readFileSync(join(root, file), "utf8")).toMatch(/updateTag\(DASHBOARD_TAGS\.projects\)/);
  });
  it("jumlah titik invalidasi pada sumber HR tidak berkurang", () => {
    const count = (f: string, re: RegExp) => (readFileSync(join(root, f), "utf8").match(re) ?? []).length;
    expect(count("lembur.ts", /updateTag\(DASHBOARD_TAGS\.agenda\)/g)).toBe(4);
    expect(count("penugasan.ts", /updateTag\(DASHBOARD_TAGS\.agenda\)/g)).toBe(8);
    expect(count("cuti.ts", /revalidateDashboardTag\(DASHBOARD_TAGS\.agenda\)/g)).toBe(3);
  });
});
