import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardCustomizeDrawer } from "@/components/dashboard/DashboardCustomizeDrawer";
import { DashboardProvider } from "@/components/dashboard/DashboardContext";
import { DashboardWidgetGrid } from "@/components/dashboard/DashboardWidgetGrid";
import { saveUserDashboardPreferences } from "@/server/actions/dashboard-preferences";
import { DASHBOARD_WIDGETS, resolveVisibleWidgets } from "@/lib/dashboard-widgets";
import type { Capability } from "@/lib/rbac/capabilities";
import type { ProjectCentricData, RoleDashboardData } from "@/server/actions/statistics";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/server/actions/dashboard-preferences", () => ({
  saveUserDashboardPreferences: vi.fn(async () => ({ ok: true })),
  resetDashboardPreferences: vi.fn(),
}));
vi.mock("@/server/actions/absensi-clock", () => ({ getTodayClockStatus: vi.fn() }));

const capabilities: Capability[] = ["projects:view", "calendar:view"];
const empty = {
  persuratan: null,
  kepegawaian: null,
  keuangan: null,
  sertifikat: null,
  recentSuratMasuk: null,
} as unknown as RoleDashboardData;
const project: ProjectCentricData = {
  overdueTasks: 0,
  myOpenTasks: 0,
  eventsToday: 0,
  unreadAnnouncements: 0,
  projectStats: { open: 0, completed: 0, hold: 0, totalProgress: 0 },
  taskStats: { todo: 0, inProgress: 0, done: 0, overdue: 0 },
  myTasks: [],
  upcomingEvents: [],
  agenda: { today: [], upcoming: [], todayCount: 0, todayCountExact: true },
};

let container: HTMLDivElement;
let root: Root;
const render = (element: ReactElement) =>
  act(() =>
    root.render(
      <DashboardProvider capabilities={capabilities} isSuperAdmin={false} userRole="staff">
        {element}
      </DashboardProvider>,
    ),
  );
const grid = (preferences: Parameters<typeof DashboardWidgetGrid>[0]["preferences"], data = project) =>
  render(
    <DashboardWidgetGrid data={empty} projectData={data} preferences={preferences} clockStatus={null} attendanceRequired={false} />,
  );
const widgets = () => [...container.querySelectorAll("[data-widget]")].map((n) => n.getAttribute("data-widget"));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("DashboardWidgetGrid", () => {
  it("merender sesuai sortOrder dan melewati yang disembunyikan", () => {
    const order = ["my_tasks", "needs_attention", "quick_stats", "today_agenda", "upcoming_events"];
    const prefs = [
      ...order.map((widgetKey, sortOrder) => ({ widgetKey, sortOrder, visible: true })),
      { widgetKey: "projects_overview", sortOrder: 5, visible: false },
      { widgetKey: "tasks_overview", sortOrder: 6, visible: false },
      { widgetKey: "quick_actions", sortOrder: 7, visible: false },
    ];
    grid(prefs);
    expect(widgets()).toEqual(order);
    expect(container.textContent).toContain("Tidak ada yang perlu perhatian");
    expect(container.textContent).toContain("Tidak ada agenda hari ini.");
  });

  it("tanpa status absensi tidak ada slot kosong", () => {
    grid(null);
    expect(widgets()).not.toContain("clock_in_out");
  });

  it("Perlu Perhatian hanya menampilkan hitungan di atas nol", () => {
    grid(null, { ...project, overdueTasks: 3 });
    const section = container.querySelector('[aria-label="Perlu Perhatian"]')!;
    expect(section.querySelectorAll("li")).toHaveLength(1);
    expect(section.textContent).toContain("3task melewati deadline");
  });
});

