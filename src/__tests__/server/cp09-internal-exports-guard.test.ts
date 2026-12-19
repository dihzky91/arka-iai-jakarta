import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * CP-09 R01/R02/R03: berkas "use server" menjadikan SETIAP ekspor sebagai endpoint publik.
 * Helper sinkronisasi kalender dan invalidasi cache harus tetap internal.
 */
const read = (p: string) => readFileSync(p, "utf8");

const FORBIDDEN_IN_USE_SERVER = [
  "createCalendarEvent",
  "syncDisposisiDeadline",
  "syncSuratKeluarEvent",
  "syncUjianEvent",
  "removeUjianEvent",
  "syncPenugasanPengawasEvent",
  "removePenugasanPengawasEvent",
  "syncAdminJagaEvent",
  "removeAdminJagaEvent",
  "syncJadwalAdminJagaEvent",
  "removeJadwalAdminJagaEvent",
  "syncProjectToCalendar",
  "removeProjectCalendarEvent",
];

describe("CP-09 R01-R03: helper internal tidak diekspos sebagai server action", () => {
  it("calendar.ts ('use server') tidak mengekspor helper sinkronisasi/penulisan generik", () => {
    const src = read("src/server/actions/calendar.ts");
    expect(src.startsWith('"use server"')).toBe(true);
    for (const name of FORBIDDEN_IN_USE_SERVER) {
      expect(src, name).not.toMatch(new RegExp(`export\\s+(async\\s+)?function\\s+${name}\\b`));
    }
  });

  it("helper internal berada di modul non-'use server' dan server-only", () => {
    const src = read("src/server/lib/calendar-sync.ts");
    expect(src).not.toMatch(/^\s*["']use server["']/m);
    expect(src).toContain('import "server-only"');
    for (const name of FORBIDDEN_IN_USE_SERVER.filter((n) => !n.includes("Project"))) {
      expect(src, name).toMatch(new RegExp(`export\\s+async\\s+function\\s+${name}\\b`));
    }
    expect(src).not.toMatch(/ProjectToCalendar|removeProjectCalendarEvent/);
  });

  it("revalidateDashboardTag tidak lagi diekspor dari statistics.ts ('use server')", () => {
    const stats = read("src/server/actions/statistics.ts");
    expect(stats).not.toMatch(/export\s+(async\s+)?function\s+revalidateDashboardTag/);
    const lib = read("src/server/lib/dashboard-revalidate.ts");
    expect(lib).toContain('import "server-only"');
    expect(lib).not.toMatch(/^\s*["']use server["']/m);
  });

  it("createManualCalendarEvent memaksa userId dari sesi (bukan input klien)", () => {
    const src = read("src/server/actions/calendar.ts");
    const body = src.slice(src.indexOf("export async function createManualCalendarEvent"));
    expect(body.slice(0, 300)).toContain("session.user.id");
    expect(body.slice(0, 2500)).toMatch(/userId,\s*\n\s*isPublic: input\.isPublic/);
  });
});
