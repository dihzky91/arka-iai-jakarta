import { describe, expect, it } from "vitest";
import {
  buildHasFutureExamMap,
  isKelasLewat,
} from "@/lib/jadwal-ujian/ketersediaan-kelas";

const TODAY = "2026-11-18";

describe("buildHasFutureExamMap", () => {
  it("menandai kelas true jika punya ujian hari ini atau setelahnya", () => {
    const map = buildHasFutureExamMap(
      [
        { kelasId: "a", tanggalUjian: "2026-11-17" },
        { kelasId: "a", tanggalUjian: "2026-11-18" },
        { kelasId: "b", tanggalUjian: "2026-11-19" },
      ],
      TODAY,
    );

    expect(map.get("a")).toBe(true);
    expect(map.get("b")).toBe(true);
  });

  it("menandai kelas false jika semua ujiannya sudah lewat", () => {
    const map = buildHasFutureExamMap(
      [
        { kelasId: "a", tanggalUjian: "2026-05-24" },
        { kelasId: "a", tanggalUjian: "2026-11-17" },
      ],
      TODAY,
    );

    expect(map.get("a")).toBe(false);
  });

  it("tidak menambahkan kelas yang belum punya ujian", () => {
    const map = buildHasFutureExamMap([], TODAY);
    expect(map.has("a")).toBe(false);
  });
});

describe("isKelasLewat", () => {
  it("false untuk kelas tanpa ujian", () => {
    expect(isKelasLewat(0, false)).toBe(false);
  });

  it("false untuk kelas yang masih punya ujian ke depan", () => {
    expect(isKelasLewat(5, true)).toBe(false);
  });

  it("true untuk kelas yang seluruh ujiannya sudah lewat", () => {
    expect(isKelasLewat(2, false)).toBe(true);
  });
});
