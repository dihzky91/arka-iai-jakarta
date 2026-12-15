import { describe, expect, it } from "vitest";
import { classifyHolidaySummary, parseIcsHolidays } from "@/lib/ics-holiday-parser";

describe("ics-holiday-parser", () => {
  it("mengklasifikasikan ringkasan cuti bersama vs libur nasional", () => {
    expect(classifyHolidaySummary("Cuti Bersama Idul Fitri 1447 H")).toBe("cuti_bersama");
    expect(classifyHolidaySummary("Hari Raya Nyepi")).toBe("national_holiday");
  });

  it("mem-parse VEVENT satu hari, rentang multi-hari, line folding, dan filter tahun", () => {
    const sampleIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20260101",
      "DTEND;VALUE=DATE:20260102",
      "SUMMARY:Tahun Baru Masehi",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20260520",
      "DTEND;VALUE=DATE:20260522",
      "SUMMARY:Cuti Bersama Idul",
      "  Fitri\\, 1447 H",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20270101",
      "DTEND;VALUE=DATE:20270102",
      "SUMMARY:Tahun Baru 2027",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const result = parseIcsHolidays(sampleIcs, 2026);
    expect(result).toEqual([
      {
        tanggal: "2026-01-01",
        keterangan: "Tahun Baru Masehi",
        suggestedJenis: "national_holiday",
      },
      {
        tanggal: "2026-05-20",
        keterangan: "Cuti Bersama Idul Fitri, 1447 H",
        suggestedJenis: "cuti_bersama",
      },
      {
        tanggal: "2026-05-21",
        keterangan: "Cuti Bersama Idul Fitri, 1447 H",
        suggestedJenis: "cuti_bersama",
      },
    ]);
  });
});
