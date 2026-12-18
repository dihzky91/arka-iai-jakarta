import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { TodayAgendaWidget } from "@/components/dashboard/TodayAgendaWidget";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const read = (p: string) => readFileSync(`${process.cwd()}/src/${p}`, "utf8");

describe("DV-05 responsif, touch target, motion, kontras", () => {
  it("daftar aktivitas memakai kolom minmax(0,1fr) agar judul panjang tidak melebarkan halaman", () => {
    expect(read("components/dashboard/DashboardActivityList.tsx")).toContain("grid grid-cols-1 gap-3");
  });

  it("tautan detail, tab, drawer dan banner PWA memenuhi 44px di bawah lg (px, bukan rem: root 14.4px)", () => {
    for (const f of [
      "components/dashboard/DashboardActivityList.tsx",
      "components/dashboard/DashboardSection.tsx",
      "components/dashboard/DashboardTabs.tsx",
      "components/dashboard/ProjectsOverviewWidget.tsx",
      "components/dashboard/KepegawaianWidget.tsx",
      "components/dashboard/KeuanganWidget.tsx",
      "components/dashboard/DashboardCustomizeDrawer.tsx",
      "components/pwa/PwaInstallPrompt.tsx",
    ]) {
      expect(read(f), f).toContain("max-lg:min-h-[44px]".replace("min-h-", f.includes("Pwa") ? "h-" : "min-h-"));
    }
    expect(read("components/dashboard/DashboardWidgetGrid.tsx")).toContain("min-h-[44px] items-center gap-3 rounded-xl px-2.5");
    expect(read("components/notifications/NotificationBell.tsx")).toContain("max-lg:size-[44px]");
  });

  it("banner PWA desktop berada di atas tombol chat mengambang (tidak bertabrakan)", () => {
    expect(read("components/pwa/PwaInstallPrompt.tsx")).toContain("lg:bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.5rem)]");
  });

  it("reduced motion: skeleton, hover MetricCard, dan transisi tab menghormati preferensi", () => {
    expect(read("components/ui/skeleton.tsx")).toContain("motion-reduce:animate-none");
    expect(read("components/ui/skeleton.tsx")).not.toContain("max-md:motion-reduce");
    expect(read("components/dashboard/DashboardTabs.tsx")).toContain('reducedMotion="user"');
    expect(read("components/dashboard/MetricCard.tsx")).toContain("useReducedMotion");
  });

  it("preset terang dengan primary cerah memakai teks gelap di atas primary (kontras ≥4.5:1)", () => {
    const css = read("styles/globals.css");
    for (const t of ["emerald", "amber", "teal", "solarized"]) {
      const i = css.indexOf(`[data-theme="${t}"] {`);
      const block = css.slice(i, css.indexOf("}", i));
      expect(block, t).not.toMatch(/--primary-foreground: hsl\(0 0% 100%\)/);
    }
  });

  it("Agenda Hari Ini memformat tanggal akhir multi-hari secara manusiawi (bukan ISO)", () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
    const shift = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000);
    const start = shift(-2).toISOString().slice(0, 10);
    // Tanggal akhir diturunkan dari "hari ini WIB" yang sama dengan widget, bukan tanggal tetap.
    const end = shift(3).toISOString().slice(0, 10);
    const expected = shift(3).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
    const el = document.createElement("div");
    const root = createRoot(el);
    act(() => {
      root.render(
        <TodayAgendaWidget
          agenda={{
            today: [{ id: "cuti:1", source: "cuti", title: "Cuti Tahunan", startDate: start, endDate: end, startTime: null, endTime: null, allDay: true, href: null }],
            upcoming: [], todayCount: 1, todayCountExact: true,
          } as never}
        />,
      );
    });
    expect(el.textContent).toContain(`Berlangsung hingga ${expected}`);
    expect(el.textContent).not.toContain(end);
    act(() => root.unmount());
  });

  it("Agenda Hari Ini deterministik lintas pergantian tahun WIB (jam sistem dibekukan)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      // 2026-12-31 20:00Z = 2027-01-01 03:00 WIB → "hari ini" WIB sudah 2027-01-01.
      vi.setSystemTime(new Date("2026-12-31T20:00:00.000Z"));
      const el = document.createElement("div");
      const root = createRoot(el);
      act(() => {
        root.render(
          <TodayAgendaWidget
            agenda={{
              today: [{ id: "cuti:2", source: "cuti", title: "Cuti Akhir Tahun", startDate: "2026-12-30", endDate: "2027-01-03", startTime: null, endTime: null, allDay: true, href: null }],
              upcoming: [], todayCount: 1, todayCountExact: true,
            } as never}
          />,
        );
      });
      expect(el.textContent).toContain("Berlangsung hingga 3 Jan");
      act(() => root.unmount());
    } finally {
      vi.useRealTimers();
    }
  });

  it("DV-06: tablet berpointer sentuh (≥1024px) memakai target 44px lewat variant pointer-coarse", () => {
    for (const f of [
      "components/dashboard/DashboardActivityList.tsx",
      "components/dashboard/DashboardSection.tsx",
      "components/dashboard/DashboardTabs.tsx",
      "components/dashboard/DashboardCustomizeDrawer.tsx",
      "components/pwa/PwaInstallPrompt.tsx",
      "components/notifications/NotificationBell.tsx",
    ]) {
      expect(read(f), f).toMatch(/pointer-coarse:(min-h|h|size)-\[44px\]/);
    }
  });

  it("DV-06: token --primary-text (aksen teks) terdefinisi dan dipakai widget dashboard tanpa mengubah --primary", () => {
    const css = read("styles/globals.css");
    expect(css).toMatch(/--primary-text: color-mix\(in oklab, var\(--primary\) \d+%, var\(--foreground\)\)/);
    expect(css).toContain("--color-primary-text: var(--primary-text)");
    for (const f of [
      "components/dashboard/DashboardActivityList.tsx",
      "components/dashboard/DashboardSection.tsx",
      "components/dashboard/TodayAgendaWidget.tsx",
      "components/dashboard/ProjectsOverviewWidget.tsx",
    ]) {
      expect(read(f), f).toContain("text-primary-text");
      expect(read(f), f).not.toMatch(/(?<![-\w:])text-primary(?![-\w/])/);
    }
  });

  it("DV-06: preset gelap pine/obsidian memakai teks gelap di atas primary", () => {
    const css = read("styles/globals.css");
    for (const t of ["pine", "obsidian"]) {
      const i = css.indexOf(`[data-theme="${t}"] {`);
      expect(css.slice(i, css.indexOf("}", i)), t).not.toMatch(/--primary-foreground: hsl\(0 0% 100%\)/);
    }
  });
});