describe("DashboardCustomizeDrawer", () => {
  const rowKeys = () =>
    [...document.querySelectorAll<HTMLElement>('[aria-label^="Ubah urutan "]')].map((n) => n.getAttribute("aria-label")!.slice(12));
  const open = () => {
    render(<DashboardCustomizeDrawer preferences={null} capabilities={capabilities} isSuperAdmin={false} isProjectCentric />);
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Atur Tampilan"]')!.click());
  };
  const key = async (node: Element, code: string) => {
    await act(async () => {
      node.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  it("mengurutkan lewat keyboard lalu menyimpan urutan baru", async () => {
    // jsdom tidak punya layout; beri posisi vertikal sesuai urutan baris.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const rows = [...document.querySelectorAll('[aria-label^="Ubah urutan "]')].map((h) => h.parentElement);
      const index = Math.max(0, rows.indexOf(this as HTMLDivElement));
      const top = index * 50;
      return { x: 0, y: top, top, left: 0, right: 300, bottom: top + 44, width: 300, height: 44, toJSON: () => ({}) } as DOMRect;
    });
    open();
    const before = rowKeys();
    const handle = () => document.querySelector(`[aria-label="Ubah urutan ${before[0]}"]`)!;
    await key(handle(), "Space");
    await key(handle(), "ArrowDown");
    await key(handle(), "Space");
    expect(rowKeys().slice(0, 2)).toEqual([before[1], before[0]]);

    const save = [...document.querySelectorAll("button")].find((b) => b.textContent === "Simpan")!;
    await act(async () => save.click());
    const payload = vi.mocked(saveUserDashboardPreferences).mock.calls[0]![0];
    expect(payload.map((w) => w.sortOrder)).toEqual(payload.map((_, i) => i));
    expect(payload.slice(0, 2).map((w) => DASHBOARD_WIDGETS.find((d) => d.key === w.widgetKey)!.label)).toEqual([before[1], before[0]]);
    expect(payload.map((w) => w.widgetKey)).toContain("needs_attention");
    vi.restoreAllMocks();
  });

  it.each([
    ["sebelum wajib", false],
    ["selama wajib", true],
  ])("CP03-REV-01: pilihan sembunyi absensi bertahan setelah simpan %s", async (_name, attendanceRequired) => {
    vi.mocked(saveUserDashboardPreferences).mockClear();
    const caps: Capability[] = [...capabilities, "absensi:view"];
    const stored = [
      { widgetKey: "clock_in_out", sortOrder: 0, visible: false },
      { widgetKey: "needs_attention", sortOrder: 1, visible: true },
    ];
    render(
      <DashboardCustomizeDrawer preferences={stored} capabilities={caps} isSuperAdmin={false} isProjectCentric attendanceRequired={attendanceRequired} />,
    );
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Atur Tampilan"]')!.click());
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Tampilkan Task Saya"]')!.click());
    const save = [...document.querySelectorAll("button")].find((b) => b.textContent === "Simpan")!;
    await act(async () => save.click());

    // Muat ulang dari payload tersimpan.
    const reloaded = vi.mocked(saveUserDashboardPreferences).mock.calls[0]![0];
    const clock = (required: boolean) =>
      resolveVisibleWidgets(reloaded, caps, false, true, { attendanceRequired: required })
        .find((w) => w.key === "clock_in_out")!.visible;
    expect(clock(true)).toBe(true);
    expect(clock(false)).toBe(false);
  });

  it("CP04B-REV-03: hitungan agenda yang terpotong tampil sebagai batas bawah, bukan angka pasti", () => {
    const item = (i: number) => ({ id: `calendar_event:${i}`, source: "calendar_event" as const, title: `Event ${i}`, startDate: "2026-12-18", endDate: "2026-12-18", startTime: "09:00", endTime: null, allDay: false, href: null });
    const today = Array.from({ length: 8 }, (_, i) => item(i));
    grid(
      ["quick_stats", "today_agenda"].map((widgetKey, sortOrder) => ({ widgetKey, sortOrder, visible: true })),
      { ...project, eventsToday: 40, agenda: { today, upcoming: [], todayCount: 40, todayCountExact: false } },
    );
    expect(container.textContent).toContain("40+");
    expect(container.textContent).toContain("Lebih dari 40 agenda hari ini");
    expect(container.textContent).not.toContain("+32 agenda lain");
  });

  it("CP04B-REV-03: hitungan pasti menampilkan sisa agenda tanpa tanda plus pada kartu", () => {
    const item = (i: number) => ({ id: `calendar_event:${i}`, source: "calendar_event" as const, title: `Event ${i}`, startDate: "2026-12-18", endDate: "2026-12-18", startTime: null, endTime: null, allDay: true, href: null });
    grid(
      ["quick_stats", "today_agenda"].map((widgetKey, sortOrder) => ({ widgetKey, sortOrder, visible: true })),
      { ...project, eventsToday: 12, agenda: { today: Array.from({ length: 8 }, (_, i) => item(i)), upcoming: [], todayCount: 12, todayCountExact: true } },
    );
    expect(container.textContent).toContain("+4 agenda lain");
    expect(container.textContent).not.toContain("12+");
  });

  it("CP04B-REV-02: Event Mendatang menampilkan item besok dan multi-hari yang masih berlangsung", () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
    const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const mk = (id: string, startDate: string, endDate: string) => ({ id, source: "cuti" as const, title: id, startDate, endDate, startTime: null, endTime: null, allDay: true, href: null });
    grid(
      [{ widgetKey: "upcoming_events", sortOrder: 0, visible: true }],
      { ...project, agenda: { today: [], todayCount: 0, todayCountExact: true, upcoming: [mk("Sedang berjalan", plus(-2), plus(3)), mk("Besok", plus(1), plus(1))] } },
    );
    expect(container.textContent).toContain("Sedang berjalan");
    expect(container.textContent).toContain("Berlangsung hingga");
    expect(container.textContent).toContain("Besok");
  });
});
