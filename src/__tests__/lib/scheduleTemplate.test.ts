import { describe, expect, it } from "vitest";
import {
  addDaysToIsoDate,
  buildScheduleAnnouncementTitle,
  buildScheduleMemoHtml,
  formatTanggalIndonesiaPanjang,
  joinNamaKelas,
} from "@/lib/announcements/scheduleTemplate";

describe("scheduleTemplate helpers", () => {
  it("adds 30 days accurately across month and year boundaries", () => {
    expect(addDaysToIsoDate("2026-10-13", 30)).toBe("2026-11-12");
    expect(addDaysToIsoDate("2026-12-06", 30)).toBe("2027-01-05");
  });

  it("formats Indonesian long dates", () => {
    expect(formatTanggalIndonesiaPanjang("2026-10-13")).toBe("13 Oktober 2026");
  });

  it("joins 1, 2, or 3+ class names cleanly", () => {
    expect(joinNamaKelas(["Brevet AB 250"])).toBe("Brevet AB 250");
    expect(joinNamaKelas(["Brevet AB 251 RP", "252 RSi"])).toBe(
      "Brevet AB 251 RP dan 252 RSi",
    );
    expect(joinNamaKelas(["AB 246", "AB 247", "BFA 22"])).toBe(
      "AB 246, AB 247, dan BFA 22",
    );
  });

  it("builds schedule titles for pengawas, admin jaga, and combined modes", () => {
    expect(
      buildScheduleAnnouncementTitle({
        kelasNames: ["Brevet C 32 Reguler Pagi Virtual"],
        includePengawas: true,
        includeAdminJaga: false,
      }),
    ).toBe("Jadwal Pengawas Ujian Brevet C 32 Reguler Pagi Virtual");

    expect(
      buildScheduleAnnouncementTitle({
        kelasNames: ["Brevet AB 250 R. Sore Virtual"],
        includePengawas: true,
        includeAdminJaga: true,
      }),
    ).toBe("Jadwal Pengawas Ujian dan Lembur Admin Brevet AB 250 R. Sore Virtual");

    expect(
      buildScheduleAnnouncementTitle({
        kelasNames: ["Brevet AB 250 R. Sore Virtual"],
        includePengawas: false,
        includeAdminJaga: true,
      }),
    ).toBe("Jadwal Lembur Admin Brevet AB 250 R. Sore Virtual");
  });

  it("renders INTRA-style memo card HTML with default ME signature and HTML escaping", () => {
    const html = buildScheduleMemoHtml({
      title: "Jadwal Pengawas Ujian <Test>",
      dateIso: "2026-10-13",
      includePengawas: true,
      includeAdminJaga: true,
    });

    expect(html).toContain("Jadwal Ujian Terbaru");
    expect(html).toContain("Jakarta, 13 Oktober 2026");
    expect(html).toContain("Dear All,");
    expect(html).toContain("Jadwal Pengawas Ujian &lt;Test&gt;");
    expect(html).toContain("Terima kasih atas perhatian dan kerja samanya.");
    expect(html).toContain(">ME<");
  });
});
