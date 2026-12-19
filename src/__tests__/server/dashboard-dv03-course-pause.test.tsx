import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CoursePauseNotice } from "@/components/jadwal-otomatis/CoursePauseNotice";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { db } from "@/server/db";

vi.mock("@/server/actions/auth", () => ({ getCurrentUserAccess: vi.fn() }));
vi.mock("@/server/db", () => ({ db: { select: vi.fn() } }));

const rows = [{ id: "j1", kelasId: null, name: null, start: "2026-12-24", end: "2027-01-02" }];
const access = (capabilities: string[]) =>
  vi.mocked(getCurrentUserAccess).mockResolvedValue({ isSuperAdmin: false, capabilities } as never);
const html = async () => {
  const element = await CoursePauseNotice({ compact: true });
  return element ? renderToStaticMarkup(element) : null;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.select).mockReturnValue({
    from: () => ({ leftJoin: () => ({ where: async () => rows }) }),
  } as never);
});

describe("CompactCoursePauseBanner", () => {
  it("tidak tampil dan tidak membaca DB tanpa capability", async () => {
    access(["projects:view"]);
    await expect(html()).resolves.toBeNull();
    expect(db.select).not.toHaveBeenCalled();
  });

  it.each(["jadwal_pelatihan:view", "jadwal_ujian:view", "course_logbook:view"])("tampil ringkas untuk %s", async (capability) => {
    access([capability]);
    const output = await html();
    expect(output).toContain("<details");
    expect(output).not.toContain("<details open");
    expect(output).toContain("Jeda Kegiatan Kursus");
    expect(output).toContain("Aktif kembali 2027-01-03");
  });

  // DB tiruan menerapkan batas tanggal dari kondisi query (dua parameter terakhir).
  it.each([
    ["berakhir kemarin", "2026-12-10", "2026-12-17", false],
    ["berakhir hari ini", "2026-12-10", "2026-12-18", true],
    ["mulai mendatang", "2026-12-22", "2026-12-30", true],
  ])("CP03-REV-02: jeda %s", async (_name, start, end, shown) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T04:00:00Z"));
    vi.mocked(db.select).mockReturnValue({
      from: () => ({
        leftJoin: () => ({
          where: async (condition: SQL) => {
            const [latestStart, earliestEnd] = new PgDialect().sqlToQuery(condition).params.slice(-2) as string[];
            return start <= latestStart! && end >= earliestEnd! ? [{ ...rows[0], start, end }] : [];
          },
        }),
      }),
    } as never);
    access(["jadwal_pelatihan:view"]);
    expect((await html()) !== null).toBe(shown);
    vi.useRealTimers();
  });
});
