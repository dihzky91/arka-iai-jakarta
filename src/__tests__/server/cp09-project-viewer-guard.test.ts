import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Kebijakan PO: pemegang `projects:view` boleh MEMBACA semua project, tidak boleh menulis.
 * `requireProjectViewer` hanya boleh dipakai pada fungsi baca; fungsi tulis tetap memakai
 * requireProjectMember/requireProjectRole.
 */
const FILES = [
  "project-core", "project-tasks", "project-resources", "project-content",
  "project-integrations", "project-integrations-ppl", "project-integrations-semnas",
  "ppl-evaluasi/project-sync", "ppl-evaluasi/project-embedded",
].map((f) => `src/server/actions/${f}.ts`);

const READ_NAME = /^(list|get)[A-Z]/;

describe("requireProjectViewer hanya untuk fungsi baca", () => {
  it.each(FILES)("%s", (file) => {
    const src = readFileSync(file, "utf8");
    const hits = [...src.matchAll(/^export\s+async\s+function\s+(\w+)/gm)];
    const offenders: string[] = [];
    hits.forEach((h, i) => {
      const end = i + 1 < hits.length ? hits[i + 1]!.index! : src.length;
      const body = src.slice(h.index!, end);
      if (/requireProjectViewer\(/.test(body) && !READ_NAME.test(h[1]!)) offenders.push(h[1]!);
    });
    expect(offenders).toEqual([]);
  });

  it("requireProjectMember/Role tetap dipakai oleh semua fungsi tulis yang dikenal", () => {
    const src = readFileSync("src/server/actions/project-tasks.ts", "utf8");
    for (const fn of ["createProjectTask", "createProjectMilestone"]) {
      const i = src.indexOf(`export async function ${fn}(`);
      const body = src.slice(i, src.indexOf("\nexport async function ", i + 10));
      expect(body, fn).toMatch(/requireProject(Member|Role)\(/);
      expect(body, fn).not.toMatch(/requireProjectViewer\(/);
    }
  });
});
