import { describe, expect, it } from "vitest";
import { formatHonorariumClassReference, groupHonorariumClassReferences } from "@/lib/honorarium-class-reference";

const base = {
  kelasId: "kelas-1",
  programName: "Brevet C",
  namaKelas: "Brevet C Angkatan 25",
  angkatan: 25,
  classTypeName: "Weekend Pagi",
};

describe("honorarium class reference", () => {
  it("includes the actual cohort and schedule type without duplicating the name", () => {
    expect(formatHonorariumClassReference(base)).toBe("Brevet C Angkatan 25 · Weekend Pagi");
  });
  it("uses the structured cohort and program when absent from the master name", () => {
    expect(formatHonorariumClassReference({ ...base, namaKelas: "Kelas A" })).toBe("Brevet C · Kelas A · Angkatan 25 · Weekend Pagi");
  });
  it("does not duplicate a type included in the master name or invent an unknown cohort", () => {
    expect(formatHonorariumClassReference({ ...base, namaKelas: "Brevet C Weekend Pagi", angkatan: null })).toBe("Brevet C Weekend Pagi");
  });
  it("deduplicates repeated sessions per class ID and keeps different types and instructors separate", () => {
    const rows = [
      { ...base, instructor: "a" },
      { ...base, instructor: "a" },
      { ...base, kelasId: "kelas-2", classTypeName: "Weekend Siang", instructor: "a" },
      { ...base, instructor: "b" },
    ];
    const result = groupHonorariumClassReferences(rows, (row) => row.instructor);
    expect(result.get("a")).toEqual(["Brevet C Angkatan 25 · Weekend Pagi", "Brevet C Angkatan 25 · Weekend Siang"]);
    expect(result.get("b")).toEqual(["Brevet C Angkatan 25 · Weekend Pagi"]);
  });
});
